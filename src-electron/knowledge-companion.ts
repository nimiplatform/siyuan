import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  isAllowedBlockType,
  isValidSiyuanId,
  normalizeDocPath,
  type SiyuanBlockRow,
  type SiyuanNotebook,
  type SiyuanSearchBlocksFilter,
} from './backend.js';

export type KnowledgeIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export interface SiyuanKnowledgeProviderBackend {
  getVersion(signal?: AbortSignal): Promise<string>;
  listNotebooks(signal?: AbortSignal): Promise<SiyuanNotebook[]>;
  searchBlocks(filter?: SiyuanSearchBlocksFilter, signal?: AbortSignal): Promise<SiyuanBlockRow[]>;
  ensureWritableNotebook(preferredNotebookId?: string, signal?: AbortSignal): Promise<SiyuanNotebook>;
  createDocWithMd(notebookId: string, docPath: string, markdown: string, signal?: AbortSignal): Promise<string>;
  appendBlock(
    parentId: string,
    markdown: string,
    signal?: AbortSignal,
  ): Promise<{ readonly blockId: string; readonly parentId: string }>;
  assertBlockInNotebook?(
    blockId: string,
    expectedNotebookId: string,
    signal?: AbortSignal,
  ): Promise<unknown>;
  getWorkspaceDir?(): string;
  getInstanceId?(): string;
}

export interface SiyuanCompanionFenceOptions {
  readonly isFenceValid?: () => boolean;
  readonly expectedWorkspaceDir?: string;
  readonly expectedBackendInstanceId?: string;
}

export const SIYUAN_KNOWLEDGE_INTEGRATION_ID = 'io.github.nimiplatform.siyuan.knowledge.v1';

export const SIYUAN_KNOWLEDGE_OPERATIONS = [
  {
    name: 'knowledge.list_notebooks',
    description: 'List notebooks from the live local SiYuan Go + SQLite kernel workspace',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        include_closed: { type: 'boolean' },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: 'knowledge.search_blocks',
    description: 'Search blocks and documents via SiYuan live SQLite index (/api/query/sql)',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 240 },
        notebook_id: { type: 'string', minLength: 1, maxLength: 64 },
        block_type: { type: 'string', minLength: 1, maxLength: 24 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: 'knowledge.append_note',
    description: 'Create a Markdown document or append a Markdown block inside the live SiYuan workspace',
    effect: 'write' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        notebook_id: { type: 'string', minLength: 1, maxLength: 64 },
        parent_block_id: { type: 'string', minLength: 1, maxLength: 64 },
        doc_path: { type: 'string', minLength: 1, maxLength: 240 },
        title: { type: 'string', minLength: 1, maxLength: 160 },
        markdown: { type: 'string', minLength: 1, maxLength: 65_536 },
      },
      required: ['markdown'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

type KnowledgeOperationName = (typeof SIYUAN_KNOWLEDGE_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(SIYUAN_KNOWLEDGE_OPERATIONS.map((op) => op.name));

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('KNOWLEDGE_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('KNOWLEDGE_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('KNOWLEDGE_INVALID_INPUT');
    }
  }
}

export class SiyuanKnowledgeCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly integration: KnowledgeIntegrationClient,
    private readonly backend: SiyuanKnowledgeProviderBackend,
    private readonly fence?: SiyuanCompanionFenceOptions,
  ) {}

  private assertFence(signal: AbortSignal): void {
    if (this.lifetime.signal.aborted || signal.aborted) {
      throw new Error('KNOWLEDGE_SESSION_INVALIDATED');
    }
    if (this.fence?.isFenceValid && !this.fence.isFenceValid()) {
      throw new Error('KNOWLEDGE_SESSION_INVALIDATED');
    }
    if (
      this.fence?.expectedWorkspaceDir
      && this.backend.getWorkspaceDir
      && this.backend.getWorkspaceDir() !== this.fence.expectedWorkspaceDir
    ) {
      throw new Error('KNOWLEDGE_WRITE_FENCE_MISMATCH');
    }
    if (
      this.fence?.expectedBackendInstanceId
      && this.backend.getInstanceId
      && this.backend.getInstanceId() !== this.fence.expectedBackendInstanceId
    ) {
      throw new Error('KNOWLEDGE_WRITE_FENCE_MISMATCH');
    }
  }

  private enqueueWrite<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      this.assertFence(signal);
      return task();
    };
    const result = this.writeQueue.then(run, run);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: SIYUAN_KNOWLEDGE_INTEGRATION_ID,
      displayName: 'SiYuan knowledge base on this PC',
      operations: [...SIYUAN_KNOWLEDGE_OPERATIONS],
      skill: 'List notebooks, search indexed blocks via SiYuan SQLite, and append or create Markdown notes in the live local SiYuan workspace. Home authorizes read and write operations individually.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: KnowledgeOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    this.assertFence(signal);

    switch (operation) {
      case 'knowledge.list_notebooks': {
        assertOnlyAllowedKeys(input, ['include_closed']);
        let includeClosed = true;
        if (input.include_closed !== undefined) {
          if (typeof input.include_closed !== 'boolean') {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          includeClosed = input.include_closed;
        }
        const [version, allNotebooks] = await Promise.all([
          this.backend.getVersion(signal),
          this.backend.listNotebooks(signal),
        ]);
        const filtered = includeClosed ? allNotebooks : allNotebooks.filter((nb) => !nb.closed);
        return {
          kernel_version: version,
          count: filtered.length,
          notebooks: filtered.map((nb) => ({
            id: nb.id,
            name: nb.name,
            icon: nb.icon,
            closed: nb.closed,
            sort: nb.sort,
            sub_file_count: nb.subFileCount ?? 0,
          })),
        };
      }

      case 'knowledge.search_blocks': {
        assertOnlyAllowedKeys(input, ['query', 'notebook_id', 'block_type', 'limit']);

        let query: string | undefined;
        if (input.query !== undefined) {
          if (typeof input.query !== 'string' || !input.query.trim() || input.query.length > 240) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          query = input.query.trim();
        }

        let notebookId: string | undefined;
        if (input.notebook_id !== undefined) {
          if (typeof input.notebook_id !== 'string' || !isValidSiyuanId(input.notebook_id.trim())) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          notebookId = input.notebook_id.trim();
        }

        let blockType: string | undefined;
        if (input.block_type !== undefined) {
          if (typeof input.block_type !== 'string' || !isAllowedBlockType(input.block_type.trim())) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          blockType = input.block_type.trim();
        }

        let limit: number | undefined;
        if (input.limit !== undefined) {
          if (
            typeof input.limit !== 'number'
            || !Number.isSafeInteger(input.limit)
            || input.limit < 1
            || input.limit > 100
          ) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          limit = input.limit;
        }

        const blocks = await this.backend.searchBlocks({ query, notebookId, blockType, limit }, signal);
        return {
          count: blocks.length,
          blocks: blocks.map((row) => ({
            id: row.id,
            parent_id: row.parent_id ?? '',
            root_id: row.root_id ?? '',
            notebook_id: row.box,
            hpath: row.hpath,
            type: row.type,
            subtype: row.subtype ?? '',
            content: row.content,
            markdown: row.markdown ?? '',
            tag: row.tag ?? '',
            updated: row.updated ?? '',
          })),
        };
      }

      case 'knowledge.append_note': {
        assertOnlyAllowedKeys(input, ['notebook_id', 'parent_block_id', 'doc_path', 'title', 'markdown']);

        if (typeof input.markdown !== 'string' || !input.markdown.trim() || input.markdown.length > 65_536) {
          throw new Error('KNOWLEDGE_INVALID_INPUT');
        }
        const markdown = input.markdown;

        let parentBlockId: string | undefined;
        if (input.parent_block_id !== undefined) {
          if (typeof input.parent_block_id !== 'string' || !isValidSiyuanId(input.parent_block_id.trim())) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          parentBlockId = input.parent_block_id.trim();
        }

        let notebookId: string | undefined;
        if (input.notebook_id !== undefined) {
          if (typeof input.notebook_id !== 'string' || !isValidSiyuanId(input.notebook_id.trim())) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          notebookId = input.notebook_id.trim();
        }

        if (parentBlockId) {
          return this.enqueueWrite(signal, async () => {
            if (notebookId && this.backend.assertBlockInNotebook) {
              try {
                await this.backend.assertBlockInNotebook(parentBlockId, notebookId, signal);
              } catch {
                throw new Error('KNOWLEDGE_WRITE_FENCE_MISMATCH');
              }
            }
            this.assertFence(signal);
            const appended = await this.backend.appendBlock(parentBlockId, markdown, signal);
            return {
              mode: 'append_block',
              parent_block_id: appended.parentId,
              block_id: appended.blockId,
            };
          });
        }

        let rawDocPath = '';
        if (input.doc_path !== undefined) {
          if (typeof input.doc_path !== 'string' || !input.doc_path.trim() || input.doc_path.length > 240) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          rawDocPath = input.doc_path.trim();
        } else if (input.title !== undefined) {
          if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160) {
            throw new Error('KNOWLEDGE_INVALID_INPUT');
          }
          rawDocPath = `/${input.title.trim()}`;
        } else {
          rawDocPath = `/Note ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;
        }

        const docPath = normalizeDocPath(rawDocPath);
        return this.enqueueWrite(signal, async () => {
          const targetNotebook = await this.backend.ensureWritableNotebook(notebookId, signal);
          if (notebookId && targetNotebook.id !== notebookId) {
            throw new Error('KNOWLEDGE_WRITE_FENCE_MISMATCH');
          }
          this.assertFence(signal);
          const docId = await this.backend.createDocWithMd(targetNotebook.id, docPath, markdown, signal);
          return {
            mode: 'create_doc',
            notebook_id: targetNotebook.id,
            notebook_name: targetNotebook.name,
            doc_path: docPath,
            doc_id: docId,
          };
        });
      }
    }
  }

  private async dispatch(call: NimiIntegrationProviderCall, signal: AbortSignal): Promise<Record<string, unknown>> {
    if (call.targetRef !== this.target || !call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('KNOWLEDGE_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(call.operation as KnowledgeOperationName, call.inputJson, signal);
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    if (this.lifetime.signal.aborted) {
      return;
    }
    const controller = new AbortController();
    const callSignal = AbortSignal.any([this.lifetime.signal, controller.signal]);
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, callSignal));
      } catch (error) {
        errorCode = error instanceof Error && /^KNOWLEDGE_[A-Z0-9_]+$/u.test(error.message)
          ? error.message
          : 'KNOWLEDGE_REQUEST_FAILED';
      }
      if (callSignal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}

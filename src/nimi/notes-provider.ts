import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  collectDocumentTags,
  countWorkspaceBlocks,
  createBlock,
  generateBlockId,
} from '@/core/blocks';
import { loadWorkspace, saveWorkspace } from '@/core/storage';
import type { SyBlockType, SyDocument, SyWorkspace } from '@/core/types';

export const SIYUAN_NOTES_INTEGRATION_ID = 'io.github.nimiplatform.siyuan.notes.v1';
export const SIYUAN_NOTES_DISPLAY_NAME = 'SiYuan · Block PKM Notes';
export const SIYUAN_NOTES_LIST_OP = 'notes.list';
export const SIYUAN_NOTES_CREATE_NOTE_OP = 'notes.create_note';

export interface NotesListInput {
  readonly notebookId?: string;
  readonly tag?: string;
  readonly query?: string;
  readonly limit?: number;
}

export interface NoteSummaryRecord {
  readonly id: string;
  readonly notebookId: string;
  readonly notebookName: string;
  readonly title: string;
  readonly tags: readonly string[];
  readonly blockCount: number;
  readonly flashcardCount: number;
  readonly preview: string;
  readonly updatedAt: string;
}

export interface NotesListOutput {
  readonly workspaceName: string;
  readonly totalDocuments: number;
  readonly totalBlocks: number;
  readonly notebookCount: number;
  readonly notes: readonly NoteSummaryRecord[];
}

export interface NotesCreateInput {
  readonly title: string;
  readonly notebookId?: string;
  readonly tags?: readonly string[];
  readonly content?: string;
  readonly blocks?: readonly {
    readonly type?: SyBlockType;
    readonly content: string;
  }[];
}

export interface NotesCreateOutput {
  readonly created: boolean;
  readonly note: NoteSummaryRecord;
  readonly totalDocuments: number;
}

export interface SiyuanNotesStoreBridge {
  readonly readWorkspace: () => SyWorkspace;
  readonly createNote: (input: NotesCreateInput) => {
    readonly doc: SyDocument;
    readonly workspace: SyWorkspace;
  };
}

const NOTES_LIST_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    notebookId: { type: 'string', maxLength: 64 },
    tag: { type: 'string', maxLength: 64 },
    query: { type: 'string', maxLength: 160 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
});

const NOTE_SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    notebookId: { type: 'string' },
    notebookName: { type: 'string' },
    title: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    blockCount: { type: 'integer' },
    flashcardCount: { type: 'integer' },
    preview: { type: 'string' },
    updatedAt: { type: 'string' },
  },
  required: [
    'id',
    'notebookId',
    'notebookName',
    'title',
    'tags',
    'blockCount',
    'flashcardCount',
    'preview',
    'updatedAt',
  ],
};

const NOTES_LIST_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    workspaceName: { type: 'string' },
    totalDocuments: { type: 'integer' },
    totalBlocks: { type: 'integer' },
    notebookCount: { type: 'integer' },
    notes: { type: 'array', items: NOTE_SUMMARY_SCHEMA },
  },
  required: ['workspaceName', 'totalDocuments', 'totalBlocks', 'notebookCount', 'notes'],
});

const NOTES_CREATE_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    notebookId: { type: 'string', maxLength: 64 },
    tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 12 },
    content: { type: 'string', maxLength: 40000 },
    blocks: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['heading', 'paragraph', 'callout', 'todo', 'code', 'quote', 'math'],
          },
          content: { type: 'string', minLength: 1, maxLength: 8000 },
        },
        required: ['content'],
      },
    },
  },
  required: ['title'],
});

const NOTES_CREATE_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    created: { type: 'boolean' },
    note: NOTE_SUMMARY_SCHEMA,
    totalDocuments: { type: 'integer' },
  },
  required: ['created', 'note', 'totalDocuments'],
});

export const SIYUAN_NOTES_OPERATIONS: readonly NimiIntegrationProviderOperation[] = Object.freeze([
  {
    name: SIYUAN_NOTES_LIST_OP,
    displayName: 'List SiYuan notes and vault statistics',
    description:
      'List documents from the local SiYuan PKM vault with optional filters by notebook, tag, or keyword query.',
    inputSchemaJson: NOTES_LIST_INPUT_SCHEMA,
    outputSchemaJson: NOTES_LIST_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
  {
    name: SIYUAN_NOTES_CREATE_NOTE_OP,
    displayName: 'Create a structured block note in SiYuan',
    description:
      'Create and persist a new block-level note inside a local SiYuan notebook with stable SiYuan Block IDs.',
    inputSchemaJson: NOTES_CREATE_INPUT_SCHEMA,
    outputSchemaJson: NOTES_CREATE_OUTPUT_SCHEMA,
    effect: 'write',
    supportsCancel: false,
    retryPolicy: 'none',
  },
]);

function toNoteSummary(doc: SyDocument, workspace: SyWorkspace): NoteSummaryRecord {
  const nb = workspace.notebooks.find((n) => n.id === doc.notebookId);
  const firstBody =
    doc.blocks.find((b) => b.type !== 'heading')?.content ?? doc.blocks[0]?.content ?? '';
  return {
    id: doc.id,
    notebookId: doc.notebookId,
    notebookName: nb?.nameZh ?? nb?.name ?? doc.notebookId,
    title: doc.title,
    tags: collectDocumentTags(doc),
    blockCount: doc.blocks.length,
    flashcardCount: doc.blocks.filter((b) => b.flashcard?.enabled).length,
    preview: firstBody.slice(0, 180),
    updatedAt: doc.updatedAt,
  };
}

export function selectNotesListSnapshot(
  workspace: SyWorkspace,
  input: NotesListInput = {},
): NotesListOutput {
  const nbNeedle = input.notebookId?.trim().toLowerCase() ?? '';
  const tagNeedle = input.tag?.trim().replace(/^#+/, '').toLowerCase() ?? '';
  const queryNeedle = input.query?.trim().toLowerCase() ?? '';
  const limit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(100, Math.floor(input.limit)))
      : 50;

  const filtered = workspace.documents
    .filter((doc) => {
      if (nbNeedle) {
        const nb = workspace.notebooks.find((n) => n.id === doc.notebookId);
        const nbMatch =
          doc.notebookId.toLowerCase() === nbNeedle ||
          nb?.name.toLowerCase().includes(nbNeedle) ||
          nb?.nameZh.toLowerCase().includes(nbNeedle);
        if (!nbMatch) return false;
      }
      if (tagNeedle) {
        const tags = collectDocumentTags(doc).map((t) => t.toLowerCase());
        if (!tags.some((t) => t === tagNeedle || t.includes(tagNeedle))) return false;
      }
      if (queryNeedle) {
        const haystack = [
          doc.title,
          doc.id,
          ...collectDocumentTags(doc),
          ...doc.blocks.map((b) => b.content),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(queryNeedle)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return {
    workspaceName: workspace.settings.workspaceName,
    totalDocuments: workspace.documents.length,
    totalBlocks: countWorkspaceBlocks(workspace),
    notebookCount: workspace.notebooks.length,
    notes: filtered.slice(0, limit).map((doc) => toNoteSummary(doc, workspace)),
  };
}

export function buildNoteForIntegration(
  workspace: SyWorkspace,
  input: NotesCreateInput,
): { readonly doc: SyDocument; readonly workspace: SyWorkspace } {
  const now = new Date();
  const iso = now.toISOString();
  const title = input.title.trim();

  const targetNotebook =
    workspace.notebooks.find(
      (n) =>
        input.notebookId &&
        (n.id === input.notebookId ||
          n.name.toLowerCase() === input.notebookId.toLowerCase() ||
          n.nameZh.toLowerCase() === input.notebookId.toLowerCase()),
    ) ?? workspace.notebooks[0];
  const notebookId = targetNotebook?.id ?? 'nb-pkm';

  const validTypes = new Set<SyBlockType>([
    'heading',
    'paragraph',
    'callout',
    'todo',
    'code',
    'quote',
    'math',
  ]);

  const blocks =
    input.blocks && input.blocks.length > 0
      ? input.blocks
          .filter((b) => typeof b.content === 'string' && b.content.trim().length > 0)
          .map((b) =>
            createBlock({
              type: b.type && validTypes.has(b.type) ? b.type : 'paragraph',
              content: b.content.trim(),
              now,
            }),
          )
      : (input.content?.trim() || title)
          .split(/\n{2,}/)
          .map((chunk) => chunk.trim())
          .filter(Boolean)
          .map((chunk) => createBlock({ type: 'paragraph', content: chunk, now }));

  const tags = Array.from(
    new Set(
      (input.tags ?? [])
        .map((t) => t.trim().replace(/^#+/, ''))
        .filter((t) => t.length > 0 && t.length <= 32),
    ),
  );

  const doc: SyDocument = {
    id: generateBlockId(now),
    notebookId,
    parentDocId: null,
    title,
    icon: '📝',
    tags: tags.length > 0 ? tags : ['integration'],
    blocks:
      blocks.length > 0
        ? blocks
        : [createBlock({ type: 'paragraph', content: title, now })],
    createdAt: iso,
    updatedAt: iso,
  };

  const nextWorkspace: SyWorkspace = {
    ...workspace,
    documents: [doc, ...workspace.documents],
  };

  return { doc, workspace: nextWorkspace };
}

export function createDefaultSiyuanNotesStore(): SiyuanNotesStoreBridge {
  return {
    readWorkspace: () => loadWorkspace(),
    createNote: (input) => {
      const current = loadWorkspace();
      const created = buildNoteForIntegration(current, input);
      saveWorkspace(created.workspace);
      return created;
    },
  };
}

export function dispatchSiyuanNotesOperation(
  store: SiyuanNotesStoreBridge,
  operation: string,
  inputJson: string,
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('SIYUAN_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('SIYUAN_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === SIYUAN_NOTES_LIST_OP) {
    return selectNotesListSnapshot(store.readWorkspace(), {
      notebookId: typeof obj.notebookId === 'string' ? obj.notebookId : undefined,
      tag: typeof obj.tag === 'string' ? obj.tag : undefined,
      query: typeof obj.query === 'string' ? obj.query : undefined,
      limit: typeof obj.limit === 'number' ? obj.limit : undefined,
    });
  }

  if (operation === SIYUAN_NOTES_CREATE_NOTE_OP) {
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) {
      throw new Error('SIYUAN_TITLE_REQUIRED');
    }
    const rawBlocks = Array.isArray(obj.blocks)
      ? obj.blocks
          .filter(
            (b): b is { type?: SyBlockType; content: string } =>
              Boolean(b && typeof b === 'object' && typeof (b as { content?: unknown }).content === 'string'),
          )
      : undefined;

    const created = store.createNote({
      title,
      notebookId: typeof obj.notebookId === 'string' ? obj.notebookId : undefined,
      content: typeof obj.content === 'string' ? obj.content : undefined,
      tags: Array.isArray(obj.tags)
        ? obj.tags.filter((t): t is string => typeof t === 'string')
        : undefined,
      blocks: rawBlocks,
    });

    const output: NotesCreateOutput = {
      created: true,
      note: toNoteSummary(created.doc, created.workspace),
      totalDocuments: created.workspace.documents.length,
    };
    return output;
  }

  throw new Error('SIYUAN_UNSUPPORTED_OPERATION');
}

export async function serveSiyuanNotesIntegrationScope(
  provider: NimiAppIntegrationProvider,
  store: SiyuanNotesStoreBridge,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: SIYUAN_NOTES_INTEGRATION_ID,
    displayName: SIYUAN_NOTES_DISPLAY_NAME,
    skill:
      'List block-level notes from the local SiYuan PKM vault by notebook, tag, or query, and create new structured block notes.',
    operations: [...SIYUAN_NOTES_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('SIYUAN_TARGET_MISMATCH');
          }
          const payload = dispatchSiyuanNotesOperation(
            store,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^SIYUAN_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'SIYUAN_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk/app`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration operations.
 * Intentionally omits `action` when calling `requireNimiRuntime` per Nimi integration contract.
 */
export async function requestSiyuanIntegrationRuntime(
  options: {
    readonly feature?: string;
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
    readonly requireRuntimeFn?: (
      opts?: NimiRequireRuntimeOptions,
    ) => Promise<NimiRequireRuntimeResult>;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  return requireFn({
    feature: options.feature ?? 'SiYuan Notes Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

/**
 * Passively attaches to `<nimi-shell>` and serves `io.github.nimiplatform.siyuan.notes.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachSiyuanNotesIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly store?: SiyuanNotesStoreBridge;
  } = {},
): () => void {
  const store = options.store ?? createDefaultSiyuanNotesStore();

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveSiyuanNotesIntegrationScope(provider, store, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}

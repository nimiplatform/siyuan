import { describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiRequireRuntimeOptions } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { isValidBlockId } from '@/core/blocks';
import { createSeedWorkspace } from '@/core/seed';
import {
  buildNoteForIntegration,
  dispatchSiyuanNotesOperation,
  requestSiyuanIntegrationRuntime,
  resolveIntegrationProviderFromScope,
  serveSiyuanNotesIntegrationScope,
  SIYUAN_NOTES_CREATE_NOTE_OP,
  SIYUAN_NOTES_INTEGRATION_ID,
  SIYUAN_NOTES_LIST_OP,
  SIYUAN_NOTES_OPERATIONS,
} from '@/nimi/notes-provider';
import {
  SIYUAN_AI_MAX_TOKENS,
  SLOT_KNOWLEDGE_SYNTHESIZER,
  streamKnowledgeSynthesizerTurn,
} from '@/nimi/runtime';
import {
  buildExtractFlashcardsMessages,
  buildSynthesizeNoteMessages,
  createDocumentFromSynthesizedNote,
  extractFencedJson,
  parseSynthesizedNote,
} from '@/nimi/synthesizer';

describe('SiYuan AI Knowledge Synthesizer Prompting & JSON Parsing', () => {
  it('uses maxTokens=2800 and grounds messages in existing notebook titles and Block IDs', () => {
    expect(SIYUAN_AI_MAX_TOKENS).toBe(2800);
    const seed = createSeedWorkspace();

    const noteMsgs = buildSynthesizeNoteMessages(
      'Synthesize local-first PKM principles',
      seed,
      'nb-pkm',
    );
    expect(noteMsgs).toHaveLength(2);
    expect(noteMsgs[0]?.role).toBe('system');
    expect(noteMsgs[1]?.text).toContain('20260418100102-b2c3d4e');
    expect(noteMsgs[1]?.text).toContain('nb-pkm');

    const cardMsgs = buildExtractFlashcardsMessages(
      seed.documents[0]!,
      'Focus on block atomicity',
      seed,
    );
    expect(cardMsgs).toHaveLength(2);
    expect(cardMsgs[1]?.text).toContain(seed.documents[0]!.title);
    expect(cardMsgs[1]?.text).toContain('Focus on block atomicity');
  });

  it('extracts and parses fenced JSON notes, raw control newlines, and builds valid SiYuan blocks & flashcards', () => {
    const seed = createSeedWorkspace();
    const raw = [
      'Here is your synthesized interlinked Zettelkasten note:',
      '```json',
      JSON.stringify({
        title: '双链卡片盒与 FSRS 协同闭环 · Zettelkasten + FSRS Loop',
        notebookId: 'nb-pkm',
        icon: '🧩',
        summary: 'Connects atomic block links with active FSRS spaced retrieval.',
        tags: ['#pkm', 'fsrs', 'zettelkasten'],
        blocks: [
          { type: 'heading', headingLevel: 2, content: '核心闭环 · Core Loop' },
          {
            type: 'paragraph',
            content:
              '结合 ((20260418100102-b2c3d4e "块级原子")) 与 [[FSRS 间隔重复与卡片复习 · Spaced Flashcards]]，将永久笔记直接转化为闪卡。',
          },
          { type: 'callout', calloutTone: 'tip', content: '每天先清理到期闪卡，再做双链合成。' },
          { type: 'todo', checked: false, content: '为本周 3 篇阅读摘录补齐块引用' },
        ],
        flashcards: [
          {
            front: 'Why keep flashcards inside the block outliner rather than a separate silo?',
            back: 'Each card retains live bidirectional links to surrounding notes and source block IDs.',
          },
        ],
      }),
      '```',
    ].join('\n');

    expect(extractFencedJson(raw)).toContain('Zettelkasten + FSRS Loop');
    const parsed = parseSynthesizedNote(raw, seed);
    expect(parsed.valid).toBe(true);
    expect(parsed.draft?.tags).toEqual(['pkm', 'fsrs', 'zettelkasten']);
    expect(parsed.draft?.blocks).toHaveLength(4);
    expect(parsed.draft?.flashcards).toHaveLength(1);

    const createdDoc = createDocumentFromSynthesizedNote(parsed.draft!);
    expect(isValidBlockId(createdDoc.id)).toBe(true);
    expect(createdDoc.blocks.every((b) => isValidBlockId(b.id))).toBe(true);
    expect(createdDoc.blocks.some((b) => b.flashcard?.enabled)).toBe(true);

    // Recovers literal newline inside JSON string
    const rawLiteralNewline =
      '```json\n{"title":"Recovered Note","blocks":[{"type":"paragraph","content":"Line one\nLine two"}]}\n```';
    const recovered = parseSynthesizedNote(rawLiteralNewline, seed);
    expect(recovered.valid).toBe(true);
    expect(recovered.draft?.blocks[0]?.content).toContain('Line two');

    // Invalid JSON fails cleanly
    expect(parseSynthesizedNote('Not JSON', seed).valid).toBe(false);
    expect(parseSynthesizedNote('{"title":"Empty blocks","blocks":[]}', seed).valid).toBe(false);
  });

  it('calls requireNimiRuntime with knowledge_synthesizer slot and maxTokens=2800', async () => {
    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield { type: 'delta', text: '{"title":"Streamed",', sequence: '1', itemIndex: 0 };
        yield {
          type: 'delta',
          text: '"blocks":[{"type":"paragraph","content":"Body"}]}',
          sequence: '2',
          itemIndex: 0,
        };
        yield { type: 'completed', sequence: '3' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const controller = new AbortController();
    const requireMock = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: controller.signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    const res = await streamKnowledgeSynthesizerTurn({
      feature: 'AI Knowledge Synthesizer',
      messages: [{ role: 'user', text: 'Synthesize' }],
      requireRuntimeFn: requireMock,
    });

    expect(requireMock).toHaveBeenCalledWith({
      feature: 'AI Knowledge Synthesizer',
      slotId: SLOT_KNOWLEDGE_SYNTHESIZER,
    });
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: SLOT_KNOWLEDGE_SYNTHESIZER },
        maxTokens: 2800,
      }),
    );
    expect(res.status).toBe('completed');
  });
});

describe('SiYuan Cross-App Integration Provider (io.github.nimiplatform.siyuan.notes.v1)', () => {
  it('declares strict non-retried, non-cancelable operations for notes.list and notes.create_note', () => {
    expect(SIYUAN_NOTES_INTEGRATION_ID).toBe('io.github.nimiplatform.siyuan.notes.v1');
    expect(SIYUAN_NOTES_OPERATIONS.map((op) => op.name)).toEqual([
      SIYUAN_NOTES_LIST_OP,
      SIYUAN_NOTES_CREATE_NOTE_OP,
    ]);
    for (const op of SIYUAN_NOTES_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }
  });

  it('omits `action` when calling requireNimiRuntime for integration', async () => {
    let captured: NimiRequireRuntimeOptions | undefined;
    const requireMock = vi.fn(async (opts?: NimiRequireRuntimeOptions) => {
      captured = opts;
      return {
        ok: false as const,
        reason: 'disconnected' as const,
        reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
        prompted: false,
      };
    });

    await requestSiyuanIntegrationRuntime({
      feature: 'SiYuan Notes Integration',
      silent: true,
      requireRuntimeFn: requireMock,
    });

    expect(captured).toEqual({
      feature: 'SiYuan Notes Integration',
      silent: true,
    });
    expect('action' in (captured ?? {})).toBe(false);
  });

  it('dispatches notes.list and notes.create_note and completes full provider lifecycle via scope.client.integration', async () => {
    let workspace = createSeedWorkspace();
    const store = {
      readWorkspace: () => workspace,
      createNote: (input: Parameters<typeof buildNoteForIntegration>[1]) => {
        const created = buildNoteForIntegration(workspace, input);
        workspace = created.workspace;
        return created;
      },
    };

    const listed = dispatchSiyuanNotesOperation(
      store,
      SIYUAN_NOTES_LIST_OP,
      JSON.stringify({ notebookId: 'nb-eng' }),
    ) as { totalDocuments: number; notes: { notebookId: string }[] };
    expect(listed.totalDocuments).toBe(10);
    expect(listed.notes).toHaveLength(3);
    expect(listed.notes.every((n) => n.notebookId === 'nb-eng')).toBe(true);

    const created = dispatchSiyuanNotesOperation(
      store,
      SIYUAN_NOTES_CREATE_NOTE_OP,
      JSON.stringify({
        title: 'Cross-App Zettelkasten Note',
        notebookId: 'nb-pkm',
        tags: ['integration', 'pkm'],
        blocks: [
          { type: 'heading', content: 'External Capture' },
          { type: 'paragraph', content: 'Captured via siyuan.notes.v1' },
        ],
      }),
    ) as { created: boolean; totalDocuments: number; note: { id: string; title: string; blockCount: number } };
    expect(created.created).toBe(true);
    expect(created.totalDocuments).toBe(11);
    expect(isValidBlockId(created.note.id)).toBe(true);
    expect(created.note.blockCount).toBe(2);

    // Full scope lifecycle using direct scope.client.integration
    const controller = new AbortController();
    const completedCalls: { callId: string; resultJson: string; errorCode: string }[] = [];
    let pollCount = 0;

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async () => ({
        targetRef: 'target-sy-1',
        integrationId: SIYUAN_NOTES_INTEGRATION_ID,
        displayName: 'SiYuan',
      })) as unknown as NimiAppIntegrationProvider['registerProvider'],
      unregisterProvider: vi.fn(async () => ({})) as unknown as NimiAppIntegrationProvider['unregisterProvider'],
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-sy-1',
                targetRef: 'target-sy-1',
                operation: SIYUAN_NOTES_LIST_OP,
                inputJson: '{"limit":3}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }) as unknown as NimiAppIntegrationProvider['pollProvider'],
      completeProvider: vi.fn(async (input) => {
        completedCalls.push(input);
        return {};
      }) as unknown as NimiAppIntegrationProvider['completeProvider'],
    };

    const scope = {
      signal: controller.signal,
      client: { integration: mockProvider },
    } as unknown as NimiAppScope;

    expect(resolveIntegrationProviderFromScope(scope)).toBe(mockProvider);

    await serveSiyuanNotesIntegrationScope(mockProvider, store, controller.signal);

    expect(mockProvider.registerProvider).toHaveBeenCalledTimes(1);
    expect(completedCalls).toHaveLength(1);
    expect(completedCalls[0]?.errorCode).toBe('');
    expect(JSON.parse(completedCalls[0]!.resultJson).notes).toHaveLength(3);
    expect(mockProvider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-sy-1',
    });
  });
});

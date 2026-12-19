import { describe, expect, it, vi } from 'vitest';
import {
  buildCopilotMessages,
  extractSqlFromCopilotOutput,
  runCopilotStream,
} from '../../src/nimi/copilot.js';
import { attachSiyuanScopeLifecycle } from '../../src/nimi/shell-bootstrap.js';
import { mountSiyuanOverlayApp } from '../../src/overlay/app.js';
import type { SiyuanKnowledgeSnapshot } from '../../src/nimi/siyuan-api.js';

const SAMPLE_SNAPSHOT: SiyuanKnowledgeSnapshot = {
  version: '3.9.0',
  notebooks: [
    { id: '20261219120000-abc1234', name: 'Research', icon: '1f4d4', closed: false, sort: 0 },
  ],
  recentDocs: [
    {
      id: '20261219120100-doc1234',
      box: '20261219120000-abc1234',
      hpath: '/Systems/SQLite Architecture',
      content: 'SQLite Architecture',
      type: 'd',
      updated: '20261219120500',
    },
  ],
  totalBlocks: 42,
  workspaceDir: 'C:/Users/demo/siyuan-workspace',
};

describe('SiYuan Knowledge Copilot & Shell Lifecycle', () => {
  it('builds grounded messages citing live notebooks and SiYuan Block IDs', () => {
    const messages = buildCopilotMessages({
      mode: 'qa',
      snapshot: SAMPLE_SNAPSHOT,
      matchedBlocks: [
        {
          id: '20261219120200-blk9999',
          box: '20261219120000-abc1234',
          hpath: '/Systems/SQLite Architecture',
          content: 'SiYuan stores blocks in .sy JSON and indexes them into SQLite FTS5.',
          type: 'p',
        },
      ],
      userPrompt: 'How does SiYuan index blocks?',
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.text).toContain('Research (id=20261219120000-abc1234)');
    expect(messages[0]?.text).toContain('((20261219120200-blk9999))');
    expect(messages[1]?.text).toBe('How does SiYuan index blocks?');
  });

  it('extracts executable SELECT SQL from fenced Copilot output and ignores non-SELECT text', () => {
    const fenced = "Here is your query:\n```sql\nSELECT id, content FROM blocks WHERE type = 'h' LIMIT 10;\n```\nLists recent headings.";
    expect(extractSqlFromCopilotOutput(fenced)).toBe("SELECT id, content FROM blocks WHERE type = 'h' LIMIT 10");
    expect(extractSqlFromCopilotOutput('No SQL here at all.')).toBeNull();
  });

  it('distinguishes transient disconnect from explicit revocation on <nimi-shell>', () => {
    const target = new EventTarget();
    const onConnected = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountRevoked = vi.fn();
    const detach = attachSiyuanScopeLifecycle(target, {
      onConnected,
      onTransientDisconnect,
      onAccountRevoked,
    });

    target.dispatchEvent(new CustomEvent('nimi:scope-change', { detail: { scope: {} } }));
    expect(onConnected).toHaveBeenCalledTimes(1);

    target.dispatchEvent(new CustomEvent('nimi:scope-change', { detail: { scope: null, retained: true } }));
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountRevoked).not.toHaveBeenCalled();

    target.dispatchEvent(
      new CustomEvent('nimi:scope-change', { detail: { scope: null, retained: false, reason: 'signed-out' } }),
    );
    expect(onAccountRevoked).toHaveBeenCalledTimes(1);
    detach();
  });

  it('streams AI text through Nimi Runtime assistant slot and writes back into SiYuan via host API', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const insertedBodies: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/nimi-siyuan/knowledge-snapshot')) {
        return new Response(JSON.stringify({ ok: true, ...SAMPLE_SNAPSHOT }), { status: 200 });
      }
      if (url.endsWith('/api/nimi-siyuan/search')) {
        return new Response(JSON.stringify({ ok: true, blocks: SAMPLE_SNAPSHOT.recentDocs }), { status: 200 });
      }
      if (url.endsWith('/api/nimi-siyuan/insert-note')) {
        insertedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            ok: true,
            mode: 'create',
            notebookId: '20261219120000-abc1234',
            notebookName: 'Research',
            docPath: '/Copilot Summary',
            docId: '20261219121000-newdoc1',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: false, error: `Unhandled ${url}` }), { status: 404 });
    };

    const mockRequireRuntime = (async () => ({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => ({
                cancel: async () => undefined,
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: '## Grounded Summary\n\n' };
                  yield { type: 'delta', text: 'Ref ((20261219120100-doc1234 "SQLite Architecture")).' };
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      },
    })) as unknown as Parameters<typeof runCopilotStream>[0]['requireRuntime'];

    const controller = mountSiyuanOverlayApp(mount, {
      skipIframeBoot: true,
      fetchImpl: mockFetch,
      requireRuntime: mockRequireRuntime,
    });

    controller.openDrawer('draft');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const runBtn = mount.querySelector('[data-testid="nimi-siyuan-run"]') as HTMLButtonElement;
    runBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(controller.getOutputText()).toContain('Grounded Summary');
    expect(controller.getOutputText()).toContain('20261219120100-doc1234');

    const titleInput = mount.querySelector('[data-testid="nimi-siyuan-note-title"]') as HTMLInputElement;
    titleInput.value = 'Copilot Summary';
    const createBtn = mount.querySelector('[data-testid="nimi-siyuan-create-doc"]') as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);
    createBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(insertedBodies).toHaveLength(1);
    expect(insertedBodies[0]?.mode).toBe('create');
    expect(insertedBodies[0]?.title).toBe('Copilot Summary');
    expect(String(insertedBodies[0]?.markdown)).toContain('Grounded Summary');

    controller.destroy();
    mount.remove();
  });
});

import type { NimiAppScope, NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import { describe, expect, it, vi } from 'vitest';
import {
  buildCopilotMessages,
  extractSqlFromCopilotOutput,
  runCopilotStream,
} from '../../src/nimi/copilot.js';
import {
  attachSiyuanScopeLifecycle,
} from '../../src/nimi/shell-bootstrap.js';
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

  function connectedSnapshot(owner = 'alice'): NimiAppSessionSnapshot {
    const scope = { viewKey: 'connection-1', signal: new AbortController().signal } as NimiAppScope;
    return {
      identity: { status: 'signed-in', viewKey: owner, user: { accountId: owner, displayName: owner }, signal: new AbortController().signal },
      runtime: { status: 'connected', scope }, view: { viewKey: scope.viewKey, scope }, webView: null,
      busy: 'none', issue: null, pendingRevocation: false, revoked: false,
    };
  }

  it('distinguishes a retained interruption from a new account or explicit sign-out', () => {
    const first = connectedSnapshot();
    const target = Object.assign(new EventTarget(), { snapshot: first });
    const onTransientDisconnect = vi.fn();
    const onAccountChanged = vi.fn();
    const onAccountRevoked = vi.fn();
    const detach = attachSiyuanScopeLifecycle(target, { onTransientDisconnect, onAccountChanged, onAccountRevoked });
    expect(detach.getState().viewKey).toBe('connection-1');
    target.snapshot = { ...first, runtime: { status: 'recovering' }, view: { viewKey: 'connection-1', scope: null } };
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(onTransientDisconnect).toHaveBeenCalledWith(expect.objectContaining({ retained: true }));
    expect(onAccountRevoked).not.toHaveBeenCalled();
    target.snapshot = connectedSnapshot('bob');
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(onAccountChanged).toHaveBeenCalledTimes(1);
    target.snapshot = { ...first, view: null, identity: { status: 'signed-out' }, runtime: { status: 'disconnected', reason: 'signed-out' } };
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(onAccountRevoked).toHaveBeenCalledWith(expect.objectContaining({ reason: 'signed-out', revocationLatched: false }));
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

  it('honors revocation on first mount and never equates an empty view with loss of account access', () => {
    const initial = connectedSnapshot();
    const target = Object.assign(new EventTarget(), {
      snapshot: { ...initial, revoked: true, view: null } as NimiAppSessionSnapshot,
    });
    const onAccountRevoked = vi.fn();
    const detach = attachSiyuanScopeLifecycle(target, { onAccountRevoked });
    expect(detach.getState().posture).toBe('revoked');
    expect(onAccountRevoked).toHaveBeenCalledTimes(1);
    target.snapshot = { ...initial, runtime: { status: 'connecting' }, view: null };
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(detach.getState().revocationLatched).toBe(false);
    expect(detach.getState().viewKey).toBeNull();
    target.snapshot = initial;
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(detach.getState().posture).toBe('connected');
    detach();
  });

  it('aborts in-flight AI generation and blocks stale writes across notebook switch, reload, and account revocation', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const shellTarget = Object.assign(new EventTarget(), { snapshot: connectedSnapshot() });
    const insertedBodies: Array<Record<string, unknown>> = [];
    let writeAbortObserved = false;
    let releasePendingWrite!: () => void;

    const twoNotebookSnapshot: SiyuanKnowledgeSnapshot = {
      version: '3.9.0',
      notebooks: [
        { id: '20261219120000-nb00001', name: 'Research', icon: '1f4d4', closed: false, sort: 0 },
        { id: '20261219120000-nb00002', name: 'Personal', icon: '1f4d3', closed: false, sort: 1 },
      ],
      recentDocs: [
        {
          id: '20261219120100-doc0001',
          box: '20261219120000-nb00001',
          hpath: '/Research/DocA',
          content: 'DocA',
          type: 'd',
        },
      ],
      totalBlocks: 10,
      workspaceDir: 'D:/ws/vault-1',
      writeFence: {
        sessionEpoch: 1,
        windowEpoch: 1,
        backendInstanceId: 'inst-1',
        workspaceDir: 'D:/ws/vault-1',
      },
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/nimi-siyuan/knowledge-snapshot')) {
        return new Response(JSON.stringify({ ok: true, ...twoNotebookSnapshot }), { status: 200 });
      }
      if (url.endsWith('/api/nimi-siyuan/search')) {
        return new Response(JSON.stringify({ ok: true, blocks: twoNotebookSnapshot.recentDocs }), { status: 200 });
      }
      if (url.endsWith('/api/nimi-siyuan/insert-note')) {
        return new Promise<Response>((resolve, reject) => {
          const signal = init?.signal;
          const onAbort = () => {
            writeAbortObserved = true;
            reject(new DOMException('Aborted', 'AbortError'));
          };
          if (signal?.aborted) {
            onAbort();
            return;
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          releasePendingWrite = () => {
            insertedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
            resolve(new Response(JSON.stringify({ ok: true, mode: 'create', docId: '20261219121000-newdoc1' }), { status: 200 }));
          };
        });
      }
      return new Response(JSON.stringify({ ok: false, error: `Unhandled ${url}` }), { status: 404 });
    };

    let releaseSecondDelta!: () => void;
    let streamCanceled = false;
    let runCount = 0;

    const mockRequireRuntime = (async () => {
      runCount += 1;
      const currentRun = runCount;
      return {
        ok: true,
        scope: {
          viewKey: 'connection-1',
          signal: new AbortController().signal,
          client: {
            ai: {
              text: {
                streamTurn: async () => ({
                  cancel: async () => {
                    streamCanceled = true;
                  },
                  async *[Symbol.asyncIterator]() {
                    if (currentRun === 1) {
                      yield { type: 'delta', text: 'First chunk for Research ' };
                      await new Promise<void>((resolve) => {
                        releaseSecondDelta = resolve;
                      });
                      yield { type: 'delta', text: 'STALE CHUNK MUST NOT LAND' };
                      yield { type: 'completed' };
                    } else {
                      yield { type: 'delta', text: 'Completed Research Draft' };
                      yield { type: 'completed' };
                    }
                  },
                }),
              },
            },
          },
        },
      };
    }) as unknown as Parameters<typeof runCopilotStream>[0]['requireRuntime'];

    const controller = mountSiyuanOverlayApp(mount, {
      skipIframeBoot: true,
      fetchImpl: mockFetch,
      requireRuntime: mockRequireRuntime,
      shellElement: shellTarget,
    });

    controller.openDrawer('draft');
    await new Promise((resolve) => setTimeout(resolve, 25));

    const notebookSelect = mount.querySelector('[data-testid="nimi-siyuan-notebook"]') as HTMLSelectElement;
    const runBtn = mount.querySelector('[data-testid="nimi-siyuan-run"]') as HTMLButtonElement;
    const createBtn = mount.querySelector('[data-testid="nimi-siyuan-create-doc"]') as HTMLButtonElement;

    // 1. Start generation in Research notebook, then switch to Personal notebook mid-stream!
    expect(notebookSelect.value).toBe('20261219120000-nb00001');
    runBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(controller.getOutputText()).toContain('First chunk for Research');

    notebookSelect.value = '20261219120000-nb00002';
    notebookSelect.dispatchEvent(new Event('change'));
    releaseSecondDelta();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(streamCanceled).toBe(true);
    expect(controller.getOutputText()).toBe('');
    expect(createBtn.disabled).toBe(true);

    // 2. Complete a draft in Research notebook, then switch to Personal -> Create Note stays disabled (cross-notebook fence)!
    notebookSelect.value = '20261219120000-nb00001';
    notebookSelect.dispatchEvent(new Event('change'));
    runBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 35));
    expect(controller.getOutputText()).toBe('Completed Research Draft');
    expect(createBtn.disabled).toBe(false);

    notebookSelect.value = '20261219120000-nb00002';
    notebookSelect.dispatchEvent(new Event('change'));
    expect(createBtn.disabled).toBe(true);
    createBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(insertedBodies).toHaveLength(0);

    // 3. Switch back to Research (same notebook) and start a pending write, then fire reload (pagehide) -> aborts pending write!
    notebookSelect.value = '20261219120000-nb00001';
    notebookSelect.dispatchEvent(new Event('change'));
    expect(createBtn.disabled).toBe(false);
    createBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 15));

    window.dispatchEvent(new Event('pagehide'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(writeAbortObserved).toBe(true);
    expect(insertedBodies).toHaveLength(0);

    // 4. Account revocation clears output and latches revocation (blocking further runs & writes)
    shellTarget.snapshot = { ...shellTarget.snapshot, revoked: true, view: null };
    shellTarget.dispatchEvent(new Event('nimi:state-change'));
    expect(controller.isRevocationLatched()).toBe(true);
    expect(controller.getOutputText()).toBe('');
    expect(runBtn.disabled).toBe(true);
    expect(createBtn.disabled).toBe(true);

    shellTarget.snapshot = { ...shellTarget.snapshot, identity: { status: 'signed-out' }, runtime: { status: 'unavailable' } };
    shellTarget.dispatchEvent(new Event('nimi:state-change'));
    expect(controller.isRevocationLatched()).toBe(true);
    expect(runBtn.disabled).toBe(true);

    controller.destroy();
    mount.remove();
  });
});

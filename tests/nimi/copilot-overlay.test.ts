import { describe, expect, it, vi } from 'vitest';
import {
  buildCopilotMessages,
  extractSqlFromCopilotOutput,
  runCopilotStream,
} from '../../src/nimi/copilot.js';
import {
  attachSiyuanScopeLifecycle,
  REVOCATION_REASON_CODES,
  resolveNimiViewKey,
  type NimiSnapshotLike,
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

  it('resolves unified viewKey precedence without comparing scope.viewKey vs webView.viewKey or identity.viewKey', () => {
    const desktopConnected: NimiSnapshotLike = {
      identity: { status: 'signed-in', user: { accountId: 'acct-1' }, viewKey: 'identity-1' },
      runtime: { status: 'connected', scope: { viewKey: 'connection-42' } },
      pendingRevocation: false,
      issue: null,
      webView: null,
    };
    expect(resolveNimiViewKey({ snapshot: desktopConnected })).toBe('connection-42');
    expect(resolveNimiViewKey({ eventViewKey: 'connection-42', snapshot: desktopConnected })).toBe('connection-42');

    const webConnected: NimiSnapshotLike = {
      identity: { status: 'signed-in', user: { accountId: 'acct-1' }, viewKey: 'identity-1' },
      runtime: { status: 'connected', scope: { viewKey: 'connection-9' } },
      pendingRevocation: false,
      issue: null,
      webView: { viewKey: 'web-1-9', scope: { viewKey: 'connection-9' } },
    };
    expect(resolveNimiViewKey({ snapshot: webConnected })).toBe('web-1-9');
    expect(resolveNimiViewKey({ eventViewKey: 'web-1-9', snapshot: webConnected })).toBe('web-1-9');

    const desktopDisconnected: NimiSnapshotLike = {
      identity: { status: 'signed-in', user: { accountId: 'acct-1' }, viewKey: 'identity-1' },
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    };
    expect(resolveNimiViewKey({ snapshot: desktopDisconnected })).toBeNull();
  });

  it('keeps Desktop webView === null consistent across nimi:scope-change and same-tick nimi:state-change', () => {
    const target = new EventTarget() as EventTarget & { snapshot?: NimiSnapshotLike };
    const onConnected = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountRevoked = vi.fn();
    const detach = attachSiyuanScopeLifecycle(target, {
      onConnected,
      onTransientDisconnect,
      onAccountRevoked,
    });

    const connectedScope = { viewKey: 'connection-1' };
    const connectedSnap: NimiSnapshotLike = {
      identity: { status: 'signed-in', user: { accountId: 'acct-1' }, viewKey: 'identity-1' },
      runtime: { status: 'connected', scope: connectedScope },
      pendingRevocation: false,
      issue: null,
      webView: null,
    };
    target.snapshot = connectedSnap;
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: connectedScope, viewKey: 'connection-1', retained: false, reason: 'connected' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: { snapshot: connectedSnap },
    }));

    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(onTransientDisconnect).not.toHaveBeenCalled();
    expect(onAccountRevoked).not.toHaveBeenCalled();
    expect(detach.getState()).toMatchObject({
      posture: 'connected',
      viewKey: 'connection-1',
      accountId: 'acct-1',
      revocationLatched: false,
    });

    const disconnectedSnap: NimiSnapshotLike = {
      identity: { status: 'signed-in', user: { accountId: 'acct-1' }, viewKey: 'identity-1' },
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    };
    target.snapshot = disconnectedSnap;
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: { snapshot: disconnectedSnap },
    }));

    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountRevoked).not.toHaveBeenCalled();
    expect(detach.getState()).toMatchObject({
      posture: 'transient-disconnect',
      viewKey: null,
      revocationLatched: false,
    });
    detach();
  });

  it('enforces revocation-first for pendingRevocation + all 6 canonical codes, preserves revocationLatched on non-explicit signed-out, and clears ONLY on explicit runtime.reason === signed-out', () => {
    expect(REVOCATION_REASON_CODES.size).toBe(6);

    for (const code of REVOCATION_REASON_CODES) {
      const target = new EventTarget();
      const onAccountRevoked = vi.fn();
      const detach = attachSiyuanScopeLifecycle(target, { onAccountRevoked });

      target.dispatchEvent(new CustomEvent('nimi:state-change', {
        detail: {
          snapshot: {
            identity: { status: 'signed-in', user: { accountId: 'acct-1' } },
            runtime: { status: 'unavailable' },
            pendingRevocation: false,
            issue: { area: 'runtime', reasonCode: code, message: 'Revoked' },
            webView: null,
          } satisfies NimiSnapshotLike,
        },
      }));

      expect(detach.getState().revocationLatched).toBe(true);
      expect(detach.getState().posture).toBe('revoked');
      expect(onAccountRevoked).toHaveBeenCalledTimes(1);
      detach();
    }

    // Same-tick unexpected sign-out: nimi:revoked -> nimi:scope-change(revoked) -> nimi:state-change(identity: signed-out, runtime.reason !== 'signed-out')
    const target = new EventTarget() as EventTarget & { snapshot?: NimiSnapshotLike };
    const onAccountRevoked = vi.fn();
    const detach = attachSiyuanScopeLifecycle(target, { onAccountRevoked });

    target.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode: 'SDK_LOCAL_APP_UNAUTHENTICATED' } }));
    expect(detach.getState().revocationLatched).toBe(true);

    const nonExplicitSignOutSnap: NimiSnapshotLike = {
      identity: { status: 'signed-out' },
      runtime: { status: 'unavailable' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    };
    target.snapshot = nonExplicitSignOutSnap;
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: null, viewKey: null, retained: false, reason: 'revoked' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: { snapshot: nonExplicitSignOutSnap },
    }));
    expect(detach.getState().revocationLatched).toBe(true);
    expect(detach.getState().posture).toBe('revoked');

    // Disconnected without runtime.reason === 'signed-out' ALSO preserves revocationLatched
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: {
        snapshot: {
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected' },
          pendingRevocation: false,
          issue: null,
          webView: null,
        } satisfies NimiSnapshotLike,
      },
    }));
    expect(detach.getState().revocationLatched).toBe(true);

    // Explicit runtime.reason === 'signed-out' STILL keeps revocationLatched if pendingRevocation === true
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: {
        snapshot: {
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected', reason: 'signed-out' },
          pendingRevocation: true,
          issue: null,
          webView: null,
        } satisfies NimiSnapshotLike,
      },
    }));
    expect(detach.getState().revocationLatched).toBe(true);

    // Explicit runtime.reason === 'signed-out' STILL keeps revocationLatched if issue.reasonCode is a revocation code
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: {
        snapshot: {
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected', reason: 'signed-out' },
          pendingRevocation: false,
          issue: { area: 'runtime', reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED', message: 'Paused' },
          webView: null,
        } satisfies NimiSnapshotLike,
      },
    }));
    expect(detach.getState().revocationLatched).toBe(true);

    // ONLY explicit runtime.reason === 'signed-out' with pendingRevocation === false and no revocation code clears latch
    target.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: {
        snapshot: {
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected', reason: 'signed-out' },
          pendingRevocation: false,
          issue: null,
          webView: null,
        } satisfies NimiSnapshotLike,
      },
    }));
    expect(detach.getState().revocationLatched).toBe(false);
    expect(detach.getState().posture).toBe('signed-out');
    detach();
  });

  it('aborts in-flight AI generation and blocks stale writes across notebook switch, reload, and account revocation', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const shellTarget = new EventTarget();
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
    shellTarget.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' } }));
    expect(controller.isRevocationLatched()).toBe(true);
    expect(controller.getOutputText()).toBe('');
    expect(runBtn.disabled).toBe(true);
    expect(createBtn.disabled).toBe(true);

    // Non-explicit signed-out keeps revocation latched in the overlay
    shellTarget.dispatchEvent(new CustomEvent('nimi:state-change', {
      detail: {
        snapshot: {
          identity: { status: 'signed-out' },
          runtime: { status: 'unavailable' },
          pendingRevocation: false,
          issue: null,
          webView: null,
        } satisfies NimiSnapshotLike,
      },
    }));
    expect(controller.isRevocationLatched()).toBe(true);
    expect(runBtn.disabled).toBe(true);

    controller.destroy();
    mount.remove();
  });
});

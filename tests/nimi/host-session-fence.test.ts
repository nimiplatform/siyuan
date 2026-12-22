// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  SiyuanKnowledgeCompanion,
  type KnowledgeIntegrationClient,
  type SiyuanKnowledgeProviderBackend,
} from '../../src-electron/knowledge-companion.js';
import {
  SiyuanHostSessionCoordinator,
  SiyuanWriteFenceError,
  type SiyuanHostBackendLike,
} from '../../src-electron/session-lifecycle.js';

function createMockBackend(options: {
  readonly instanceId: string;
  readonly workspaceDir: string;
  readonly onStop?: () => Promise<void>;
  readonly blockNotebookMap?: Record<string, string>;
}): SiyuanHostBackendLike & {
  readonly stopMock: ReturnType<typeof vi.fn>;
  readonly appendBlockMock: ReturnType<typeof vi.fn>;
  readonly createDocMock: ReturnType<typeof vi.fn>;
} {
  const stopMock = vi.fn(async () => {
    if (options.onStop) {
      await options.onStop();
    }
  });
  const appendBlockMock = vi.fn(async (parentId: string) => ({
    blockId: '20261222000001-newblk1',
    parentId,
  }));
  const createDocMock = vi.fn(async () => '20261222000002-newdoc1');

  return {
    stopMock,
    appendBlockMock,
    createDocMock,
    getInstanceId: () => options.instanceId,
    getWorkspaceDir: () => options.workspaceDir,
    getVersion: async () => '3.9.0',
    listNotebooks: async () => [
      { id: '20261222000000-nb00001', name: 'Alpha', icon: '', sort: 0, sortMode: 0, closed: false },
      { id: '20261222000000-nb00002', name: 'Beta', icon: '', sort: 1, sortMode: 0, closed: false },
    ],
    searchBlocks: async () => [],
    ensureWritableNotebook: async (preferred?: string) => ({
      id: preferred ?? '20261222000000-nb00001',
      name: preferred === '20261222000000-nb00002' ? 'Beta' : 'Alpha',
      icon: '',
      sort: 0,
      sortMode: 0,
      closed: false,
    }),
    createDocWithMd: createDocMock,
    appendBlock: appendBlockMock,
    assertBlockInNotebook: async (blockId: string, expectedNotebookId: string) => {
      const actualNotebook = options.blockNotebookMap?.[blockId];
      if (!actualNotebook || actualNotebook !== expectedNotebookId) {
        throw new Error(`Block ${blockId} belongs to ${actualNotebook ?? 'unknown'}, not ${expectedNotebookId}`);
      }
      return { id: blockId, box: actualNotebook, root_id: blockId };
    },
    stop: stopMock,
  };
}

function createMockIntegration(): KnowledgeIntegrationClient {
  return {
    registerProvider: vi.fn(async () => ({ targetRef: 'target-siyuan-test' })),
    pollProvider: vi.fn(async () => ({ calls: [], canceledCallIds: [] })),
    completeProvider: vi.fn(async () => undefined),
    unregisterProvider: vi.fn(async () => undefined),
  } as unknown as KnowledgeIntegrationClient;
}

describe('Host Session Lifecycle & Cross-Window / Cross-Account Write Fence', () => {
  it('unconditionally stops SiYuan kernel, aborts in-flight work, and resets windows on onSessionInvalidated even when cause.retryable is true', async () => {
    const events: string[] = [];
    let releaseStop!: () => void;
    const stopGate = new Promise<void>((resolve) => {
      releaseStop = resolve;
    });

    let backendCounter = 0;
    const backends: Array<ReturnType<typeof createMockBackend>> = [];
    const companionStops = vi.fn();

    const coordinator = new SiyuanHostSessionCoordinator({
      createBackend: () => {
        backendCounter += 1;
        const b = createMockBackend({
          instanceId: `backend-${backendCounter}`,
          workspaceDir: 'D:/ws/user-1',
          onStop: backendCounter === 1
            ? async () => {
                events.push('backend-1-stop-start');
                await stopGate;
                events.push('backend-1-stop-done');
              }
            : undefined,
        });
        backends.push(b);
        events.push(`backend-${backendCounter}-created`);
        return b;
      },
      createCompanion: () => ({
        serve: async () => undefined,
        stop: () => {
          companionStops();
          events.push('companion-stopped');
        },
      }),
      destroyWindows: () => {
        events.push('windows-destroyed');
      },
      createWindow: async () => {
        events.push('window-recreated');
      },
      recreateWindowOnInvalidation: true,
    });

    coordinator.startInitialBackend();
    coordinator.registerWindow(101);
    await coordinator.handleSessionReady({ integration: createMockIntegration() });

    const preInvalidationSignal = coordinator.createRequestSignal();
    const preInvalidationFence = coordinator.getWriteFenceToken();
    expect(preInvalidationFence).not.toBeNull();
    expect(preInvalidationSignal.aborted).toBe(false);

    // Retryable cause MUST STILL trigger full unconditional teardown with ZERO retention!
    const invalidationPromise = coordinator.handleSessionInvalidated({
      reasonCode: 'RUNTIME_TEMPORARILY_UNAVAILABLE',
      retryable: true,
    });

    // Synchronously detached & aborted before backend.stop() finishes
    expect(preInvalidationSignal.aborted).toBe(true);
    expect(coordinator.getBackend()).toBeUndefined();
    expect(coordinator.isResettingRenderer()).toBe(true);
    expect(companionStops).toHaveBeenCalledTimes(1);
    expect(events).toContain('windows-destroyed');
    expect(events).not.toContain('window-recreated');

    // Releasing backend.stop() completes shutdown cleanly before recreating the window
    releaseStop();
    await invalidationPromise;

    expect(backends[0]?.stopMock).toHaveBeenCalledTimes(1);
    expect(coordinator.isResettingRenderer()).toBe(false);
    expect(events.indexOf('backend-1-stop-done')).toBeLessThan(events.indexOf('window-recreated'));

    // Rebinding a new session starts a brand-new backend cleanly AFTER stop completed
    await coordinator.handleSessionReady({ integration: createMockIntegration() });
    expect(backends).toHaveLength(2);
    expect(coordinator.getBackend()?.getInstanceId()).toBe('backend-2');

    // Any stale write carrying the pre-invalidation fence is rejected with 409 WRITE_FENCE_MISMATCH
    expect(() => coordinator.assertWriteFence(preInvalidationFence, {
      mode: 'create',
      notebookId: '20261222000000-nb00001',
    })).toThrowError(SiyuanWriteFenceError);
  });

  it('still recreates window cleanly when handleSessionReady arrives while handleSessionInvalidated stop is pending', async () => {
    const events: string[] = [];
    let releaseStop!: () => void;
    const stopBlocker = new Promise<void>((resolve) => {
      releaseStop = resolve;
    });
    let createdBackends = 0;
    let windowsRecreated = 0;
    const coordinator = new SiyuanHostSessionCoordinator({
      createBackend: () => {
        createdBackends += 1;
        const id = createdBackends;
        return createMockBackend({
          instanceId: `backend-${id}`,
          workspaceDir: `D:/ws/rebind-${id}`,
          onStop: async () => {
            if (id === 1) {
              await stopBlocker;
            }
            events.push(`stop-${id}`);
          },
        });
      },
      createCompanion: () => ({
        serve: async () => {},
        stop: () => {},
      }),
      destroyWindows: () => events.push('destroy'),
      createWindow: async () => {
        windowsRecreated += 1;
        events.push('recreate');
      },
      recreateWindowOnInvalidation: true,
    });

    coordinator.startInitialBackend();
    coordinator.registerWindow(1);

    const invPromise = coordinator.handleSessionInvalidated({ retryable: true });
    // Session rebinds BEFORE stoppingBackend.stop() completes!
    const readyPromise = coordinator.handleSessionReady({ integration: createMockIntegration() });

    expect(windowsRecreated).toBe(0);
    releaseStop();
    await Promise.all([invPromise, readyPromise]);

    expect(windowsRecreated).toBe(1);
    expect(coordinator.isResettingRenderer()).toBe(false);
    expect(coordinator.getBackend()?.getInstanceId()).toBe('backend-2');
    expect(events.indexOf('stop-1')).toBeLessThan(events.indexOf('recreate'));
  });

  it('rejects stale writes across window reload, window switch, workspace mismatch, and mid-flight invalidation', async () => {
    const backend = createMockBackend({
      instanceId: 'backend-fixed-1',
      workspaceDir: 'D:/ws/vault-a',
    });
    const coordinator = new SiyuanHostSessionCoordinator({
      createBackend: () => backend,
    });
    coordinator.startInitialBackend();
    coordinator.registerWindow(1);

    const fenceWin1 = coordinator.getWriteFenceToken()!;
    expect(fenceWin1.windowEpoch).toBe(1);

    // Valid write passes
    const validCtx = coordinator.assertWriteFence(
      {
        ...fenceWin1,
        expectedNotebookId: '20261222000000-nb00001',
      },
      { mode: 'create', notebookId: '20261222000000-nb00001' },
    );
    expect(() => validCtx.verifyStillValid()).not.toThrow();

    // Window reload bumps windowEpoch and aborts the in-flight context mid-flight!
    coordinator.notifyWindowReload(1);
    expect(validCtx.signal.aborted).toBe(true);
    expect(() => validCtx.verifyStillValid()).toThrowError(SiyuanWriteFenceError);

    // Stale windowEpoch from before reload is rejected fail-closed (409)
    try {
      coordinator.assertWriteFence(fenceWin1, { mode: 'create', notebookId: '20261222000000-nb00001' });
      expect.unreachable('Expected stale windowEpoch to be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(SiyuanWriteFenceError);
      expect((error as SiyuanWriteFenceError).reasonCode).toBe('WRITE_FENCE_MISMATCH');
      expect((error as SiyuanWriteFenceError).status).toBe(409);
    }

    // Switching focus to a second window invalidates the first window's fence
    const fenceAfterReload = coordinator.getWriteFenceToken()!;
    coordinator.notifyWindowFocused(2);
    expect(() => coordinator.assertWriteFence(fenceAfterReload, {
      mode: 'create',
      notebookId: '20261222000000-nb00001',
    })).toThrowError(SiyuanWriteFenceError);

    // Wrong workspaceDir or mismatched expectedNotebookId / expectedParentBlockId is rejected fail-closed
    const currentFence = coordinator.getWriteFenceToken()!;
    expect(() => coordinator.assertWriteFence(
      { ...currentFence, workspaceDir: 'D:/ws/vault-b' },
      { mode: 'create', notebookId: '20261222000000-nb00001' },
    )).toThrowError(SiyuanWriteFenceError);

    expect(() => coordinator.assertWriteFence(
      { ...currentFence, expectedNotebookId: '20261222000000-nb00001' },
      { mode: 'create', notebookId: '20261222000000-nb00002' },
    )).toThrowError(SiyuanWriteFenceError);

    expect(() => coordinator.assertWriteFence(
      { ...currentFence, expectedParentBlockId: '20261222000000-doc0001' },
      { mode: 'append', parentBlockId: '20261222000000-doc0002' },
    )).toThrowError(SiyuanWriteFenceError);
  });

  it('fences SiyuanKnowledgeCompanion writes by notebook ownership and session validity', async () => {
    let fenceValid = true;
    const backend = createMockBackend({
      instanceId: 'backend-comp-1',
      workspaceDir: 'D:/ws/vault-a',
      blockNotebookMap: {
        '20261222000000-doc0001': '20261222000000-nb00001',
      },
    });
    const companion = new SiyuanKnowledgeCompanion(
      createMockIntegration(),
      backend as unknown as SiyuanKnowledgeProviderBackend,
      {
        isFenceValid: () => fenceValid,
        expectedWorkspaceDir: 'D:/ws/vault-a',
        expectedBackendInstanceId: 'backend-comp-1',
      },
    );

    // Cross-notebook append mismatch fails closed without touching appendBlock
    await expect(
      companion.executeOperation(
        'knowledge.append_note',
        JSON.stringify({
          notebook_id: '20261222000000-nb00002',
          parent_block_id: '20261222000000-doc0001',
          markdown: 'Should never land across notebooks',
        }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('KNOWLEDGE_WRITE_FENCE_MISMATCH');
    expect(backend.appendBlockMock).not.toHaveBeenCalled();

    // Matching notebook + block succeeds
    const okResult = await companion.executeOperation(
      'knowledge.append_note',
      JSON.stringify({
        notebook_id: '20261222000000-nb00001',
        parent_block_id: '20261222000000-doc0001',
        markdown: 'Valid fenced append',
      }),
      new AbortController().signal,
    );
    expect(okResult.mode).toBe('append_block');
    expect(backend.appendBlockMock).toHaveBeenCalledTimes(1);

    // After session invalidation, companion writes fail closed without calling createDocWithMd
    fenceValid = false;
    await expect(
      companion.executeOperation(
        'knowledge.append_note',
        JSON.stringify({
          notebook_id: '20261222000000-nb00001',
          title: 'Stale Session Note',
          markdown: 'Must never commit after invalidation',
        }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('KNOWLEDGE_SESSION_INVALIDATED');
    expect(backend.createDocMock).not.toHaveBeenCalled();
  });
});

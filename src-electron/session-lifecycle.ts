import {
  SiyuanKnowledgeCompanion,
  type KnowledgeIntegrationClient,
  type SiyuanKnowledgeProviderBackend,
} from './knowledge-companion.js';

export interface SiyuanWriteFenceToken {
  readonly sessionEpoch: number;
  readonly windowEpoch: number;
  readonly backendInstanceId: string;
  readonly workspaceDir: string;
}

export interface SiyuanWriteRequestFence {
  readonly sessionEpoch?: number;
  readonly windowEpoch?: number;
  readonly backendInstanceId?: string;
  readonly workspaceDir?: string;
  readonly expectedNotebookId?: string;
  readonly expectedParentBlockId?: string;
}

export type SiyuanWriteFenceErrorCode =
  | 'WRITE_FENCE_MISMATCH'
  | 'WRITE_FENCE_ABORTED'
  | 'BACKEND_UNAVAILABLE';

export class SiyuanWriteFenceError extends Error {
  constructor(
    public readonly reasonCode: SiyuanWriteFenceErrorCode,
    message: string,
    public readonly status: number = reasonCode === 'BACKEND_UNAVAILABLE' ? 503 : 409,
  ) {
    super(message);
    this.name = 'SiyuanWriteFenceError';
  }
}

export interface SiyuanHostBackendLike extends SiyuanKnowledgeProviderBackend {
  getInstanceId(): string;
  getWorkspaceDir(): string;
  stop(): Promise<void>;
}

export interface SiyuanCompanionLike {
  serve(): Promise<void>;
  stop(): void;
}

export interface SiyuanHostSessionCoordinatorOptions<TBackend extends SiyuanHostBackendLike> {
  readonly createBackend: () => TBackend;
  readonly createCompanion?: (
    integration: KnowledgeIntegrationClient,
    backend: TBackend,
    fence: {
      readonly isFenceValid: () => boolean;
      readonly expectedWorkspaceDir: string;
      readonly expectedBackendInstanceId: string;
    },
  ) => SiyuanCompanionLike;
  readonly destroyWindows?: () => void;
  readonly createWindow?: () => Promise<void>;
  readonly recreateWindowOnInvalidation?: boolean;
  readonly onCompanionError?: (error: unknown) => void;
  readonly onResetError?: (error: unknown) => void;
}

export interface VerifiedWriteContext<TBackend extends SiyuanHostBackendLike> {
  readonly backend: TBackend;
  readonly signal: AbortSignal;
  readonly verifyStillValid: () => void;
}

export class SiyuanHostSessionCoordinator<TBackend extends SiyuanHostBackendLike> {
  private sessionEpoch = 1;
  private invalidationEpoch = 0;
  private windowEpoch = 0;
  private activeWindowId: number | null = null;
  private sessionAbort = new AbortController();
  private windowAbort = new AbortController();
  private backend: TBackend | undefined;
  private companion: SiyuanCompanionLike | undefined;
  private transitionChain: Promise<void> = Promise.resolve();
  private quitting = false;
  private resettingRendererCount = 0;
  private windowNeedsRecreate = false;

  constructor(private readonly options: SiyuanHostSessionCoordinatorOptions<TBackend>) {}

  getSessionEpoch(): number {
    return this.sessionEpoch;
  }

  getWindowEpoch(): number {
    return this.windowEpoch;
  }

  getActiveWindowId(): number | null {
    return this.activeWindowId;
  }

  getBackend(): TBackend | undefined {
    return this.backend;
  }

  isResettingRenderer(): boolean {
    return this.resettingRendererCount > 0;
  }

  isQuitting(): boolean {
    return this.quitting;
  }

  startInitialBackend(): TBackend {
    if (this.quitting) {
      throw new SiyuanWriteFenceError('BACKEND_UNAVAILABLE', 'Host is shutting down.', 503);
    }
    if (!this.backend) {
      this.backend = this.options.createBackend();
    }
    return this.backend;
  }

  getWriteFenceToken(): SiyuanWriteFenceToken | null {
    if (this.quitting || !this.backend) {
      return null;
    }
    return {
      sessionEpoch: this.sessionEpoch,
      windowEpoch: this.windowEpoch,
      backendInstanceId: this.backend.getInstanceId(),
      workspaceDir: this.backend.getWorkspaceDir(),
    };
  }

  createRequestSignal(requestSignal?: AbortSignal): AbortSignal {
    const signals: AbortSignal[] = [this.sessionAbort.signal, this.windowAbort.signal];
    if (requestSignal) {
      signals.push(requestSignal);
    }
    return AbortSignal.any(signals);
  }

  private bumpWindowEpoch(reason: string): number {
    this.windowEpoch += 1;
    const prev = this.windowAbort;
    this.windowAbort = new AbortController();
    prev.abort(new Error(reason));
    return this.windowEpoch;
  }

  private bumpSessionEpoch(reason: string): number {
    this.sessionEpoch += 1;
    const prev = this.sessionAbort;
    this.sessionAbort = new AbortController();
    prev.abort(new Error(reason));
    return this.sessionEpoch;
  }

  registerWindow(windowId: number): number {
    this.activeWindowId = windowId;
    return this.bumpWindowEpoch('Window registered');
  }

  notifyWindowReload(windowId: number): number {
    this.activeWindowId = windowId;
    return this.bumpWindowEpoch('Window reloaded');
  }

  notifyWindowFocused(windowId: number): number {
    if (this.activeWindowId !== null && this.activeWindowId !== windowId) {
      this.activeWindowId = windowId;
      return this.bumpWindowEpoch('Switched active window');
    }
    this.activeWindowId = windowId;
    return this.windowEpoch;
  }

  unregisterWindow(windowId: number): number {
    if (this.activeWindowId === windowId) {
      this.activeWindowId = null;
      return this.bumpWindowEpoch('Active window closed');
    }
    return this.windowEpoch;
  }

  async ensureBackendForRenderer(): Promise<TBackend> {
    await this.transitionChain;
    if (this.quitting) {
      throw new SiyuanWriteFenceError('BACKEND_UNAVAILABLE', 'Host is shutting down.', 503);
    }
    if (!this.backend) {
      this.backend = this.options.createBackend();
    }
    return this.backend;
  }

  handleSessionReady(services: { readonly integration: KnowledgeIntegrationClient }): Promise<void> {
    if (this.quitting) {
      return Promise.resolve();
    }
    this.companion?.stop();
    this.companion = undefined;

    const readyEpoch = this.bumpSessionEpoch('Session rebound');
    const task = async (): Promise<void> => {
      if (this.quitting || readyEpoch !== this.sessionEpoch) {
        return;
      }
      if (!this.backend) {
        this.backend = this.options.createBackend();
      }
      const activeBackend = this.backend;
      const expectedWorkspaceDir = activeBackend.getWorkspaceDir();
      const expectedBackendInstanceId = activeBackend.getInstanceId();
      const fence = {
        isFenceValid: () => !this.quitting
          && readyEpoch === this.sessionEpoch
          && this.backend === activeBackend,
        expectedWorkspaceDir,
        expectedBackendInstanceId,
      };
      const nextCompanion = this.options.createCompanion
        ? this.options.createCompanion(services.integration, activeBackend, fence)
        : new SiyuanKnowledgeCompanion(services.integration, activeBackend, fence);

      if (this.quitting || readyEpoch !== this.sessionEpoch || this.backend !== activeBackend) {
        nextCompanion.stop();
        return;
      }

      this.companion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        this.options.onCompanionError?.(error);
      });
      if (this.windowNeedsRecreate && !this.quitting && this.options.createWindow) {
        this.windowNeedsRecreate = false;
        try {
          await this.options.createWindow();
        } catch (error) {
          this.options.onResetError?.(error);
        }
      }
    };

    const nextChain = this.transitionChain.then(task, task);
    this.transitionChain = nextChain.catch(() => undefined);
    return nextChain;
  }

  /**
   * Unconditional Desktop session invalidation handler.
   * NEVER inspects `cause.retryable` — always aborts in-flight operations, stops the
   * knowledge companion, stops the SiYuan Go kernel cleanly, and destroys existing windows.
   */
  handleSessionInvalidated(_cause?: unknown): Promise<void> {
    this.bumpSessionEpoch('Session invalidated');
    this.invalidationEpoch += 1;
    const thisInvalidationEpoch = this.invalidationEpoch;
    this.bumpWindowEpoch('Session invalidated');
    this.activeWindowId = null;

    this.companion?.stop();
    this.companion = undefined;

    const stoppingBackend = this.backend;
    this.backend = undefined;

    const shouldRecreateWindow = !this.quitting && this.options.recreateWindowOnInvalidation === true;
    if (shouldRecreateWindow) {
      this.windowNeedsRecreate = true;
      this.resettingRendererCount += 1;
    }

    try {
      this.options.destroyWindows?.();
    } catch (error) {
      this.options.onResetError?.(error);
    }

    const task = async (): Promise<void> => {
      try {
        if (stoppingBackend) {
          await stoppingBackend.stop();
        }
        if (
          shouldRecreateWindow
          && !this.quitting
          && this.windowNeedsRecreate
          && thisInvalidationEpoch === this.invalidationEpoch
          && this.options.createWindow
        ) {
          this.windowNeedsRecreate = false;
          try {
            await this.options.createWindow();
          } catch (error) {
            this.options.onResetError?.(error);
          }
        }
      } finally {
        if (shouldRecreateWindow) {
          this.resettingRendererCount = Math.max(0, this.resettingRendererCount - 1);
        }
      }
    };

    const nextChain = this.transitionChain.then(task, task);
    this.transitionChain = nextChain.catch(() => undefined);
    return nextChain;
  }

  assertWriteFence(
    fence: SiyuanWriteRequestFence | null | undefined,
    target: {
      readonly mode: 'create' | 'append';
      readonly notebookId?: string;
      readonly parentBlockId?: string;
    },
    requestSignal?: AbortSignal,
  ): VerifiedWriteContext<TBackend> {
    if (this.quitting || !this.backend) {
      throw new SiyuanWriteFenceError(
        'BACKEND_UNAVAILABLE',
        'Embedded SiYuan Go kernel is not running.',
        503,
      );
    }

    if (!fence || typeof fence !== 'object') {
      throw new SiyuanWriteFenceError(
        'WRITE_FENCE_MISMATCH',
        'Write fence metadata is required to commit changes into SiYuan.',
      );
    }

    const activeBackend = this.backend;
    const expectedSessionEpoch = this.sessionEpoch;
    const expectedWindowEpoch = this.windowEpoch;
    const expectedBackendInstanceId = activeBackend.getInstanceId();
    const expectedWorkspaceDir = activeBackend.getWorkspaceDir();

    if (
      fence.sessionEpoch !== expectedSessionEpoch
      || fence.windowEpoch !== expectedWindowEpoch
      || fence.backendInstanceId !== expectedBackendInstanceId
      || fence.workspaceDir !== expectedWorkspaceDir
    ) {
      throw new SiyuanWriteFenceError(
        'WRITE_FENCE_MISMATCH',
        'Stale write blocked: active window, workspace, or session changed before commit.',
      );
    }

    if (
      fence.expectedNotebookId
      && target.notebookId
      && fence.expectedNotebookId !== target.notebookId
    ) {
      throw new SiyuanWriteFenceError(
        'WRITE_FENCE_MISMATCH',
        'Stale write blocked: target notebook changed before commit.',
      );
    }

    if (
      target.mode === 'append'
      && fence.expectedParentBlockId
      && target.parentBlockId
      && fence.expectedParentBlockId !== target.parentBlockId
    ) {
      throw new SiyuanWriteFenceError(
        'WRITE_FENCE_MISMATCH',
        'Stale write blocked: target document or block changed before commit.',
      );
    }

    const signal = this.createRequestSignal(requestSignal);
    if (signal.aborted) {
      throw new SiyuanWriteFenceError(
        'WRITE_FENCE_ABORTED',
        'Write aborted because the window or session changed.',
      );
    }

    const verifyStillValid = (): void => {
      if (this.quitting || this.backend !== activeBackend) {
        throw new SiyuanWriteFenceError(
          'WRITE_FENCE_ABORTED',
          'Write aborted because the SiYuan kernel or session was invalidated.',
        );
      }
      if (
        signal.aborted
        || this.sessionEpoch !== expectedSessionEpoch
        || this.windowEpoch !== expectedWindowEpoch
        || activeBackend.getInstanceId() !== expectedBackendInstanceId
        || activeBackend.getWorkspaceDir() !== expectedWorkspaceDir
      ) {
        throw new SiyuanWriteFenceError(
          'WRITE_FENCE_ABORTED',
          'Write aborted because the active window, workspace, or account epoch changed mid-flight.',
        );
      }
    };

    return {
      backend: activeBackend,
      signal,
      verifyStillValid,
    };
  }

  async shutdown(): Promise<void> {
    this.quitting = true;
    this.bumpSessionEpoch('App shutting down');
    this.bumpWindowEpoch('App shutting down');
    this.activeWindowId = null;

    this.companion?.stop();
    this.companion = undefined;

    const stoppingBackend = this.backend;
    this.backend = undefined;

    const task = async (): Promise<void> => {
      if (stoppingBackend) {
        await stoppingBackend.stop();
      }
    };
    const finalChain = this.transitionChain.then(task, task);
    this.transitionChain = finalChain.catch(() => undefined);
    await finalChain;
  }
}

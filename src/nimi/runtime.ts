import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  isNimiSlotReady,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
  type NimiShellSlotState,
} from '@nimiplatform/app-shell';
import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';

export const SLOT_KNOWLEDGE_SYNTHESIZER = 'knowledge_synthesizer';
export const SIYUAN_AI_MAX_TOKENS = 2800;

export { isNimiConnectionRequiredResult, isNimiSlotReady, NIMI_CONNECTION_REQUIRED_REASON_CODE };

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

let requireRuntimeOverride: RequireRuntimeFn | null = null;
const activeCancelHandlers = new Set<() => void>();

export function setRequireRuntimeOverride(fn: RequireRuntimeFn | null): void {
  requireRuntimeOverride = fn;
}

export function isSynthesizerSlotConfigured(
  slot: NimiShellSlotState | null | undefined,
): boolean {
  if (!slot) return false;
  if (isNimiSlotReady(slot)) return true;
  return (
    slot.posture === 'local-configured' ||
    slot.posture === 'cloud-configured' ||
    slot.posture === 'external-configured'
  );
}

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort on disconnect or unmount
    }
  }
  return handlers.length;
}

export interface StreamSynthesizerOptions {
  readonly feature?: string;
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (chunk: string, fullText: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export type StreamSynthesizerResult =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'canceled'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'failed'; readonly message: string; readonly text: string };

/**
 * Streams an on-demand AI Knowledge Synthesizer turn through Nimi Runtime using
 * the declared `knowledge_synthesizer` slot with generous `maxTokens: 2800`.
 */
export async function streamKnowledgeSynthesizerTurn(
  options: StreamSynthesizerOptions,
): Promise<StreamSynthesizerResult> {
  const requireFn = options.requireRuntimeFn ?? requireRuntimeOverride ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: options.feature ?? 'AI Knowledge Synthesizer',
    slotId: SLOT_KNOWLEDGE_SYNTHESIZER,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  let fullText = '';
  let aborted = false;

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: SLOT_KNOWLEDGE_SYNTHESIZER },
    messages: options.messages,
    maxTokens: options.maxTokens ?? SIYUAN_AI_MAX_TOKENS,
    temperature: options.temperature ?? 0.6,
  });

  const cancelStream = () => {
    aborted = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || options.signal?.aborted || scope.signal.aborted) {
        return { status: 'canceled', text: fullText };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Knowledge Synthesizer failed'}${hint}`,
          text: fullText,
        };
      } else if (event.type === 'completed') {
        return { status: 'completed', text: fullText };
      }
    }
    return aborted
      ? { status: 'canceled', text: fullText }
      : { status: 'completed', text: fullText };
  } catch (error) {
    if (aborted || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: fullText };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      text: fullText,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export interface PassiveLifecycleCallbacks {
  /** Called on scope loss ONLY to abort in-flight AI streams. */
  readonly onAbortInFlightWork?: () => void;
  /** Called on transient disconnect (`retained: true`); local SiYuan vault MUST stay intact. */
  readonly onTransientDisconnect?: () => void;
  /** Called ONLY on explicit sign-out or revocation (`retained: false`). */
  readonly onAccountSessionCleared?: () => void;
}

/**
 * Passively attaches lifecycle listeners to the sibling `<nimi-shell>`.
 * Never prompts on startup and NEVER clears local notebooks, documents, blocks,
 * or flashcards on `nimi:scope-change({ scope: null, retained: true })`.
 */
export function attachPassiveNimiLifecycle(
  callbacks: PassiveLifecycleCallbacks = {},
  options: { readonly shell?: NimiShellElement | null } = {},
): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;

  const onScopeChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        scope?: unknown | null;
        retained?: boolean;
        reason?: string;
      }>
    ).detail;
    const nextScope = detail ? (detail.scope ?? null) : (boundShell?.scope ?? null);
    if (!nextScope) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
      if (
        detail?.retained === false &&
        (detail.reason === 'signed-out' || detail.reason === 'revoked')
      ) {
        callbacks.onAccountSessionCleared?.();
      } else {
        callbacks.onTransientDisconnect?.();
      }
    }
  };

  const onDisconnected = (event: Event) => {
    const detail = (
      event as CustomEvent<{ manual?: boolean; retained?: boolean }>
    ).detail;
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
    if (detail?.retained === false && detail?.manual === true) {
      callbacks.onAccountSessionCleared?.();
    } else {
      callbacks.onTransientDisconnect?.();
    }
  };

  const onRevoked = () => {
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
    callbacks.onAccountSessionCleared?.();
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 8000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}

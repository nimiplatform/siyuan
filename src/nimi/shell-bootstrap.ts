import type {
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';
import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';

/**
 * Canonical revocation / pause reason codes from `@nimiplatform/app-shell@0.27.0`.
 */
export const REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export interface NimiScopeLike {
  readonly signal?: AbortSignal;
  readonly viewKey?: string | null;
}

export interface NimiSnapshotLike {
  readonly identity:
    | { readonly status: 'checking' | 'signed-out' | 'unavailable' }
    | {
        readonly status: 'signed-in';
        readonly user?: { readonly accountId?: string | null } | null;
        readonly viewKey?: string | null;
        readonly signal?: AbortSignal;
      };
  readonly runtime:
    | {
        readonly status: 'disconnected' | 'unavailable';
        readonly reason?: 'manual-disconnect' | 'signed-out' | string;
      }
    | { readonly status: 'recovering' | 'connecting' }
    | {
        readonly status: 'connected';
        readonly scope: NimiScopeLike;
      };
  readonly busy?: 'none' | 'sign-in' | 'sign-out';
  readonly issue?: {
    readonly area?: 'identity' | 'runtime';
    readonly message?: string;
    readonly reasonCode?: string | null;
  } | null;
  readonly pendingRevocation?: boolean;
  readonly webView?: {
    readonly viewKey: string;
    readonly scope: NimiScopeLike | null;
  } | null;
}

export interface NimiScopeChangeDetail {
  readonly scope: NimiScopeLike | null;
  readonly viewKey?: string | null;
  readonly retained?: boolean;
  readonly reason?: NimiScopeChangeReason | string;
  readonly reasonCode?: string | null;
  readonly revocationLatched?: boolean;
}

export type SiyuanShellPosture =
  | 'connected'
  | 'transient-disconnect'
  | 'signed-out'
  | 'revoked';

export interface SiyuanShellLifecycleState {
  readonly posture: SiyuanShellPosture;
  readonly viewKey: string | null;
  readonly accountId: string | null;
  readonly revocationLatched: boolean;
  readonly reasonCode: string | null;
  readonly retained: boolean;
}

export interface SiyuanScopeLifecycleHandlers {
  readonly onConnected?: (detail: NimiScopeChangeDetail) => void;
  readonly onTransientDisconnect?: (detail: NimiScopeChangeDetail) => void;
  readonly onAccountRevoked?: (detail: NimiScopeChangeDetail) => void;
  readonly onAccountChanged?: (detail: {
    readonly previousAccountId: string | null;
    readonly nextAccountId: string | null;
  }) => void;
  readonly onStateChange?: (state: SiyuanShellLifecycleState) => void;
}

export function isRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return typeof reasonCode === 'string' && REVOCATION_REASON_CODES.has(reasonCode);
}

export function hasSnapshotRevocationSignal(
  snapshot: NimiSnapshotLike | NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  return snapshot.pendingRevocation === true || isRevocationReasonCode(snapshot.issue?.reasonCode);
}

/**
 * Only an explicit sign-out (`runtime.reason === 'signed-out'` with `pendingRevocation === false`
 * and no revocation `issue.reasonCode`) may clear an active `revocationLatched` state.
 */
export function isExplicitSignedOutSnapshot(
  snapshot: NimiSnapshotLike | NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  return (
    snapshot.identity.status === 'signed-out'
    && snapshot.runtime.status === 'disconnected'
    && snapshot.runtime.reason === 'signed-out'
    && snapshot.pendingRevocation !== true
    && !isRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

/**
 * Unified `viewKey` resolution matching `@nimiplatform/app-shell@0.27.0`:
 * `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`.
 * Never compares `scope.viewKey` (`connection-*`) against `webView.viewKey` (`web-*`)
 * or `identity.viewKey` (`identity-*`).
 */
export function resolveNimiViewKey(input: {
  readonly eventViewKey?: string | null;
  readonly snapshot?: NimiSnapshotLike | NimiAppSessionSnapshot | null;
  readonly scope?: NimiScopeLike | null;
}): string | null {
  const connectedScope = input.snapshot?.runtime.status === 'connected'
    ? input.snapshot.runtime.scope
    : null;
  return (
    input.eventViewKey
    ?? input.snapshot?.webView?.viewKey
    ?? input.scope?.viewKey
    ?? connectedScope?.viewKey
    ?? null
  );
}

function readShellSnapshot(target: EventTarget | null): NimiSnapshotLike | null {
  if (!target || typeof target !== 'object') {
    return null;
  }
  const maybeSnapshot = (target as { readonly snapshot?: unknown }).snapshot;
  if (!maybeSnapshot || typeof maybeSnapshot !== 'object') {
    return null;
  }
  const candidate = maybeSnapshot as Partial<NimiSnapshotLike>;
  if (!candidate.identity || !candidate.runtime) {
    return null;
  }
  return candidate as NimiSnapshotLike;
}

function readAccountId(snapshot: NimiSnapshotLike | null): string | null {
  if (!snapshot || snapshot.identity.status !== 'signed-in') {
    return null;
  }
  const id = snapshot.identity.user?.accountId;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

let initialized = false;

/**
 * Registers `<nimi-shell>` once for the native Electron renderer and injects
 * `#nimi-shell-bootstrap` in production bundles when Vite did not pre-inject it.
 * Passive startup only — never interrupts local SiYuan editing or forces sign-in.
 */
export function initNimiShellForNativeRenderer(): void {
  if (initialized || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (
    !document.getElementById('nimi-shell-bootstrap')
    && typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined'
  ) {
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = 'nimi-shell-bootstrap';
    script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
    document.head.appendChild(script);
  }

  registerNimiShellElements();
}

export interface SiyuanScopeLifecycleCleanup {
  (): void;
  readonly getState: () => SiyuanShellLifecycleState;
}

/**
 * Attaches passive `@nimiplatform/app-shell@0.27.0` lifecycle handling to `<nimi-shell>`.
 *
 * - Unified `viewKey` precedence (`ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`).
 * - Revocation-first (`snapshot.pendingRevocation` + all 6 canonical `REVOCATION_REASON_CODES`).
 * - Preserves active `revocationLatched` on non-explicit `identity: signed-out` (same-tick
 *   unexpected sign-out where `runtime.reason !== 'signed-out'`), clearing it ONLY on explicit
 *   `runtime.reason === 'signed-out'` (with `pendingRevocation === false` and no revocation
 *   `issue.reasonCode`) or a clean re-established connected session.
 * - Handles Desktop `webView === null` consistently across `nimi:scope-change` and same-tick
 *   `nimi:state-change`.
 */
export function attachSiyuanScopeLifecycle(
  shellElement: EventTarget | null,
  handlers: SiyuanScopeLifecycleHandlers,
): SiyuanScopeLifecycleCleanup {
  let state: SiyuanShellLifecycleState = {
    posture: 'signed-out',
    viewKey: null,
    accountId: null,
    revocationLatched: false,
    reasonCode: null,
    retained: false,
  };
  let hadPrivateSession = false;
  let lastAdmittedAccountId: string | null = null;
  let initializedFromSnapshot = false;

  const emitState = (next: SiyuanShellLifecycleState): void => {
    const changed = next.posture !== state.posture
      || next.viewKey !== state.viewKey
      || next.accountId !== state.accountId
      || next.revocationLatched !== state.revocationLatched
      || next.reasonCode !== state.reasonCode
      || next.retained !== state.retained;
    state = next;
    if (changed) {
      handlers.onStateChange?.(state);
    }
  };

  if (!shellElement) {
    const noop = (() => undefined) as (() => void) & { getState: () => SiyuanShellLifecycleState };
    noop.getState = () => state;
    return noop;
  }

  const checkAccountSwitch = (nextAccountId: string | null): boolean => {
    if (!nextAccountId) {
      return false;
    }
    if (lastAdmittedAccountId !== null && lastAdmittedAccountId !== nextAccountId) {
      const previousAccountId = lastAdmittedAccountId;
      lastAdmittedAccountId = nextAccountId;
      handlers.onAccountChanged?.({ previousAccountId, nextAccountId });
      return true;
    }
    if (lastAdmittedAccountId === null) {
      lastAdmittedAccountId = nextAccountId;
    }
    return false;
  };

  const applyRevocation = (reasonCode: string | null, detail?: Partial<NimiScopeChangeDetail>): void => {
    const wasRevoked = state.revocationLatched && state.posture === 'revoked';
    hadPrivateSession = false;
    emitState({
      posture: 'revoked',
      viewKey: null,
      accountId: null,
      revocationLatched: true,
      reasonCode: reasonCode ?? state.reasonCode,
      retained: false,
    });
    if (!wasRevoked) {
      handlers.onAccountRevoked?.({
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'revoked',
        reasonCode: reasonCode ?? state.reasonCode,
        revocationLatched: true,
        ...detail,
      });
    }
  };

  const handleRevoked = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly reasonCode?: string } | undefined>).detail;
    applyRevocation(typeof detail?.reasonCode === 'string' ? detail.reasonCode : null);
  };

  const handleScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<NimiScopeChangeDetail>).detail;
    if (!detail) {
      return;
    }

    const snapshot = readShellSnapshot(shellElement);
    const viewKey = resolveNimiViewKey({
      eventViewKey: detail.viewKey,
      snapshot,
      scope: detail.scope,
    });
    const nextAccountId = snapshot ? readAccountId(snapshot) : state.accountId;
    const reasonCode = snapshot?.issue?.reasonCode ?? null;
    const snapshotRevoked = hasSnapshotRevocationSignal(snapshot);

    if (nextAccountId && checkAccountSwitch(nextAccountId)) {
      handlers.onAccountRevoked?.({
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'session-changed',
        revocationLatched: state.revocationLatched,
      });
    }

    // Revocation-first across scope changes.
    if (detail.reason === 'revoked' || snapshotRevoked) {
      applyRevocation(reasonCode);
      return;
    }

    if (detail.scope) {
      const wasConnectedSameView = state.posture === 'connected'
        && !state.revocationLatched
        && state.viewKey === viewKey;
      hadPrivateSession = true;
      emitState({
        posture: 'connected',
        viewKey,
        accountId: nextAccountId,
        revocationLatched: false,
        reasonCode: null,
        retained: false,
      });
      if (!wasConnectedSameView) {
        handlers.onConnected?.({
          ...detail,
          viewKey,
          revocationLatched: false,
        });
      }
      return;
    }

    // Explicit sign-out handling: clear revocationLatched ONLY when snapshot confirms explicit
    // `runtime.reason === 'signed-out'` with pendingRevocation === false and no revocation code.
    if (detail.retained === false && detail.reason === 'signed-out') {
      if (state.revocationLatched && !isExplicitSignedOutSnapshot(snapshot)) {
        applyRevocation(reasonCode);
        return;
      }
      const wasSignedOut = state.posture === 'signed-out' && !state.revocationLatched;
      hadPrivateSession = false;
      emitState({
        posture: 'signed-out',
        viewKey: null,
        accountId: null,
        revocationLatched: false,
        reasonCode: null,
        retained: false,
      });
      if (!wasSignedOut || !initializedFromSnapshot) {
        handlers.onAccountRevoked?.({
          ...detail,
          scope: null,
          viewKey: null,
          retained: false,
          reason: 'signed-out',
          revocationLatched: false,
        });
      }
      return;
    }

    // Never downgrade an active revocation latch to transient disconnect.
    if (state.revocationLatched) {
      applyRevocation(reasonCode);
      return;
    }

    const retained = detail.retained === true;
    const wasSameDisconnect = state.posture === 'transient-disconnect'
      && state.viewKey === viewKey
      && state.retained === retained;
    emitState({
      posture: 'transient-disconnect',
      viewKey,
      accountId: nextAccountId,
      revocationLatched: false,
      reasonCode,
      retained,
    });
    if (!wasSameDisconnect) {
      handlers.onTransientDisconnect?.({
        ...detail,
        scope: null,
        viewKey,
        retained,
        revocationLatched: false,
      });
    }
  };

  const applySnapshot = (snapshot: NimiSnapshotLike, initialHydration: boolean): void => {
    const connectedScope = snapshot.runtime.status === 'connected'
      ? snapshot.runtime.scope
      : snapshot.webView?.scope ?? null;
    const viewKey = resolveNimiViewKey({ snapshot, scope: connectedScope });
    const nextAccountId = readAccountId(snapshot);
    const reasonCode = snapshot.issue?.reasonCode ?? null;
    const hasRevocationSignal = hasSnapshotRevocationSignal(snapshot);
    const explicitSignOut = isExplicitSignedOutSnapshot(snapshot);
    const unexpectedSignOut = !initialHydration
      && hadPrivateSession
      && snapshot.identity.status === 'signed-out'
      && !explicitSignOut;

    if (nextAccountId && checkAccountSwitch(nextAccountId)) {
      handlers.onAccountRevoked?.({
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'session-changed',
        revocationLatched: state.revocationLatched,
      });
    }

    // 1. Revocation-first: pendingRevocation, all 6 canonical REVOCATION_REASON_CODES,
    //    or unexpected sign-out after a private session.
    if (hasRevocationSignal || unexpectedSignOut) {
      applyRevocation(reasonCode);
      return;
    }

    // 2. Explicit sign-out (`runtime.reason === 'signed-out'`, pendingRevocation === false,
    //    no revocation issue.reasonCode): ONLY sign-out path that clears revocationLatched.
    if (explicitSignOut) {
      const wasSignedOut = state.posture === 'signed-out' && !state.revocationLatched;
      hadPrivateSession = false;
      emitState({
        posture: 'signed-out',
        viewKey: null,
        accountId: null,
        revocationLatched: false,
        reasonCode: null,
        retained: false,
      });
      if (!initialHydration && !wasSignedOut) {
        handlers.onAccountRevoked?.({
          scope: null,
          viewKey: null,
          retained: false,
          reason: 'signed-out',
          revocationLatched: false,
        });
      }
      return;
    }

    // 3. Non-explicit `identity: signed-out` (same-tick unexpected sign-out where
    //    `runtime.reason !== 'signed-out'`): MUST preserve active `revocationLatched`.
    if (snapshot.identity.status === 'signed-out') {
      if (state.revocationLatched) {
        emitState({
          posture: 'revoked',
          viewKey: null,
          accountId: null,
          revocationLatched: true,
          reasonCode: reasonCode ?? state.reasonCode,
          retained: false,
        });
        return;
      }
      hadPrivateSession = false;
      emitState({
        posture: 'signed-out',
        viewKey: null,
        accountId: null,
        revocationLatched: false,
        reasonCode,
        retained: false,
      });
      return;
    }

    // 4. Clean connected session (with no revocation signal): clears revocationLatched.
    if (snapshot.identity.status === 'signed-in' && snapshot.runtime.status === 'connected') {
      const wasConnectedSameView = state.posture === 'connected'
        && !state.revocationLatched
        && state.viewKey === viewKey;
      hadPrivateSession = true;
      emitState({
        posture: 'connected',
        viewKey,
        accountId: nextAccountId,
        revocationLatched: false,
        reasonCode: null,
        retained: false,
      });
      if (!initialHydration && !wasConnectedSameView) {
        handlers.onConnected?.({
          scope: snapshot.runtime.scope,
          viewKey,
          retained: false,
          reason: 'connected',
          revocationLatched: false,
        });
      }
      return;
    }

    // 5. While revocationLatched is active, intermediate non-connected states keep the latch.
    if (state.revocationLatched) {
      emitState({
        posture: 'revoked',
        viewKey: null,
        accountId: null,
        revocationLatched: true,
        reasonCode: reasonCode ?? state.reasonCode,
        retained: false,
      });
      return;
    }

    // 6. Disconnected / recovering / connecting / unavailable without revocation:
    //    Desktop has `webView === null` consistently across scope-change & state-change.
    const retained = Boolean(snapshot.webView && state.viewKey !== null && snapshot.webView.viewKey === state.viewKey);
    const wasConnected = state.posture === 'connected';
    const wasSameDisconnect = state.posture === 'transient-disconnect'
      && state.viewKey === viewKey
      && state.retained === retained;

    if (wasConnected || state.posture === 'transient-disconnect') {
      emitState({
        posture: 'transient-disconnect',
        viewKey,
        accountId: nextAccountId ?? state.accountId,
        revocationLatched: false,
        reasonCode,
        retained,
      });
      if (!initialHydration && wasConnected && !wasSameDisconnect) {
        handlers.onTransientDisconnect?.({
          scope: null,
          viewKey,
          retained,
          reason: snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect'
            ? 'manual-disconnect'
            : retained
              ? 'transient-disconnect'
              : 'session-changed',
          revocationLatched: false,
        });
      }
    }
  };

  const handleStateChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly snapshot?: NimiSnapshotLike } | undefined>).detail;
    if (!detail?.snapshot) {
      return;
    }
    applySnapshot(detail.snapshot, false);
  };

  const initialSnapshot = readShellSnapshot(shellElement);
  if (initialSnapshot) {
    initializedFromSnapshot = true;
    applySnapshot(initialSnapshot, true);
  }

  shellElement.addEventListener('nimi:revoked', handleRevoked);
  shellElement.addEventListener('nimi:scope-change', handleScopeChange);
  shellElement.addEventListener('nimi:state-change', handleStateChange);

  const cleanup = (() => {
    shellElement.removeEventListener('nimi:revoked', handleRevoked);
    shellElement.removeEventListener('nimi:scope-change', handleScopeChange);
    shellElement.removeEventListener('nimi:state-change', handleStateChange);
  }) as (() => void) & { getState: () => SiyuanShellLifecycleState };
  cleanup.getState = () => state;
  return cleanup;
}

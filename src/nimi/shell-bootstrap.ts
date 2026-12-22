import type {
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';
import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';

export interface NimiScopeLike {
  readonly signal?: AbortSignal;
  readonly viewKey?: string | null;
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

/** A new account retires private answers. A connection loss only stops live operations. */
export function attachSiyuanScopeLifecycle(
  shellElement: EventTarget | null,
  handlers: SiyuanScopeLifecycleHandlers,
): SiyuanScopeLifecycleCleanup {
  let state: SiyuanShellLifecycleState = {
    posture: 'signed-out', viewKey: null, accountId: null,
    revocationLatched: false, reasonCode: null, retained: false,
  };
  const shell = shellElement as (EventTarget & { readonly snapshot?: NimiAppSessionSnapshot }) | null;
  let previous: NimiAppSessionSnapshot | undefined;

  const sync = () => {
    const snapshot = shell?.snapshot;
    if (!snapshot) return;
    const { identity, revoked, runtime, issue, view } = snapshot;
    const scope = revoked ? null : view?.scope ?? null;
    const viewKey = revoked ? null : view?.viewKey ?? null;
    const accountId = identity.status === 'signed-in' && !revoked ? identity.user?.accountId ?? null : null;
    const posture = revoked ? 'revoked' : identity.status === 'signed-out' ? 'signed-out'
      : scope ? 'connected' : 'transient-disconnect';
    const replaced = identity.status === 'signed-in' && previous?.identity.status === 'signed-in'
      && (identity.viewKey !== previous.identity.viewKey ||
        (state.accountId !== null && accountId !== null && state.accountId !== accountId));
    const retained = posture === 'transient-disconnect' && viewKey !== null && state.viewKey === viewKey;
    const before = state;
    const initial = !previous;
    if (previous && !replaced && posture === before.posture && viewKey === before.viewKey
        && accountId === before.accountId && previous.view?.scope === view?.scope) return;
    previous = snapshot;
    state = {
      posture, viewKey, accountId, retained, revocationLatched: revoked,
      reasonCode: revoked ? issue?.reasonCode ?? null : null,
    };
    handlers.onStateChange?.(state);
    if (revoked || posture === 'signed-out') {
      if (revoked || !initial) {
        handlers.onAccountRevoked?.({ scope: null, viewKey: null, retained: false,
          reason: posture, revocationLatched: revoked, reasonCode: state.reasonCode });
      }
      return;
    }
    if (replaced) {
      handlers.onAccountChanged?.({ previousAccountId: before.accountId, nextAccountId: accountId });
    }
    if (initial) return;
    if (scope) {
      handlers.onConnected?.({ scope, viewKey, retained: false, reason: 'connected' });
    } else if (before.posture === 'connected') {
      const reason = runtime.status === 'disconnected' && runtime.reason === 'manual-disconnect'
        ? 'manual-disconnect' : retained ? 'transient-disconnect' : 'session-changed';
      handlers.onTransientDisconnect?.({ scope: null, viewKey, retained, reason });
    }
  };

  shell?.addEventListener('nimi:ready', sync);
  shell?.addEventListener('nimi:state-change', sync);
  sync();
  return Object.assign(() => {
    shell?.removeEventListener('nimi:ready', sync);
    shell?.removeEventListener('nimi:state-change', sync);
  }, { getState: () => state });
}

import { createSeedWorkspace } from './seed';
import type { SyWorkspace } from './types';

export const SIYUAN_STORAGE_KEY = 'siyuan_nimi_workspace_v1';

export function loadWorkspace(): SyWorkspace {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedWorkspace();
  }
  try {
    const raw = window.localStorage.getItem(SIYUAN_STORAGE_KEY);
    if (!raw) return createSeedWorkspace();
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as SyWorkspace).notebooks) &&
      Array.isArray((parsed as SyWorkspace).documents) &&
      (parsed as SyWorkspace).notebooks.length > 0
    ) {
      return parsed as SyWorkspace;
    }
  } catch {
    // Fall back to fresh bilingual seed workspace
  }
  return createSeedWorkspace();
}

export function saveWorkspace(workspace: SyWorkspace): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SIYUAN_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Best-effort local persistence
  }
}

export function resetWorkspace(): SyWorkspace {
  const seed = createSeedWorkspace();
  saveWorkspace(seed);
  return seed;
}

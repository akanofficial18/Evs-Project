import { PersistedAppState } from '../types/bhumi';

const LOCAL_STORAGE_KEY = 'agrivision_bhumi_state_v1';

export function loadLocalAppState(): PersistedAppState | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedAppState;
    if (!parsed || typeof parsed !== 'object' || !parsed.farm || !parsed.simState) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalAppState(state: PersistedAppState): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function fetchServerAppState(): Promise<PersistedAppState | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch('/api/farm-state', { signal: controller.signal });
    window.clearTimeout(timeout);
    if (!res.ok) return null;
    const payload = await res.json();
    if (payload?.found && payload.data && payload.data.farm && payload.data.simState) {
      return payload.data as PersistedAppState;
    }
    return null;
  } catch {
    window.clearTimeout(timeout);
    return null;
  }
}

export async function saveServerAppState(state: PersistedAppState): Promise<boolean> {
  try {
    const res = await fetch('/api/farm-state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    return res.ok;
  } catch {
    return false;
  }
}

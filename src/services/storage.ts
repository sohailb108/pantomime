import { ref } from 'vue';

/** Versioned JSON in localStorage. Anything unreadable or from another version counts as empty. */
export const STORAGE_VERSION = 1;

/** Turns true the first time a save fails (storage full or blocked), so the app can tell the user. */
export const saveFailed = ref(false);

export function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: number; data?: T };
    return parsed.version === STORAGE_VERSION && parsed.data !== undefined ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Saves a value. Returns false when storage is full or blocked; the app keeps working without it. */
export function saveJson(key: string, data: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ version: STORAGE_VERSION, data }));
    return true;
  } catch {
    saveFailed.value = true;
    return false;
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore, see saveJson.
  }
}

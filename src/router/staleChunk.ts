/**
 * Recovery from code that is gone after an update. The new service worker takes over at once and
 * the server no longer has the old files, so a page this tab has not opened yet fails to load.
 * Reloading at that page gets the new version; the game is saved, so nothing is lost.
 */

/** sessionStorage key: the path a reload was already tried for, so a real failure cannot loop. */
const KEY = 'pantomime:stale-chunk-reload';

/** Messages browsers and Vite use when a lazily loaded file cannot be fetched. */
const STALE_CHUNK =
  /dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

export function isStaleChunkError(error: unknown): boolean {
  return error instanceof Error && STALE_CHUNK.test(error.message);
}

/**
 * Reloads the app at `path` when `error` is a missing file, once per path. Returns whether it
 * reloads, so the caller can leave other errors alone.
 */
export function reloadOnStaleChunk(error: unknown, path: string): boolean {
  if (!isStaleChunkError(error)) return false;
  try {
    if (sessionStorage.getItem(KEY) === path) return false;
    sessionStorage.setItem(KEY, path);
  } catch {
    // Without sessionStorage a reload could repeat forever, so do not try.
    return false;
  }
  window.location.hash = path;
  window.location.reload();
  return true;
}

/** Forgets the tried path once a page loaded, so a later update can be recovered from again. */
export function clearStaleChunkReload(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

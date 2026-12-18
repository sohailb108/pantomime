import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStaleChunkReload, isStaleChunkError, reloadOnStaleChunk } from '@/router/staleChunk';

let session: Map<string, string>;
let location: { hash: string; reload: ReturnType<typeof vi.fn> };

beforeEach(() => {
  session = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v),
    removeItem: (k: string) => void session.delete(k),
  });
  location = { hash: '#/', reload: vi.fn() };
  vi.stubGlobal('window', { location });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const chrome = new TypeError('Failed to fetch dynamically imported module: https://x/assets/TurnPage-abc.js');

describe('stale chunk recovery', () => {
  it.each([
    chrome,
    new TypeError('error loading dynamically imported module'),
    new TypeError('Importing a module script failed.'),
    new Error('Unable to preload CSS for /assets/TurnPage-abc.css'),
  ])('recognizes a missing file: %s', (error) => {
    expect(isStaleChunkError(error)).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isStaleChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(reloadOnStaleChunk(new Error('boom'), '/turn')).toBe(false);
    expect(location.reload).not.toHaveBeenCalled();
  });

  it('reloads at the page that failed', () => {
    expect(reloadOnStaleChunk(chrome, '/turn')).toBe(true);
    expect(location.hash).toBe('/turn');
    expect(location.reload).toHaveBeenCalledOnce();
  });

  it('tries only once per page, so a real failure does not loop', () => {
    reloadOnStaleChunk(chrome, '/turn');
    expect(reloadOnStaleChunk(chrome, '/turn')).toBe(false);
    expect(location.reload).toHaveBeenCalledOnce();
  });

  it('can recover again after a page loaded', () => {
    reloadOnStaleChunk(chrome, '/turn');
    clearStaleChunkReload();
    expect(reloadOnStaleChunk(chrome, '/turn')).toBe(true);
    expect(location.reload).toHaveBeenCalledTimes(2);
  });
});

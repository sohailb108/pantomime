import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadJson, saveFailed, saveJson } from '@/services/storage';
import { stubLocalStorage } from '../helpers/storage';

describe('storage', () => {
  beforeEach(() => {
    saveFailed.value = false;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves and loads a value', () => {
    stubLocalStorage();
    expect(saveJson('k', { a: 1 })).toBe(true);
    expect(loadJson('k')).toEqual({ a: 1 });
    expect(saveFailed.value).toBe(false);
  });

  it('reports a failed save instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    expect(saveJson('k', { a: 1 })).toBe(false);
    expect(saveFailed.value).toBe(true);
  });
});

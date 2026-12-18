import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadJson,
  requestPersistentStorage,
  resetPersistRequest,
  saveFailed,
  saveJson,
} from '@/services/storage';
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

  describe('persistent storage', () => {
    beforeEach(() => {
      resetPersistRequest();
    });

    function stubStorageManager(persisted: boolean) {
      const persist = vi.fn(() => Promise.resolve(true));
      vi.stubGlobal('navigator', { storage: { persisted: () => Promise.resolve(persisted), persist } });
      return persist;
    }

    it('asks once per session', async () => {
      const persist = stubStorageManager(false);
      requestPersistentStorage();
      requestPersistentStorage();
      await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce());
    });

    it('does not ask again when storage is already persistent', async () => {
      const persist = stubStorageManager(true);
      requestPersistentStorage();
      await Promise.resolve();
      await Promise.resolve();
      expect(persist).not.toHaveBeenCalled();
    });

    it('does nothing where the browser cannot persist', () => {
      vi.stubGlobal('navigator', {});
      expect(() => requestPersistentStorage()).not.toThrow();
    });
  });
});

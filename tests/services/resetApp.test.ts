import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetApp } from '@/services/update';

const APP = 'https://user.github.io/pantomime/';
const OTHER = 'https://user.github.io/other/';

/** Records every wipe step in order, so tests can check what ran and when. */
let log: string[];

interface Fakes {
  registrations?: () => Promise<{ scope: string; unregister: () => Promise<boolean> }[]>;
  cacheKeys?: () => Promise<string[]>;
  storageKeys?: string[];
  removeItem?: (key: string) => void;
}

function registration(scope: string) {
  return {
    scope,
    unregister: () => {
      log.push(`unregister:${scope}`);
      return Promise.resolve(true);
    },
  };
}

function install(f: Fakes = {}) {
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistrations:
        f.registrations ?? (() => Promise.resolve([registration(APP), registration(OTHER)])),
    },
  });
  vi.stubGlobal('caches', {
    keys:
      f.cacheKeys ??
      (() =>
        Promise.resolve([`pantomime-precache-v2-${APP}`, `other-precache-v2-${OTHER}`])),
    delete: (k: string) => {
      log.push(`cache:${k}`);
      return Promise.resolve(true);
    },
  });
  const keys = f.storageKeys ?? ['pantomime:game', 'other-app:data', 'pantomime:settings'];
  vi.stubGlobal('localStorage', {
    length: keys.length,
    key: (i: number) => keys[i] ?? null,
    removeItem:
      f.removeItem ??
      ((key: string) => {
        log.push(`local:${key}`);
      }),
  });
  vi.stubGlobal('window', {
    location: {
      href: `${APP}#/about`,
      reload: () => {
        log.push('reload');
      },
    },
  });
}

describe('resetApp', () => {
  beforeEach(() => {
    log = [];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("wipes only the app's worker, caches and storage, then reloads last", async () => {
    install();
    await resetApp();
    expect(log).toEqual([
      `unregister:${APP}`,
      `cache:pantomime-precache-v2-${APP}`,
      'local:pantomime:game',
      'local:pantomime:settings',
      'reload',
    ]);
  });

  it('leaves other apps on the same origin alone', async () => {
    install();
    await resetApp();
    expect(log.some((l) => l.includes(OTHER) || l.includes('other-app'))).toBe(false);
  });

  it('does not mistake a folder that only starts with the same name for the app', async () => {
    const lookalike = 'https://user.github.io/pantomime-old/';
    install({
      registrations: () => Promise.resolve([registration(lookalike)]),
      cacheKeys: () => Promise.resolve([`x-precache-v2-${lookalike}`]),
    });
    await resetApp();
    expect(log).toEqual(['local:pantomime:game', 'local:pantomime:settings', 'reload']);
  });

  it.each([
    ['service workers', { registrations: () => Promise.reject(new Error('no sw')) }],
    ['caches', { cacheKeys: () => Promise.reject(new Error('no caches')) }],
    [
      'local storage',
      {
        removeItem: () => {
          throw new Error('denied');
        },
      },
    ],
  ] as [string, Fakes][])('keeps going and still reloads when %s fail', async (_name, fakes) => {
    install(fakes);
    await expect(resetApp()).resolves.toBeUndefined();
    expect(log.at(-1)).toBe('reload');
  });
});

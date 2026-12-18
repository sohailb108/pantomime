import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { DEFAULT_GAME_SETTINGS } from '@/config/defaults';
import { normalContent } from '@/game/content';
import { loadJson, saveJson } from '@/services/storage';
import { useGameStore } from '@/stores/game';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function freshStore() {
  setActivePinia(createPinia());
  return useGameStore();
}

const options = {
  teamColors: ['red', 'blue'],
  categoryIds: ['animals', 'movies'],
  mode: 'multi' as const,
  settings: JSON.parse(JSON.stringify(DEFAULT_GAME_SETTINGS)) as typeof DEFAULT_GAME_SETTINGS,
  content: normalContent('en'),
};

describe('game store persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it('restores the game after a reload', async () => {
    const a = freshStore();
    a.start(options);
    await nextTick();
    const b = freshStore();
    expect(b.state?.teams.map((t) => t.color)).toEqual(['red', 'blue']);
    expect(b.lang).toBe('en');
    expect(b.pickedTile).toBeNull();
  });

  it('saves after a turn finishes', async () => {
    const a = freshStore();
    a.start(options);
    a.pick(0);
    a.finish([{ teamId: 0, points: 2 }]);
    await nextTick();
    expect(freshStore().state?.teams[0]?.score).toBe(2);
  });

  it('fills in tile points for a game saved before they were configurable', async () => {
    const a = freshStore();
    a.start(options);
    await nextTick();
    const saved = JSON.parse(localStorage.getItem('pantomime:game')!);
    delete saved.data.state.settings.points;
    localStorage.setItem('pantomime:game', JSON.stringify(saved));
    expect(freshStore().state?.settings.points).toEqual({ 1: 2, 2: 4, 3: 6 });
  });

  it('fills in the gold timer for a game saved before it was configurable', async () => {
    const a = freshStore();
    a.start(options);
    await nextTick();
    const saved = JSON.parse(localStorage.getItem('pantomime:game')!);
    delete saved.data.state.settings.gold.timerSeconds;
    localStorage.setItem('pantomime:game', JSON.stringify(saved));
    expect(freshStore().state?.settings.gold.timerSeconds).toBe(90);
  });

  it('allows changing back to the original word in a game saved before the setting existed', async () => {
    const a = freshStore();
    a.start(options);
    await nextTick();
    const saved = JSON.parse(localStorage.getItem('pantomime:game')!);
    delete saved.data.state.settings.single.allowRevert;
    localStorage.setItem('pantomime:game', JSON.stringify(saved));
    expect(freshStore().state?.settings.single.allowRevert).toBe(true);
  });

  it('gives colors to teams of a game saved with names', async () => {
    const a = freshStore();
    a.start(options);
    await nextTick();
    const saved = JSON.parse(localStorage.getItem('pantomime:game')!);
    saved.data.state.teams.forEach((t: Record<string, unknown>, i: number) => {
      delete t.color;
      t.name = `Team ${i}`;
    });
    localStorage.setItem('pantomime:game', JSON.stringify(saved));
    expect(freshStore().state?.teams.map((t) => t.color)).toEqual(['red', 'blue']);
  });

  it('ignores corrupt or foreign data', () => {
    localStorage.setItem('pantomime:game', '{not json');
    expect(freshStore().state).toBeNull();
    localStorage.setItem('pantomime:game', JSON.stringify({ version: 99, data: {} }));
    expect(freshStore().state).toBeNull();
  });

  it('keeps shown words across games and resets an exhausted pool', async () => {
    const a = freshStore();
    a.start(options);
    const deck = a.tileDeck('animals', 1);
    expect(deck.length).toBeGreaterThan(1);
    a.markTileSeen('animals', 1, deck[0]!);
    await nextTick();

    const b = freshStore();
    b.start(options);
    expect(b.tileDeck('animals', 1)[deck.length - 1]).toBe(deck[0]);

    deck.forEach((w) => b.markTileSeen('animals', 1, w));
    expect(new Set(b.tileDeck('animals', 1)).size).toBe(deck.length);
    expect(b.tileDeck('animals', 1)).toHaveLength(deck.length);
  });

  it('records a word once and forgets words that left the pool', async () => {
    const a = freshStore();
    a.start(options);
    const deck = a.tileDeck('animals', 1);
    a.markTileSeen('animals', 1, deck[0]!);
    a.markTileSeen('animals', 1, deck[0]!);
    a.markTileSeen('animals', 1, 'removed word');
    await nextTick();
    const history = () =>
      loadJson<Record<string, Record<string, string[]>>>('pantomime:history')![options.content.lang]!;
    expect(history()['animals:1']).toEqual([deck[0], 'removed word']);

    a.tileDeck('animals', 1);
    await nextTick();
    expect(history()['animals:1']).toEqual([deck[0]]);
  });

  it('reads a game saved before learning packs as normal content', () => {
    const a = freshStore();
    a.start(options);
    saveJson('pantomime:game', { state: a.state, lang: 'de' });
    const b = freshStore();
    expect(b.content).toEqual(normalContent('de'));
    expect(b.lang).toBe('de');
  });

  it('keeps the shown words of Learning games only, and reads old saves without them', () => {
    const turn = [{ word: 'cat', outcome: 'guessed' as const, hinted: false }];
    const a = freshStore();
    a.start(options);
    a.pick(0);
    a.finish([], turn);
    expect(a.state!.played).toEqual([]);

    a.start({ ...options, content: { lang: 'en', kind: 'learning', levels: ['a1'] } });
    a.pick(0);
    a.finish([], turn);
    expect(a.state!.played).toMatchObject([{ word: 'cat', teamId: a.state!.starter }]);

    const old = JSON.parse(JSON.stringify(a.state)) as Record<string, unknown>;
    delete old.played;
    saveJson('pantomime:game', { state: old, content: a.content });
    expect(freshStore().state!.played).toEqual([]);
  });

  it('keeps history apart per level set', async () => {
    const a = freshStore();
    a.start({ ...options, content: { lang: 'en', kind: 'learning', levels: ['a1'] } });
    a.markTileSeen('animals', 1, 'cat');
    a.start({ ...options, content: { lang: 'en', kind: 'learning', levels: ['a1', 'a2'] } });
    a.markTileSeen('animals', 1, 'dog');
    await nextTick();
    const history = loadJson<Record<string, Record<string, string[]>>>('pantomime:history')!;
    expect(history['en:learning:a1']!['animals:1']).toEqual(['cat']);
    expect(history['en:learning:a1+a2']!['animals:1']).toEqual(['dog']);
    expect(history['en']).toBeUndefined();
  });
});

describe('broken saves', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it.each([
    ['not an object', 'oops'],
    ['no state', {}],
    ['state without teams', { state: { tiles: [], settings: {} } }],
    [
      'settings without the single-word part',
      {
        state: {
          teams: [{}, {}],
          tiles: [],
          currentTeam: 0,
          status: 'playing',
          goldQueue: [],
          settings: { multi: {}, gold: {} },
        },
      },
    ],
  ])('discards a saved game with %s instead of failing', (_name, data) => {
    saveJson('pantomime:game', data);
    const store = freshStore();
    expect(store.state).toBeNull();
    expect(loadJson('pantomime:game')).toBeNull();
  });

  it('keeps a game saved before tile points existed', () => {
    const a = freshStore();
    a.start(options);
    const state = JSON.parse(JSON.stringify(a.state)) as { settings: { points?: unknown } };
    delete state.settings.points;
    saveJson('pantomime:game', { state, lang: 'en' });
    const b = freshStore();
    expect(b.state?.settings.points).toEqual(DEFAULT_GAME_SETTINGS.points);
  });

  it('drops history entries that are not word lists', async () => {
    saveJson('pantomime:history', { en: { 'animals:1': ['cat', 3], 'animals:2': 'x' }, fa: 5 });
    const store = freshStore();
    store.start(options);
    // The broken entries are gone, the words kept are still known as seen.
    store.markTileSeen('animals', 1, 'dog');
    await nextTick();
    expect(loadJson<Record<string, Record<string, string[]>>>('pantomime:history')).toEqual({
      en: { 'animals:1': ['cat', 'dog'] },
    });
  });
});

describe('interrupted turns', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  /** A game whose first tile's word was shown, with a swap penalty, then reloaded. */
  async function interrupted() {
    const a = freshStore();
    a.start(options);
    a.revealStart();
    a.pick(0);
    a.beginTurn();
    const team = a.state!.currentTeam;
    a.setTurnCosts([{ teamId: team, points: -1 }]);
    await nextTick();
    return { store: freshStore(), team };
  }

  it('keeps a started turn and what it cost across a reload', async () => {
    const { store, team } = await interrupted();
    expect(store.pending).toEqual({ kind: 'tile', tile: 0, deltas: [{ teamId: team, points: -1 }] });
    expect(store.pickedTile).toBeNull();
  });

  it('counts the turn as a fail: the tile is played with only its costs, and the next team plays', async () => {
    const { store, team } = await interrupted();
    store.failPending();
    expect(store.pending).toBeNull();
    expect(store.state!.tiles[0]!.playedBy).toBe(team);
    expect(store.state!.teams[team]!.score).toBe(-1);
    expect(store.state!.currentTeam).not.toBe(team);
  });

  it('lets the team play again: nothing is scored and the tile stays unplayed', async () => {
    const { store, team } = await interrupted();
    store.replayPending();
    expect(store.pending).toBeNull();
    expect(store.state!.tiles[0]!.playedBy).toBeUndefined();
    expect(store.state!.teams[team]!.score).toBe(0);
    expect(store.state!.currentTeam).toBe(team);
  });

  it('scores a turn reloaded on its result screen as it was shown', async () => {
    const a = freshStore();
    a.start(options);
    a.pick(0);
    a.beginTurn();
    const team = a.state!.currentTeam;
    a.setTurnResult({ deltas: [{ teamId: team, points: 3 }], words: [{ word: 'cat', outcome: 'guessed', hinted: false }] });
    await nextTick();
    const store = freshStore();
    expect(store.pending).toBeNull();
    expect(store.state!.tiles[0]!.playedBy).toBe(team);
    expect(store.state!.teams[team]!.score).toBe(3);
    await nextTick();
    expect(loadJson<{ pending?: unknown }>('pantomime:game')).not.toHaveProperty('pending');
  });

  it('asks as for any interrupted turn when the saved result is broken', async () => {
    const a = freshStore();
    a.start(options);
    a.pick(0);
    a.beginTurn();
    await nextTick();
    const saved = loadJson<{ pending: Record<string, unknown> }>('pantomime:game')!;
    saveJson('pantomime:game', { ...saved, pending: { ...saved.pending, result: { deltas: 'x', words: [] } } });
    const store = freshStore();
    expect(store.pending).toEqual({ kind: 'tile', tile: 0, deltas: [] });
    expect(store.state!.tiles[0]!.playedBy).toBeUndefined();
  });

  it('clears the pending turn when it finishes normally', () => {
    const store = freshStore();
    store.start(options);
    store.pick(0);
    store.beginTurn();
    store.finish([]);
    expect(store.pending).toBeNull();
  });

  it('does not reset the costs when the turn begins again', () => {
    const store = freshStore();
    store.start(options);
    store.pick(0);
    store.beginTurn();
    store.setTurnCosts([{ teamId: store.state!.currentTeam, points: -2 }]);
    store.beginTurn();
    expect(store.pending).toMatchObject({ deltas: [{ points: -2 }] });
  });

  it.each([
    ['a tile that was already played', { kind: 'tile', tile: 0, deltas: [] }, true],
    ['a tile that does not exist', { kind: 'tile', tile: 99, deltas: [] }, false],
    ['costs that are not numbers', { kind: 'tile', tile: 0, deltas: [{ teamId: 0, points: 'x' }] }, false],
    ['a gold attempt outside the gold round', { kind: 'gold' }, false],
  ])('drops a saved pending turn for %s', async (_name, pending, playFirst) => {
    const a = freshStore();
    a.start(options);
    if (playFirst) {
      a.pick(0);
      a.finish([]);
    }
    await nextTick();
    const saved = loadJson<Record<string, unknown>>('pantomime:game')!;
    saveJson('pantomime:game', { ...saved, pending });
    expect(freshStore().pending).toBeNull();
  });

  it('counts an interrupted gold attempt as failed', async () => {
    const a = freshStore();
    a.start(options);
    for (let i = 0; i < a.state!.tiles.length; i++) {
      a.pick(i);
      a.finish([{ teamId: a.state!.currentTeam, points: i % 2 }]);
    }
    expect(a.state!.status).toBe('gold');
    const team = a.state!.goldQueue[0]!;
    const before = a.state!.teams[team]!.score;
    a.beginGold();
    await nextTick();
    const store = freshStore();
    expect(store.pending).toEqual({ kind: 'gold' });
    store.failPending();
    expect(store.pending).toBeNull();
    expect(store.state!.teams[team]!.score).toBe(before - store.state!.settings.gold.penalty);
  });
});

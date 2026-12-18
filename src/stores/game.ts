import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { DEFAULT_GAME_SETTINGS } from '@/config/defaults';
import { TEAM_COLORS } from '@/config/teamColors';
import { createGame, declineGoldAttempt, finishTurn, resolveGoldAttempt } from '@/game/game';
import { historyNamespace, readContent } from '@/game/content';
import type {
  Content,
  Difficulty,
  GameState,
  Mode,
  ScoreDelta,
  Settings,
  TurnWord,
  WordOutcome,
} from '@/game/types';
import { MIN_TEAMS } from '@/game/board';
import { buildDeck, isPoolExhausted } from '@/game/words';
import { loadJson, removeKey, saveJson } from '@/services/storage';
import { getGoldPool, getPool } from '@/services/words';

const GOLD_KEY = 'gold';
const GAME_STORAGE_KEY = 'pantomime:game';
const HISTORY_STORAGE_KEY = 'pantomime:history';

/** How a turn ended, as its result screen shows it: the points and the words. */
export interface TurnResult {
  deltas: ScoreDelta[];
  words: TurnWord[];
}

/**
 * A turn or gold attempt whose word was shown but that was not continued from yet. Saved, so a
 * reload does not lose it. Without `result`, the group chooses whether it counts as a fail or is
 * played again; `deltas` holds what the turn already cost (reroll and hint penalties), which a
 * fail still charges. With `result`, the turn reached its result screen and is scored as it was.
 */
export type PendingTurn =
  | { kind: 'tile'; tile: number; deltas: ScoreDelta[]; result?: TurnResult }
  | { kind: 'gold' };

const OUTCOMES: readonly WordOutcome[] = ['guessed', 'skipped', 'failed', 'stolen', 'unanswered', 'rerolled'];

interface SavedGame {
  state: GameState;
  /** Games saved before learning packs have only `lang`. */
  lang?: string;
  content?: Content;
  pending?: PendingTurn;
}

/** Words shown so far: language, then pool id, then words. Kept across games. */
type History = Record<string, Record<string, string[]>>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether a saved state has the parts the pages rely on; the migrations fill in the rest. */
function looksLikeGame(s: unknown): s is GameState {
  if (!isObject(s) || !isObject(s.settings)) return false;
  // `points` is not required: games saved before it existed get it from the migration.
  const { multi, single, gold } = s.settings;
  return (
    Array.isArray(s.teams) &&
    s.teams.length >= MIN_TEAMS &&
    s.teams.every(isObject) &&
    Array.isArray(s.tiles) &&
    s.tiles.every(isObject) &&
    typeof s.currentTeam === 'number' &&
    ['playing', 'gold', 'finished'].includes(s.status as string) &&
    Array.isArray(s.goldQueue) &&
    isObject(multi) &&
    isObject(single) &&
    isObject(single.timerSeconds) &&
    isObject(gold)
  );
}

/** Fills settings and fields that games saved by older versions do not have. */
function migrate(state: GameState): void {
  // Games saved before tile points were configurable have no points setting.
  state.settings.points ??= { ...DEFAULT_GAME_SETTINGS.points };
  state.settings.single.stealHalf ??= false;
  // Games saved before acting hints existed use the default penalty.
  state.settings.single.hint ??= true;
  state.settings.single.hintPenalty ??= DEFAULT_GAME_SETTINGS.single.hintPenalty;
  state.settings.single.hintHalf ??= false;
  state.settings.single.allowRevert ??= DEFAULT_GAME_SETTINGS.single.allowRevert;
  // Games saved before the reveal existed are already under way.
  state.startRevealed ??= true;
  // The starter of older games is unknown, so their turn order shows from team 0.
  state.starter ??= 0;
  // Games saved before gold results were kept have none.
  state.goldResults ??= [];
  // Games saved before the review screen kept no words.
  state.played ??= [];
  state.settings.gold.timerSeconds ??= DEFAULT_GAME_SETTINGS.gold.timerSeconds;
  // Games saved when teams still had names get palette colors by team order.
  state.teams.forEach((team, i) => {
    team.color ??= TEAM_COLORS[i % TEAM_COLORS.length]!.id;
  });
}

/** The saved game, or null when there is none or it is broken (then it is discarded). */
function loadSavedGame(): SavedGame | null {
  const saved = loadJson<SavedGame>(GAME_STORAGE_KEY);
  if (saved === null) return null;
  try {
    if (!isObject(saved) || !looksLikeGame(saved.state)) throw new Error('Broken saved game');
    migrate(saved.state);
    return saved;
  } catch {
    removeKey(GAME_STORAGE_KEY);
    return null;
  }
}

/** Saved score changes, or null when any of them does not fit the game. */
function cleanDeltas(raw: unknown, state: GameState): ScoreDelta[] | null {
  if (!Array.isArray(raw)) return null;
  const valid = raw.every(
    (d) =>
      isObject(d) &&
      typeof d.teamId === 'number' &&
      state.teams.some((team) => team.id === d.teamId) &&
      typeof d.points === 'number' &&
      Number.isFinite(d.points),
  );
  return valid ? raw.map((d: ScoreDelta) => ({ teamId: d.teamId, points: d.points })) : null;
}

/** A saved turn result, or null when it is broken. Words that are not valid are left out. */
function cleanResult(raw: unknown, state: GameState): TurnResult | null {
  if (!isObject(raw) || !Array.isArray(raw.words)) return null;
  const deltas = cleanDeltas(raw.deltas, state);
  if (deltas === null) return null;
  const words = raw.words
    .filter(
      (w): w is TurnWord =>
        isObject(w) &&
        typeof w.word === 'string' &&
        OUTCOMES.includes(w.outcome as WordOutcome) &&
        typeof w.hinted === 'boolean',
    )
    .map((w) => ({ word: w.word, outcome: w.outcome, hinted: w.hinted }));
  return { deltas, words };
}

/** The saved pending turn, if it still fits the game; anything else is dropped. */
function cleanPending(raw: unknown, state: GameState): PendingTurn | null {
  if (!isObject(raw)) return null;
  if (raw.kind === 'gold') return state.status === 'gold' ? { kind: 'gold' } : null;
  const { tile } = raw;
  if (
    raw.kind !== 'tile' ||
    state.status !== 'playing' ||
    typeof tile !== 'number' ||
    !Number.isInteger(tile) ||
    state.tiles[tile] === undefined ||
    state.tiles[tile].playedBy !== undefined
  ) {
    return null;
  }
  const deltas = cleanDeltas(raw.deltas, state);
  if (deltas === null) return null;
  const pending: PendingTurn = { kind: 'tile', tile, deltas };
  if (raw.result !== undefined) {
    const result = cleanResult(raw.result, state);
    // A broken result is not guessed at: the group decides as for any interrupted turn.
    if (result) pending.result = result;
  }
  return pending;
}

/** The saved word history without anything that is not a list of words. */
function cleanHistory(saved: unknown): History {
  const history: History = {};
  if (!isObject(saved)) return history;
  for (const [ns, pools] of Object.entries(saved)) {
    if (!isObject(pools)) continue;
    const kept: Record<string, string[]> = {};
    for (const [pool, words] of Object.entries(pools)) {
      if (Array.isArray(words)) kept[pool] = words.filter((w): w is string => typeof w === 'string');
    }
    history[ns] = kept;
  }
  return history;
}

/** The active game (auto-saved) and the word history. */
export const useGameStore = defineStore('game', () => {
  const saved = loadSavedGame();
  const state = ref<GameState | null>(saved?.state ?? null);
  /** What the game's words come from, fixed when the game starts. An old save is normal content. */
  const content = ref<Content>(readContent(saved?.content, saved?.lang ?? 'fa'));
  /** Language the game's words come from. */
  const lang = computed(() => content.value.lang);
  /** Tile the current team picked on the board. Not saved: see `pending` for a started turn. */
  const pickedTile = ref<number | null>(null);
  /** A turn or gold attempt whose word was shown and that was not decided yet. */
  const pending = ref<PendingTurn | null>(
    saved ? cleanPending(saved.pending, saved.state) : null,
  );
  const history = ref<History>(cleanHistory(loadJson<unknown>(HISTORY_STORAGE_KEY)));

  watch(
    [state, content, pending],
    () => {
      if (!state.value) removeKey(GAME_STORAGE_KEY);
      else {
        const game: SavedGame = { state: state.value, content: content.value };
        if (pending.value) game.pending = pending.value;
        saveJson(GAME_STORAGE_KEY, game);
      }
    },
    { deep: true },
  );
  watch(history, () => saveJson(HISTORY_STORAGE_KEY, history.value), { deep: true });

  // A turn reloaded on its result screen was decided: it is scored as it was, as when the result
  // screen is left any other way.
  if (pending.value?.kind === 'tile' && pending.value.result) {
    const { tile, result } = pending.value;
    pending.value = null;
    scoreTile(tile, result.deltas, result.words);
  }

  function start(options: {
    teamColors: string[];
    categoryIds: string[];
    mode: Mode;
    settings: Settings;
    content: Content;
  }) {
    const { content: chosen, ...rest } = options;
    state.value = createGame({ ...rest, rng: Math.random });
    content.value = chosen;
    pickedTile.value = null;
    pending.value = null;
  }

  function pick(index: number | null) {
    pickedTile.value = index;
  }

  function poolKey(categoryId: string, difficulty: Difficulty) {
    return `${categoryId}:${difficulty}`;
  }

  function deckFor(poolId: string, pool: string[]): string[] {
    const langHistory = (history.value[historyNamespace(content.value)] ??= {});
    // Forget words that left the pool (hidden, removed or deleted with their category).
    const inPool = new Set(pool);
    const old = langHistory[poolId] ?? [];
    const kept = old.filter((w) => inPool.has(w));
    if (kept.length !== old.length) langHistory[poolId] = kept;
    let seen = new Set(kept);
    // Every word was used: start over instead of repeating the same order.
    if (isPoolExhausted(pool, seen)) {
      langHistory[poolId] = [];
      seen = new Set();
    }
    return buildDeck(pool, seen, Math.random);
  }

  /** Shuffled words for the picked tile, unseen words first. */
  function tileDeck(categoryId: string, difficulty: Difficulty): string[] {
    return deckFor(poolKey(categoryId, difficulty), getPool(content.value, categoryId, difficulty));
  }

  function goldDeck(): string[] {
    return deckFor(GOLD_KEY, getGoldPool(content.value));
  }

  /** Records a word as used so later games do not draw it again soon. */
  function markSeen(poolId: string, word: string) {
    const list = ((history.value[historyNamespace(content.value)] ??= {})[poolId] ??= []);
    if (!list.includes(word)) list.push(word);
  }
  function markTileSeen(categoryId: string, difficulty: Difficulty, word: string) {
    markSeen(poolKey(categoryId, difficulty), word);
  }
  function markGoldSeen(word: string) {
    markSeen(GOLD_KEY, word);
  }

  function scoreTile(tile: number, deltas: readonly ScoreDelta[], words: readonly TurnWord[]) {
    if (!state.value) return;
    // Only Learning games review their words.
    const kept = content.value.kind === 'learning' ? words : [];
    state.value = finishTurn(state.value, tile, deltas, Math.random, kept);
    pickedTile.value = null;
    pending.value = null;
  }

  function finish(deltas: ScoreDelta[], words: readonly TurnWord[] = []) {
    if (pickedTile.value !== null) scoreTile(pickedTile.value, deltas, words);
  }

  /** The picked tile's word was shown: from now on, leaving the turn needs a decision. */
  function beginTurn() {
    if (pickedTile.value === null || pending.value?.kind === 'tile') return;
    pending.value = { kind: 'tile', tile: pickedTile.value, deltas: [] };
  }
  /** Keeps what the running turn cost so far, charged if it ends as a fail. */
  function setTurnCosts(deltas: readonly ScoreDelta[]) {
    if (pending.value?.kind === 'tile') pending.value.deltas = deltas.map((d) => ({ ...d }));
  }
  /** Keeps the result screen's outcome, scored after a reload; null when Undo left that screen. */
  function setTurnResult(result: TurnResult | null) {
    if (pending.value?.kind !== 'tile') return;
    if (result) {
      pending.value.result = {
        deltas: result.deltas.map((d) => ({ ...d })),
        words: result.words.map((w) => ({ ...w })),
      };
    } else {
      delete pending.value.result;
    }
  }
  /** The gold word was shown: from now on, leaving the attempt needs a decision. */
  function beginGold() {
    pending.value = { kind: 'gold' };
  }
  /** Ends the pending turn as a fail: no points, only what it already cost; a gold attempt fails. */
  function failPending() {
    const p = pending.value;
    if (!p || !state.value) return;
    if (p.kind === 'gold') {
      finishGold(false);
    } else {
      scoreTile(p.tile, p.deltas, []);
    }
  }
  /** Drops the pending turn without scoring it, so the team plays again. */
  function replayPending() {
    pending.value = null;
    pickedTile.value = null;
  }

  /** The first-team card was shown; it is not shown again for this game. */
  function revealStart() {
    if (state.value) state.value.startRevealed = true;
  }

  function finishGold(success: boolean) {
    if (state.value) state.value = resolveGoldAttempt(state.value, success);
    pending.value = null;
  }

  /** Discards the running game (and its saved copy). */
  function abort() {
    state.value = null;
    pickedTile.value = null;
    pending.value = null;
  }

  function declineGold() {
    if (state.value) state.value = declineGoldAttempt(state.value);
  }

  return {
    state,
    content,
    lang,
    pickedTile,
    pending,
    start,
    pick,
    tileDeck,
    goldDeck,
    markTileSeen,
    markGoldSeen,
    finish,
    beginTurn,
    setTurnCosts,
    setTurnResult,
    beginGold,
    failPending,
    replayPending,
    revealStart,
    finishGold,
    declineGold,
    abort,
  };
});

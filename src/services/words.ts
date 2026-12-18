import { sortLevels } from '@/game/content';
import { DIFFICULTIES, type Content, type Difficulty, type Level } from '@/game/types';
import { compareKey, GOLD_ID, hasWord, type Placement } from '@/services/customData';
import { learningHint, learningWords, mergedLearningWords } from '@/services/learningPacks';
import { useCustomStore } from '@/stores/custom';
import { useLearningStore } from '@/stores/learning';

interface CategoryPack {
  id: string;
  lang: string;
  words: Record<string, string[]>;
  /** Optional acting tips, keyed by a word of the pack. */
  hints?: Record<string, string>;
}
const files = import.meta.glob<CategoryPack>('@/packs/*/*.json', {
  eager: true,
  import: 'default',
});

/** Pack files by "lang/file", built once at load. */
const packsByKey = new Map<string, CategoryPack>();
for (const [path, pack] of Object.entries(files)) {
  const match = /\/packs\/([^/]+)\/([^/]+)\.json$/.exec(path);
  if (match) packsByKey.set(`${match[1]}/${match[2]}`, pack);
}

function find(lang: string, file: string): CategoryPack | undefined {
  return packsByKey.get(`${lang}/${file}`);
}

/** The difficulty all gold words are at. */
export const GOLD_LEVEL: Difficulty = 1;

/**
 * Number of built-in words of one category and difficulty. For learning content these are the
 * words of all selected levels, merged, as the packs have them (not as the user placed them).
 */
export function builtinWords(content: Content, categoryId: string, difficulty: Difficulty): string[] {
  if (content.kind === 'learning') {
    return mergedLearningWords(content.lang, content.levels, categoryId, difficulty);
  }
  return find(content.lang, categoryId)?.words[String(difficulty)] ?? [];
}

/**
 * The acting tip a built-in word has, or null when it has none (custom words never do). Words are
 * matched the way the word lists compare them, so spelling variants still find their tip.
 */
export function hintFor(
  content: Content,
  categoryId: string,
  word: string,
  /** Interface language: learning words are translated into it. */
  appLang?: string,
): string | null {
  if (content.kind === 'learning') {
    return learningHint(content.lang, content.levels, categoryId, word, appLang);
  }
  const hints = find(content.lang, categoryId)?.hints;
  if (!hints) return null;
  const key = compareKey(word);
  const entry = Object.entries(hints).find(([w]) => compareKey(w) === key);
  return entry ? entry[1] : null;
}

/** The difficulty the pack gave a built-in word, or null when the category has no such word. */
export function nativeLevel(content: Content, categoryId: string, word: string): Difficulty | null {
  return DIFFICULTIES.find((d) => hasWord(builtinWords(content, categoryId, d), word)) ?? null;
}

/** Words of one learning level and difficulty, as the user placed them. */
function levelPool(lang: string, level: Level, categoryId: string, difficulty: Difficulty): string[] {
  const learning = useLearningStore();
  return DIFFICULTIES.flatMap((native) =>
    learningWords(lang, level, categoryId, native).filter((w) => {
      const placement = learning.placementOf(lang, level, categoryId, w);
      return (placement === 'native' ? native : placement) === difficulty;
    }),
  );
}

/**
 * Where the user put a built-in word: `native` while it is where the pack put it. For learning
 * content the placement is the one at the first of the levels that has the word.
 */
export function placementIn(content: Content, categoryId: string, word: string): Placement {
  if (content.kind === 'normal') return useCustomStore().placementOf(content.lang, categoryId, word);
  const learning = useLearningStore();
  for (const level of sortLevels(content.levels)) {
    if (DIFFICULTIES.some((d) => hasWord(learningWords(content.lang, level, categoryId, d), word))) {
      return learning.placementOf(content.lang, level, categoryId, word);
    }
  }
  return 'native';
}

/**
 * Built-in words a game draws at one difficulty: the pack's words as the user placed them. Hidden
 * words are left out, moved words count at the difficulty they were moved to. Learning words are
 * placed per level, so a word hidden at A1 is out of every combination that has A1.
 */
export function builtinPool(content: Content, categoryId: string, difficulty: Difficulty): string[] {
  if (content.kind === 'learning') {
    const seen = new Set<string>();
    return sortLevels(content.levels)
      .flatMap((level) => levelPool(content.lang, level, categoryId, difficulty))
      .filter((w) => {
        const key = compareKey(w);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }
  const lang = content.lang;
  const custom = useCustomStore();
  return DIFFICULTIES.flatMap((native) =>
    builtinWords(content, categoryId, native).filter((w) => {
      const placement = custom.placementOf(lang, categoryId, w);
      return (placement === 'native' ? native : placement) === difficulty;
    }),
  );
}

/** Words of one category and difficulty: the built-in ones as placed, plus the user's custom words. */
export function getPool(content: Content, categoryId: string, difficulty: Difficulty): string[] {
  // Learning packs have no custom words.
  if (content.kind === 'learning') return builtinPool(content, categoryId, difficulty);
  const seen = new Set<string>();
  return [
    ...builtinPool(content, categoryId, difficulty),
    ...useCustomStore().wordsOf(content.lang, categoryId, difficulty),
  ].filter((w) => {
    const key = compareKey(w);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Where a word shown at a difficulty can go: out of the game, to a difficulty, or back to where the pack put it. */
export type Target = 'hidden' | 'native' | Difficulty;

/** What a change did to a word, so it can be taken back. */
export interface PoolChange {
  lang: string;
  categoryId: string;
  word: string;
  /** The difficulty the word was shown at. */
  level: Difficulty;
  /** The learning level the word belongs to, or null for words of normal packs. */
  pack: Level | null;
  /** The built-in word's place before the change, or null when it is not a built-in word. */
  before: Placement | null;
  /**
   * The custom word of that name: its own spelling (it can differ from the built-in word's in case or
   * letter variants), and where it was added when it was moved.
   */
  custom: { word: string; addedTo: Difficulty | null } | null;
  /** The difficulty the word is at now, or null when it is out of the game. */
  now: Difficulty | null;
}

/**
 * Hides a word or moves it to another difficulty. A built-in word is placed (the pack is never
 * changed), a custom word is removed from its list and added to the other one. Returns null when
 * nothing changed: the word is not in that pool, it already is at the target, or the target's
 * custom list is full (checked first, so a refused move changes nothing).
 * The last word of a pool can be taken out too. Setup then no longer offers that category (see
 * `listCategories`) until a word is put back.
 */
export function changePoolWord(
  content: Content,
  categoryId: string,
  level: Difficulty,
  word: string,
  target: Target,
): PoolChange | null {
  if (content.kind === 'learning') return changeLearningWord(content, categoryId, level, word, target);
  const lang = content.lang;
  const custom = useCustomStore();
  const isBuiltin = hasWord(builtinPool(content, categoryId, level), word);
  // The pool shows one spelling of a word that is both built-in and custom, so match the way it does.
  const key = compareKey(word);
  const customWord = custom.wordsOf(lang, categoryId, level).find((w) => compareKey(w) === key);
  const isCustom = customWord !== undefined;
  if (!isBuiltin && !isCustom) return null;
  if (target === level) return null;
  // Back to where the pack put it only means something for a word that was placed elsewhere.
  if (target === 'native' && (!isBuiltin || custom.placementOf(lang, categoryId, word) === 'native')) {
    return null;
  }
  const native = nativeLevel(content, categoryId, word);
  // A built-in word moved to where the pack put it needs no entry at all.
  const place: Placement = target === native ? 'native' : target;

  let customAddedTo: Difficulty | null = null;
  if (customWord !== undefined && target !== 'native') {
    if (target !== 'hidden') {
      const result = custom.addWord(lang, categoryId, target, customWord);
      if (result !== 'ok' && result !== 'duplicate') return null;
      if (result === 'ok') customAddedTo = target;
    }
    custom.removeWord(lang, categoryId, level, customWord);
  }
  const before = isBuiltin ? custom.placementOf(lang, categoryId, word) : null;
  if (isBuiltin) custom.placeWord(lang, categoryId, word, place);

  const now = target === 'hidden' ? null : target === 'native' ? (isBuiltin ? native : level) : target;
  return {
    lang,
    categoryId,
    word,
    level,
    pack: null,
    before,
    custom:
      customWord !== undefined && target !== 'native' ? { word: customWord, addedTo: customAddedTo } : null,
    now,
  };
}

/**
 * Hides a learning word or moves it to another difficulty. The placement is kept for the level the
 * word belongs to, so it holds for every combination of levels with that level.
 */
function changeLearningWord(
  content: Content,
  categoryId: string,
  level: Difficulty,
  word: string,
  target: Target,
): PoolChange | null {
  const { lang } = content;
  const pack = sortLevels(content.levels).find((l) => hasWord(levelPool(lang, l, categoryId, level), word));
  if (!pack || target === level) return null;
  const learning = useLearningStore();
  const before = learning.placementOf(lang, pack, categoryId, word);
  if (target === 'native' && before === 'native') return null;
  const native = DIFFICULTIES.find((d) => hasWord(learningWords(lang, pack, categoryId, d), word)) ?? null;
  learning.placeWord(lang, pack, categoryId, word, target === native ? 'native' : target);
  const now = target === 'hidden' ? null : target === 'native' ? native : target;
  return { lang, categoryId, word, level, pack, before, custom: null, now };
}

/** Takes a change back: the word is where it was before. */
export function revertPoolChange(change: PoolChange) {
  const { lang, categoryId, word, level } = change;
  if (change.pack !== null) {
    if (change.before !== null) {
      useLearningStore().placeWord(lang, change.pack, categoryId, word, change.before);
    }
    return;
  }
  const custom = useCustomStore();
  if (change.before !== null) custom.placeWord(lang, categoryId, word, change.before);
  if (change.custom) {
    const own = change.custom.word;
    if (change.custom.addedTo !== null) custom.removeWord(lang, categoryId, change.custom.addedTo, own);
    custom.addWord(lang, categoryId, level, own);
  }
}

/** The words of the gold round: the gold category's pool at its one difficulty. */
export function getGoldPool(content: Content): string[] {
  // No gold round for learning packs: no pool fits a level.
  if (content.kind === 'learning') return [];
  return getPool(content, GOLD_ID, GOLD_LEVEL);
}

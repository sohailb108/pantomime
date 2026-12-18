import { LEVELS } from '@/game/content';
import { DIFFICULTIES, type Difficulty, type Level } from '@/game/types';

/** Words per difficulty. */
export type WordsByDifficulty = Record<Difficulty, string[]>;

export interface CustomCategory {
  id: string;
  name: string;
  words: WordsByDifficulty;
}

/**
 * Where the user put the built-in words of one category. A word is in at most one list, and in none
 * while it is where the pack put it. `hidden` words are out of the game; the lists 1 to 3 hold the
 * words moved into that difficulty.
 */
export type Overrides = WordsByDifficulty & { hidden: string[] };
/** Where a built-in word is: `native` is the difficulty the pack gave it. */
export type Placement = 'native' | 'hidden' | Difficulty;

/** Custom content of one language. */
export interface CustomLang {
  categories: CustomCategory[];
  /** Extra words for built-in categories, by category id. The gold pool is the category `GOLD_ID`. */
  extra: Record<string, WordsByDifficulty>;
  /** Names of custom categories that were merged into built-in ones, by built-in category id. */
  extraNames: Record<string, string>;
  /** Built-in words the user hid or moved to another difficulty, by category id. */
  overrides: Record<string, Overrides>;
}

/**
 * The gold round's word pool is a built-in category like the others, with all its words at
 * difficulty 1. It is not in a language's category index, so it is never offered as a tile.
 */
export const GOLD_ID = 'gold';
export const MAX_WORD_LENGTH = 80;
export const MAX_CATEGORIES = 100;
export const MAX_WORDS_PER_LIST = 2000;
export const MAX_NAME_LENGTH = 30;
/** Keys of `extra` and `overrides`: built-in or custom category ids. Rules out keys like __proto__. */
const CATEGORY_KEY = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** Schema 2 added the learning placements. Files of schema 1 are still accepted. */
export const EXPORT_SCHEMA = 2;
const IMPORT_SCHEMAS: readonly unknown[] = [1, 2];
/**
 * Largest words file accepted for import. A real export cannot be much bigger than what local
 * storage holds (about 5 MB), so this only stops a wrong file from freezing the page while it is read.
 */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export function emptyWords(): WordsByDifficulty {
  return { 1: [], 2: [], 3: [] };
}
export function emptyOverrides(): Overrides {
  return { hidden: [], 1: [], 2: [], 3: [] };
}
export function emptyLang(): CustomLang {
  return { categories: [], extra: {}, extraNames: {}, overrides: {} };
}
/** Keeps the known fields of saved data and fills the missing ones. */
export function normalizeLang(data: Partial<CustomLang>): CustomLang {
  const base = emptyLang();
  return {
    categories: (data.categories ?? base.categories).map(({ id, name, words }) => ({
      id,
      name,
      words,
    })),
    extra: data.extra ?? base.extra,
    extraNames: data.extraNames ?? base.extraNames,
    overrides: data.overrides ?? base.overrides,
  };
}

/**
 * Moves the words of custom categories that share a name with a built-in category into that
 * built-in category's extra words, and removes the custom category. The name is kept so the
 * words can become a custom category again if the built-in one is removed later.
 * Returns how many categories were merged.
 */
export function absorbBuiltinDuplicates(
  data: CustomLang,
  builtins: readonly { id: string; name: string }[],
): number {
  let merged = 0;
  data.categories = data.categories.filter((c) => {
    const builtin = builtins.find((b) => same(b.name, c.name));
    if (!builtin) return true;
    addWords((data.extra[builtin.id] ??= emptyWords()), c.words);
    data.extraNames[builtin.id] ??= c.name;
    merged++;
    return false;
  });
  return merged;
}

/**
 * Turns extra words of categories that no longer exist (a built-in category removed by an update)
 * back into custom categories, so the user's words are never lost. Uses the saved name, or the old
 * id when none was saved. Returns how many categories were restored.
 */
export function restoreOrphanedExtras(
  data: CustomLang,
  builtins: readonly { id: string }[],
  newId: () => string,
): number {
  let restored = 0;
  for (const [id, words] of Object.entries(data.extra)) {
    if (id === GOLD_ID || builtins.some((b) => b.id === id) || data.categories.some((c) => c.id === id)) {
      continue;
    }
    const hasWords = DIFFICULTIES.some((d) => words[d].length > 0);
    if (hasWords) {
      const name = normalizeName(data.extraNames[id] ?? id) ?? id.slice(0, MAX_NAME_LENGTH);
      let target = data.categories.find((c) => same(c.name, name));
      if (!target) {
        if (data.categories.length >= MAX_CATEGORIES) continue;
        target = { id: newId(), name, words: emptyWords() };
        data.categories.push(target);
        restored++;
      }
      addWords(target.words, words);
    }
    delete data.extra[id];
    delete data.extraNames[id];
  }
  // Placements only make sense for built-in categories.
  for (const id of Object.keys(data.overrides)) {
    if (id !== GOLD_ID && !builtins.some((b) => b.id === id)) delete data.overrides[id];
  }
  return restored;
}

/** Finds a built-in or custom category by name (ignoring case), optionally skipping one id. */
export function findCategoryByName(
  name: string,
  builtins: readonly { id: string; name: string }[],
  customs: readonly { id: string; name: string }[],
  exceptId?: string,
): { id: string; builtin: boolean } | undefined {
  const b = builtins.find((c) => same(c.name, name));
  if (b) return { id: b.id, builtin: true };
  const c = customs.find((c) => c.id !== exceptId && same(c.name, name));
  return c ? { id: c.id, builtin: false } : undefined;
}

/** Case-insensitive membership test. */
export function hasWord(list: readonly string[], word: string): boolean {
  return list.some((w) => same(w, word));
}

const LISTS = ['hidden', 1, 2, 3] as const;

/** How many words a set of placements hides or moves. */
export function countPlaced(overrides: Record<string, Overrides>): number {
  return Object.values(overrides).reduce((n, o) => n + LISTS.reduce((m, l) => m + o[l].length, 0), 0);
}

/** Where a built-in word of a category is now. */
export function placementOf(data: CustomLang, categoryId: string, word: string): Placement {
  if (!Object.hasOwn(data.overrides, categoryId)) return 'native';
  const o = data.overrides[categoryId]!;
  return LISTS.find((l) => hasWord(o[l], word)) ?? 'native';
}

/**
 * Puts a built-in word of a category in a new place, taking it out of wherever it was. Placing it
 * `native` removes every trace of it. Empty categories are dropped so the data stays tidy.
 */
export function place(data: CustomLang, categoryId: string, word: string, target: Placement) {
  if (Object.hasOwn(data.overrides, categoryId)) {
    for (const l of LISTS) removeFromList(data.overrides[categoryId]![l], word);
  }
  if (target !== 'native') {
    ownOrCreate(data.overrides, categoryId, emptyOverrides)[target].push(word);
  }
  const o = Object.hasOwn(data.overrides, categoryId) ? data.overrides[categoryId] : undefined;
  if (o && LISTS.every((l) => o[l].length === 0)) delete data.overrides[categoryId];
}

/** Trims and collapses whitespace. Returns null when the word is empty or too long. */
export function normalizeWord(raw: string): string | null {
  const word = raw.replace(/\s+/g, ' ').trim();
  return word.length > 0 && word.length <= MAX_WORD_LENGTH ? word : null;
}

export function normalizeName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim();
  return name.length > 0 && name.length <= MAX_NAME_LENGTH ? name : null;
}

/**
 * Key for comparing words and names: lowercased, Unicode-normalized, and with the Arabic letter
 * variants that look the same as the Persian ones (ي ك) folded, so typing with either keyboard
 * layout finds the same word.
 */
export function compareKey(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
}

const same = (a: string, b: string) => compareKey(a) === compareKey(b);

export type AddResult = 'ok' | 'invalid' | 'duplicate' | 'full';

/** Adds a word to a list in place. */
export function addToList(list: string[], raw: string): AddResult {
  const word = normalizeWord(raw);
  if (word === null) return 'invalid';
  if (list.some((w) => same(w, word))) return 'duplicate';
  if (list.length >= MAX_WORDS_PER_LIST) return 'full';
  list.push(word);
  return 'ok';
}

/**
 * Like `addToList` for many words into one list: remembers the comparison keys of the words in a Set, so each
 * add is O(1) instead of a scan of the whole list. Use it for imports and merges.
 */
export function listAdder(list: string[]): (raw: string) => AddResult {
  const seen = new Set(list.map(compareKey));
  return (raw) => {
    const word = normalizeWord(raw);
    if (word === null) return 'invalid';
    const key = compareKey(word);
    if (seen.has(key)) return 'duplicate';
    if (list.length >= MAX_WORDS_PER_LIST) return 'full';
    seen.add(key);
    list.push(word);
    return 'ok';
  };
}

/** Removes a word from a list in place (ignoring case). */
export function removeFromList(list: string[], word: string) {
  const i = list.findIndex((w) => same(w, word));
  if (i >= 0) list.splice(i, 1);
}

/** Adds the words of `from` to `to`, skipping duplicates. Returns how many were added. */
function addWords(to: WordsByDifficulty, from: WordsByDifficulty): number {
  return DIFFICULTIES.reduce((sum, d) => sum + addAll(to[d], from[d]), 0);
}

function addAll(to: string[], from: readonly string[]): number {
  const add = listAdder(to);
  return from.filter((w) => add(w) === 'ok').length;
}

/** Whether a custom category has a word at every difficulty. */
export function isComplete(category: CustomCategory): boolean {
  return DIFFICULTIES.every((d) => category.words[d].length > 0);
}

// ---------- Export and import ----------

export interface ExportFile {
  schema: number;
  custom: true;
  lang: string;
  categories: CustomCategory[];
  extra: Record<string, WordsByDifficulty>;
  extraNames: Record<string, string>;
  overrides: Record<string, Overrides>;
  /** Built-in words of learning packs that were hidden or moved, by level then category. */
  learning?: LearningPlacements;
}

/** Placements of learning pack words, by level then category. Only levels with any are listed. */
export type LearningPlacements = Partial<Record<Level, Record<string, Overrides>>>;

export function buildExport(
  lang: string,
  data: CustomLang,
  learning: LearningPlacements = {},
): ExportFile {
  const file: ExportFile = { schema: EXPORT_SCHEMA, custom: true, lang, ...JSON.parse(JSON.stringify(data)) };
  if (Object.keys(learning).length > 0) file.learning = JSON.parse(JSON.stringify(learning));
  return file;
}

export type ImportError = 'invalid' | 'schema' | 'language' | 'tooLarge';

export type ParsedImport =
  | { ok: true; lang: string; data: CustomLang; learning: LearningPlacements }
  | { ok: false; error: ImportError };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Cleans a list of words: keeps valid strings, drops duplicates. Null if it is not an array or too long. */
function cleanList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > MAX_WORDS_PER_LIST) return null;
  const out: string[] = [];
  const add = listAdder(out);
  for (const item of value) {
    if (typeof item === 'string') add(item);
  }
  return out;
}

function cleanWords(value: unknown): WordsByDifficulty | null {
  if (!isObject(value)) return null;
  const out = emptyWords();
  for (const d of DIFFICULTIES) {
    const list = value[String(d)] === undefined ? [] : cleanList(value[String(d)]);
    if (list === null) return null;
    out[d] = list;
  }
  return out;
}

/** Gold has one difficulty, so words listed at another one would never be drawn or shown. */
function keepGoldLevel(lists: { 2: string[]; 3: string[] }): void {
  lists[2] = [];
  lists[3] = [];
}

/** Cleans the placements of one category. A word listed twice stays in the first list only. */
function cleanOverrides(value: unknown): Overrides | null {
  const levels = cleanWords(value);
  if (levels === null || !isObject(value)) return null;
  const hidden = value.hidden === undefined ? [] : cleanList(value.hidden);
  if (hidden === null) return null;
  const out = { hidden, ...levels };
  const seen = new Set<string>();
  for (const l of LISTS) {
    out[l] = out[l].filter((w) => {
      const key = compareKey(w);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return out;
}

/** Validates an exported file. Anything unexpected makes the whole import fail, nothing is partially applied. */
export function parseImport(text: string): ParsedImport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  if (!isObject(raw) || raw.custom !== true || typeof raw.lang !== 'string') {
    return { ok: false, error: 'invalid' };
  }
  if (!IMPORT_SCHEMAS.includes(raw.schema)) return { ok: false, error: 'schema' };
  const cleaned = cleanLang(raw);
  if (!cleaned.ok) return cleaned;
  const learning = cleanLearning(raw.learning);
  if (!learning.ok) return learning;
  return { ok: true, lang: raw.lang, data: cleaned.data, learning: learning.data };
}

/** Checks the learning placements of a file, with the same rules as other placements. */
function cleanLearning(
  raw: unknown,
): { ok: true; data: LearningPlacements } | { ok: false; error: 'invalid' | 'tooLarge' } {
  const data: LearningPlacements = {};
  if (raw === undefined) return { ok: true, data };
  if (!isObject(raw)) return { ok: false, error: 'invalid' };
  for (const [level, overrides] of Object.entries(raw)) {
    if (!LEVELS.includes(level as Level)) return { ok: false, error: 'invalid' };
    const cleaned = cleanLang({ overrides });
    if (!cleaned.ok) return cleaned;
    if (Object.keys(cleaned.data.overrides).length > 0) data[level as Level] = cleaned.data.overrides;
  }
  return { ok: true, data };
}

function cleanCategory(c: unknown): CustomCategory | null {
  if (!isObject(c) || typeof c.id !== 'string' || !/^c-[a-z0-9]{1,20}$/.test(c.id)) return null;
  const name = typeof c.name === 'string' ? normalizeName(c.name) : null;
  const words = cleanWords(c.words);
  return name === null || words === null ? null : { id: c.id, name, words };
}

function cleanExtra(id: string, value: unknown): WordsByDifficulty | null {
  if (!CATEGORY_KEY.test(id)) return null;
  const words = cleanWords(value);
  if (words !== null && id === GOLD_ID) keepGoldLevel(words);
  return words;
}

function cleanExtraName(id: string, value: unknown): string | null {
  if (!CATEGORY_KEY.test(id) || typeof value !== 'string') return null;
  return normalizeName(value);
}

function cleanOverride(id: string, value: unknown): Overrides | null {
  if (!CATEGORY_KEY.test(id)) return null;
  const cleaned = cleanOverrides(value);
  if (cleaned !== null && id === GOLD_ID) keepGoldLevel(cleaned);
  return cleaned;
}

class Rejected extends Error {
  constructor(readonly reason: 'invalid' | 'tooLarge') {
    super(reason);
  }
}

/**
 * Cleans the custom content of one language. When `strict`, the first broken or oversized part
 * throws `Rejected`. Otherwise broken parts are left out and the rest is kept.
 */
function cleanParts(raw: Record<string, unknown>, strict: boolean): CustomLang {
  const reject = (reason: Rejected['reason']) => {
    if (strict) throw new Rejected(reason);
  };
  const asArray = (v: unknown): unknown[] => {
    if (v === undefined || v === null) return [];
    if (Array.isArray(v)) return v;
    reject('invalid');
    return [];
  };
  const asEntries = (v: unknown): [string, unknown][] => {
    if (v === undefined || v === null) return [];
    if (isObject(v)) return Object.entries(v);
    reject('invalid');
    return [];
  };
  const capped = <T>(items: T[]): T[] => {
    if (items.length > MAX_CATEGORIES) reject('tooLarge');
    return items.slice(0, MAX_CATEGORIES);
  };

  const data = emptyLang();
  for (const c of capped(asArray(raw.categories))) {
    const category = cleanCategory(c);
    if (category === null) reject('invalid');
    else data.categories.push(category);
  }
  for (const [id, value] of capped(asEntries(raw.extra))) {
    const words = cleanExtra(id, value);
    if (words === null) reject('invalid');
    else data.extra[id] = words;
  }
  for (const [id, value] of capped(asEntries(raw.extraNames))) {
    const name = cleanExtraName(id, value);
    if (name === null) reject('invalid');
    else data.extraNames[id] = name;
  }
  for (const [id, value] of capped(asEntries(raw.overrides))) {
    const cleaned = cleanOverride(id, value);
    if (cleaned === null) reject('invalid');
    else if (LISTS.some((l) => cleaned[l].length > 0)) data.overrides[id] = cleaned;
  }
  return data;
}

/**
 * Checks and cleans the custom content of one language from an imported file.
 * Anything unexpected rejects all of it, so broken data never reaches the app.
 */
export function cleanLang(
  raw: unknown,
): { ok: true; data: CustomLang } | { ok: false; error: 'invalid' | 'tooLarge' } {
  if (!isObject(raw)) return { ok: false, error: 'invalid' };
  try {
    return { ok: true, data: cleanParts(raw, true) };
  } catch (e) {
    if (e instanceof Rejected) return { ok: false, error: e.reason };
    throw e;
  }
}

/**
 * Cleans the saved custom content of one language. Broken parts (a category, a word list, a
 * placement) are left out and the rest is kept, so one bad entry does not lose the user's other
 * words. Null when it is not an object at all.
 */
export function salvageLang(raw: unknown): CustomLang | null {
  return isObject(raw) ? cleanParts(raw, false) : null;
}

/**
 * Gets `record[id]`, creating it when missing. Only own keys count: ids like "constructor" pass
 * `CATEGORY_KEY` and would otherwise find the inherited `Object` function and never get created.
 */
function ownOrCreate<T>(record: Record<string, T>, id: string, make: () => T): T {
  if (!Object.hasOwn(record, id)) record[id] = make();
  return record[id]!;
}

/** Merges imported data into `target` in place: only adds, never removes or overwrites. Returns how many words were added. */
export function mergeInto(target: CustomLang, incoming: CustomLang): number {
  let added = 0;

  for (const c of incoming.categories) {
    // Same id, or the same name under another id (the category was created by hand on both sides).
    let existing =
      target.categories.find((t) => t.id === c.id) ??
      target.categories.find((t) => same(t.name, c.name));
    if (!existing) {
      if (target.categories.length >= MAX_CATEGORIES) continue;
      existing = { id: c.id, name: c.name, words: emptyWords() };
      target.categories.push(existing);
    }
    added += addWords(existing.words, c.words);
  }
  for (const [id, words] of Object.entries(incoming.extra)) {
    added += addWords(ownOrCreate(target.extra, id, emptyWords), words);
  }
  for (const [id, name] of Object.entries(incoming.extraNames)) {
    if (!Object.hasOwn(target.extraNames, id)) target.extraNames[id] = name;
  }
  // Placements do not count as added words. For a word placed on both sides, the file wins.
  for (const [id, o] of Object.entries(incoming.overrides)) {
    for (const l of LISTS) for (const w of o[l]) place(target, id, w, l);
  }
  return added;
}

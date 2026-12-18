import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import type { Difficulty } from '@/game/types';
import { listBuiltinCategories } from '@/services/builtinPacks';
import {
  absorbBuiltinDuplicates,
  addToList,
  buildExport,
  countPlaced,
  emptyLang,
  emptyWords,
  findCategoryByName,
  mergeInto,
  MAX_CATEGORIES,
  salvageLang,
  normalizeName,
  place,
  placementOf as placementOfWord,
  removeFromList,
  parseImport,
  restoreOrphanedExtras,
  type AddResult,
  type CustomCategory,
  type CustomLang,
  type Placement,
  type ImportError,
} from '@/services/customData';
import { useLearningStore } from '@/stores/learning';
import { loadJson, requestPersistentStorage, saveJson } from '@/services/storage';

const KEY = 'pantomime:custom';

type CustomData = Record<string, CustomLang>;

function newId(): string {
  return `c-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`;
}

/**
 * Keeps custom data consistent with the built-in categories: words of categories that no longer
 * exist become custom categories again, and custom categories named like a built-in one are merged
 * into it. Returns how many categories were merged.
 */
function reconcile(data: CustomLang, lang: string): number {
  const builtins = listBuiltinCategories(lang);
  restoreOrphanedExtras(data, builtins, newId);
  return absorbBuiltinDuplicates(data, builtins);
}

/**
 * The saved custom content, cleaned so broken data cannot break the app. A broken part of a
 * language (a category, a word list, a placement) is left out and the rest is kept; a language
 * that is not an object at all is left out.
 */
function loadSaved(): CustomData {
  const saved = loadJson<unknown>(KEY);
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
  const data: CustomData = {};
  for (const [lang, d] of Object.entries(saved)) {
    const cleaned = salvageLang(d);
    if (cleaned === null) continue;
    try {
      reconcile(cleaned, lang);
    } catch {
      continue;
    }
    data[lang] = cleaned;
  }
  return data;
}

/** Custom categories and words, per language. Auto-saved. */
export const useCustomStore = defineStore('custom', () => {
  const data = ref<CustomData>(loadSaved());
  watch(data, () => saveJson(KEY, data.value), { deep: true });

  /** Custom content of a language. Reading does not create anything, so it is safe in computeds. */
  function of(lang: string): CustomLang {
    return data.value[lang] ?? emptyLang();
  }
  function ensure(lang: string): CustomLang {
    return (data.value[lang] ??= emptyLang());
  }

  /**
   * Creates a category. If a built-in or custom category already has that name, nothing is created
   * and that category is returned with `existing: true`, so the user adds words there instead.
   */
  function addCategory(lang: string, rawName: string): { id: string; existing: boolean } | null {
    const name = normalizeName(rawName);
    if (name === null) return null;
    const found = findCategoryByName(name, listBuiltinCategories(lang), of(lang).categories);
    if (found) return { id: found.id, existing: true };
    const target = ensure(lang);
    if (target.categories.length >= MAX_CATEGORIES) return null;
    const id = newId();
    target.categories.push({ id, name, words: emptyWords() });
    requestPersistentStorage();
    return { id, existing: false };
  }
  function findCategory(lang: string, id: string): CustomCategory | undefined {
    return of(lang).categories.find((c) => c.id === id);
  }
  /** Renames a category. A name already used by another category is refused. */
  function updateCategory(lang: string, id: string, rawName: string): 'ok' | 'invalid' | 'exists' {
    const category = data.value[lang]?.categories.find((c) => c.id === id);
    const name = normalizeName(rawName);
    if (!category || name === null) return 'invalid';
    if (findCategoryByName(name, listBuiltinCategories(lang), of(lang).categories, id)) {
      return 'exists';
    }
    category.name = name;
    return 'ok';
  }
  function removeCategory(lang: string, id: string) {
    const target = data.value[lang];
    if (target) target.categories = target.categories.filter((c) => c.id !== id);
  }

  /** Custom words of one category (custom or built-in) at one difficulty. */
  function wordsOf(lang: string, categoryId: string, difficulty: Difficulty): string[] {
    const custom = of(lang);
    return (
      custom.categories.find((c) => c.id === categoryId)?.words[difficulty] ??
      custom.extra[categoryId]?.[difficulty] ??
      []
    );
  }
  function listFor(lang: string, categoryId: string, difficulty: Difficulty): string[] {
    const target = ensure(lang);
    const own = target.categories.find((c) => c.id === categoryId);
    return own ? own.words[difficulty] : (target.extra[categoryId] ??= emptyWords())[difficulty];
  }
  function addWord(
    lang: string,
    categoryId: string,
    difficulty: Difficulty,
    word: string,
  ): AddResult {
    const result = addToList(listFor(lang, categoryId, difficulty), word);
    if (result === 'ok') requestPersistentStorage();
    return result;
  }
  function removeWord(lang: string, categoryId: string, difficulty: Difficulty, word: string) {
    removeFromList(listFor(lang, categoryId, difficulty), word);
  }

  /** Where a built-in word of a category is: hidden, moved to a difficulty, or `native`. */
  function placementOf(lang: string, categoryId: string, word: string): Placement {
    return placementOfWord(of(lang), categoryId, word);
  }
  /** Hides a built-in word, moves it to a difficulty, or puts it back (`native`). */
  function placeWord(lang: string, categoryId: string, word: string, target: Placement) {
    place(ensure(lang), categoryId, word, target);
  }
  /** Built-in words of a category the user hid. */
  function hiddenOf(lang: string, categoryId: string): string[] {
    return of(lang).overrides[categoryId]?.hidden ?? [];
  }

  /** The words file of a language: its custom words and placements, and its learning placements. */
  function exportJson(lang: string): string {
    return JSON.stringify(buildExport(lang, of(lang), useLearningStore().placementsOf(lang)), null, 2);
  }
  /**
   * Merges a file into the language's data, learning placements included. Nothing changes if the
   * file is rejected.
   */
  function importJson(
    lang: string,
    text: string,
  ): { ok: true; added: number; placed: number; merged: number } | { ok: false; error: ImportError } {
    const parsed = parseImport(text);
    if (!parsed.ok) return parsed;
    if (parsed.lang !== lang) return { ok: false, error: 'language' };
    const target = ensure(lang);
    const added = mergeInto(target, parsed.data);
    useLearningStore().mergePlacements(lang, parsed.learning);
    requestPersistentStorage();
    // Hidden and moved built-in words, custom and learning packs together.
    const placed = [parsed.data.overrides, ...Object.values(parsed.learning)].reduce(
      (n, overrides) => n + countPlaced(overrides),
      0,
    );
    return { ok: true, added, placed, merged: reconcile(target, lang) };
  }

  return {
    data,
    of,
    addCategory,
    findCategory,
    updateCategory,
    removeCategory,
    wordsOf,
    addWord,
    removeWord,
    placementOf,
    placeWord,
    hiddenOf,
    exportJson,
    importJson,
  };
});

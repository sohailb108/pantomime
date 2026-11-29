import { loadJson, saveJson } from './storage';

const KEY = 'pantomime:seen-version';

/** One release in `data/changes.json`: the user-facing lines per interface language. */
export interface ChangeEntry {
  version: string;
  changes: Record<string, string[]>;
}

/** The numbers of an `x.y.z` version, or null for anything else. */
function parseVersion(version: unknown): number[] | null {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  return version.split('.').map(Number);
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return 0;
}

/** The entries with `seen` < version <= `current`, newest first. */
export function changesSince(entries: ChangeEntry[], seen: string, current: string): ChangeEntry[] {
  const from = parseVersion(seen);
  const to = parseVersion(current);
  if (!from || !to) return [];
  return entries
    .map((entry) => ({ entry, parts: parseVersion(entry.version) }))
    .filter((e): e is { entry: ChangeEntry; parts: number[] } =>
      !!e.parts && compare(e.parts, from) > 0 && compare(e.parts, to) <= 0,
    )
    .sort((a, b) => compare(b.parts, a.parts))
    .map((e) => e.entry);
}

export function markSeen(current: string): void {
  saveJson(KEY, current);
}

/**
 * The entries still to be shown. When there are none (first launch, same version, or a release
 * without user-visible changes), the current version is stored right away. Otherwise the caller
 * calls `markSeen` once the entries are on screen.
 */
export function unseenChanges(entries: ChangeEntry[], current: string): ChangeEntry[] {
  const seen = loadJson<string>(KEY);
  const unseen = seen === null ? [] : changesSince(entries, seen, current);
  if (unseen.length === 0 && seen !== current) markSeen(current);
  return unseen;
}

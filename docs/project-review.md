# Project review

A review of the whole project from 2026-12-18 (version 0.9.3): security, bugs and reliability, missing
features, performance and cleanup. Tick an item off once it is fixed.

### Suggested first

Items 1, 6, 7, 8 and 9: they can lose user data or break the app.

## Security

- [x] **1. "Reset app" wipes the whole origin.** `resetApp()` (`src/services/update.ts`) unregisters every
  service worker, deletes every cache and IndexedDB database, and calls `localStorage.clear()`. On GitHub
  Pages the origin `<user>.github.io` is shared by all Pages projects of the account, so a reset also wipes
  the other apps' data. Remove only `pantomime:*` keys and this app's own caches and service worker.
- [x] **2. CI grants deploy permissions to the build job.** `pages: write` and `id-token: write` are set
  for the whole workflow, so the job that runs `npm ci` (third-party install scripts) has them too. Move
  them to the `deploy` job. The actions are also pinned by tag rather than commit SHA.
- [-] **3. Unpinned MCP server.** `.vscode/mcp.json` runs `npx -y @quasar/mcp@latest`, which installs
  whatever is published at the time. Pin a version.
- [-] **4. No Content Security Policy.** GitHub Pages cannot send headers, but a
  `<meta http-equiv="Content-Security-Policy">` in `index.html` still adds defense in depth. Low risk
  today, as nothing is rendered with `v-html`.
- [x] **5. Import reads the whole file before checking its size.** `file.text()` in `PacksPage.vue` runs
  before any limit, so a huge file picked by mistake can freeze the tab. Check `file.size` first.

## Bugs and reliability

- [x] **6. Failed saves are silent.** `saveJson` swallows errors. The custom word limits (100 categories ×
  3 × 2000 words × 80 characters) allow far more than the ~5 MB localStorage quota. Once full, edits look
  saved but are lost on reload, and the running game stops being saved too. Tell the user when a save
  fails.
- [x] **7. Stale chunks after an update.** Quasar's GenerateSW sets `skipWaiting` and `clientsClaim`, so
  a new service worker takes over while an old tab is open. When that tab then opens a page it has not
  loaded yet (for example `TurnPage-<oldhash>.js`), the file is gone from the server and the cache, and
  the navigation fails. There is no `router.onError` handler to recover, for example by reloading.
- [x] **8. A corrupt save can blank the app for good.** Saved game, setup and custom data only get a
  version check. If a store throws while initializing, the app never mounts and the Reset button cannot
  be reached. Add a global `app.config.errorHandler` and a fallback screen that offers a reset, and
  validate saved data more strictly.
- [x] **9. Learning review loses words.** On the turn result screen, leaving by Back or Home calls
  `game.finish(deltas.value)` without the turn's words (the `onBeforeRouteLeave` handler in
  `TurnPage.vue`), so those words are missing from the review of a Learning game.
- [x] **10. Reloading restarts a turn for free.** Reloading during a turn or a gold attempt discards it:
  no failure, no reroll or hint penalty, and a fresh word. Intentional per the code comment, but players
  can use it to escape a bad word.
- [x] **11. Data can be evicted on iOS.** Safari may clear the storage of a site that is not installed
  after about 7 days without a visit. The app never calls `navigator.storage.persist()` or suggests
  exporting.

## Missing

- [x] **12. Learning edits and settings cannot be backed up.** Export and import cover custom data only.
  Hidden or moved learning words (`pantomime:learning`) and settings are not included, and there is no
  single "export everything" across languages.
- [x] **13. No link preview tags.** `index.html` has no Open Graph or Twitter meta tags, so the link from
  the Share button shows no preview.
- [x] **14. No initial `lang`/`dir` on `<html>` and no `<noscript>`.** The direction is only set once
  the JavaScript runs.
- [x] **15. Manifest is minimal.** No `id` and no `screenshots`, which Chrome on Android uses for the
  richer install dialog.
- [-] **16. E2E tests do not run in CI.** `e2e/smoke.spec.ts` exists, but the deploy workflow never runs
  it.
- [ ] **17. No dependency maintenance.** No Dependabot or Renovate, and no `npm audit` step.
- [ ] **18. Learning word lists are unreviewed.** As the README says, the German lists still need a
  native speaker's review.

## Performance

- [-] **19. All word packs load at startup.** The `import.meta.glob(..., { eager: true })` calls in
  `services/words.ts`, `learningPacks.ts` and `builtinPacks.ts` put every language's packs (about 244 KB
  raw, 88 KB gzipped) into the chunk the home page needs, though a game uses one language. Load the
  active language's packs on demand. This mainly affects the first visit, since the service worker
  caches everything afterwards.
- [x] **20. Persian bold is synthesized.** Only Vazirmatn weight 400 is loaded, but bold is used about 78
  times, so the browser fakes it. Load the 700 weight, or the variable font.
- [ ] **21. Full icon font.** The whole Material Icons font (128 KB woff2) ships for a few dozen icons.
  Quasar's SVG icon imports would be much smaller.
- [ ] **22. Word pools are recomputed.** `getPool` is not memoized. Setup builds every category's pools
  twice (`listCategories`, then `categoryWordCount`), and `compareKey` (NFKC normalization) runs on every
  comparison. `hintFor` and `entryFor` scan all hints for each word, so the Review page costs words ×
  hints. Fine at today's sizes; a Map keyed by `compareKey` would make it scale.
- [ ] **23. Whole stores are written on every change.** The deep watchers serialize all custom data or
  history on each change. Fine now, but it grows with the data.
- [ ] **24. Slower CI.** `vite-plugin-checker` runs vue-tsc and ESLint again during `quasar build`, after
  CI has already run lint and typecheck.

## Cleanup

- [x] **25. Template leftovers.**
  - `src-pwa/sw/custom-sw.ts` only applies to InjectManifest mode, and the app uses GenerateSW.
  - `pnpm-workspace.yaml` is unused; the project uses npm.
  - `quasar.config.ts` still has the SSR, SSG, Electron, Capacitor, Cordova and BEX blocks.
  - `src-pwa/package.json` is still named `quasar-pwa-app`.
  - `src-pwa/manifest.json` sets `theme_color` and `background_color`, which the config overrides.
- [x] **26. Settings storage is inconsistent.** The settings store uses its own unversioned format
  instead of `loadJson`/`saveJson`, and the saved `language` is not checked against the supported
  languages.
- [-] **27. Weak ids.** `newId()` uses `Math.random`; `crypto.randomUUID()` is safer against collisions.
- [x] **28. One case-sensitive check.** In `changePoolWord`, `isCustom` uses `.includes(word)`, while
  everything else compares with `hasWord` and ignores case. Harmless with today's callers.

## Investigation and suggestions

Checked against the code on 2026-12-18. Items you marked as not wanted (3, 4, 16, 27) are left out.

Effort: XS is a few lines, S is under an hour, M is a few hours, L is a larger change.

| # | Valid? | What the code shows | Suggestion | Effort | Priority |
| --- | --- | --- | --- | --- | --- |
| 1 | Yes | The app is served from `sohailb108.github.io/pantomime/`, so the origin is shared with every Pages project of the account. `getRegistrations()`, `caches.keys()`, `indexedDB.databases()` and `localStorage.clear()` all act on the whole origin. The app itself uses only seven `pantomime:` keys and no IndexedDB. | Remove only `pantomime:*` keys, unregister only the registration whose scope is the app's folder, delete only caches whose name contains that scope (Workbox puts the scope in its cache names), and drop the IndexedDB step. Update `resetApp.test.ts`. | S | High |
| 2 | Yes | `pages: write` and `id-token: write` are set for the whole workflow, so the build job has them while `npm ci` runs install scripts. | Keep `contents: read` at the top and move `pages: write` and `id-token: write` to the `deploy` job. | XS | Medium |
| 5 | Yes, minor | A real export can't be much bigger than localStorage holds (about 5 MB), and an oversized file only freezes the user's own tab. | Check `file.size` before reading and reject files over about 10 MB with the existing `tooLarge` message. | XS | Low |
| 6 | Yes, rare | The built-in packs are small (1,437 words in all), so only very large custom lists reach the quota. But when they do, edits are lost without any notice. | Make `saveJson` return whether it worked, and have the custom and game stores show one notification when a save fails. | S | Medium |
| 7 | Yes | Updates are found when the app starts. The new worker activates right away (`skipWaiting`, `clientsClaim`) and removes the old precached files, and each GitHub Pages deploy replaces all files on the server. A page not yet opened in that session (Setup, Turn and so on) then fails to load until a reload. Most releases change chunk hashes, so this happens after nearly every deploy. | In `router.onError`, catch failed dynamic imports and reload once at the target route, with a sessionStorage flag against reload loops. The saved game resumes after the reload. | S | High |
| 8 | Partly | Only the app writes these saves, so corruption needs a bug or a broken migration. If it happens, a store that throws while loading leaves its page blank, and Reset (on About) can only be reached by typing the URL. | Wrap each store's load and migration in try/catch and fall back to an empty state, discarding only that key. A global error screen isn't needed. | S | Medium |
| 9 | Yes | Confirmed: the result-screen `onBeforeRouteLeave` calls `game.finish(deltas.value)` without `turnWords()`. When `finish()` runs, the guard fires again but does nothing, because the tile is already cleared. | Pass `turnWords()` in the guard and add a test. | XS | Medium |
| 10 | Yes, by design | Fixing it means saving the running turn (phase, word, deadline, deltas) and restoring it after a reload. In a party game everyone sees a reload happen. | Done another way: the Leave button was the same free escape, so after the word is shown both Leave and a reload ask the group to count a fail or play again. A reload on the result screen scores the turn as shown. | L | Low |
| 11 | Yes | Safari's 7-day storage limit applies to sites used in a browser tab, not to Home Screen apps. Chrome can also evict storage that isn't marked persistent when the device runs low on space. | Call `navigator.storage?.persist?.()` when the user first adds custom words. Firefox desktop shows a permission prompt for it, so don't call it on every start. | XS | Low |
| 12 | Yes | The export file holds only one language's custom data. Hidden or moved learning words and the settings aren't included. Losing them costs little. | Done: the words file (schema 2) now holds the learning placements of its language; schema 1 files still import. Settings and an all-languages export were left out. | M | Low |
| 13 | Partly | `index.html` already has `<title>` and `<meta name="description">`, which most chat apps use for the preview. Only an image is missing, and `og:image` needs an absolute URL, which clashes with the relative-path build meant to work under any folder. | Done: `og:type`, `og:title`, `og:description` and `twitter:card` always; `og:url` and `og:image` (the 512 px icon) only when `SITE_URL` is set, which the deploy workflow does. | S | Low |
| 14 | Mostly no | The body is empty until the JavaScript runs, so there's no visible flash. A fixed `lang`/`dir` would also be wrong for users who picked English, and the game can't run without JavaScript anyway. | Done: a two-language `<noscript>` message. `lang`/`dir` stay as they are, set by the app at startup. | XS | Very low |
| 15 | Partly | Without `id`, Chrome uses `start_url` as the app's identity, which is fine as long as `start_url` stays the same. Screenshots only make Chrome's install dialog richer, and they'd need images for each language. | Leave `id` out: a relative `id` resolves against the origin, so `'./'` would make the whole `github.io` site the app's identity. Screenshots are optional. | XS | Low |
| 17 | Yes | An `npm audit` step would block deploys over advisories in dev-only tools, so it doesn't belong in the deploy workflow. | Turn on Dependabot alerts and security updates in the repo settings (no file needed). A monthly `dependabot.yml` is optional. | XS | Low |
| 18 | Yes | This is content work, not code. | Keep as a note: the lists need a native German speaker. | - | - |
| 19 | Mostly no | The service worker downloads every file on the first visit, lazy chunks included, so lazy-loading the packs saves no download. It would only skip parsing about 240 KB at startup (a few milliseconds), and it would make `getPool` async on every page. | Drop. | L | - |
| 20 | Yes | Only `arabic-400.css` is loaded, but `text-weight-bold` is used 66 times and the CSS uses weights 600, 700 and 800, so Persian titles and buttons get a synthetic bold. `@fontsource/vazirmatn` already has `arabic-700` (22 KB woff2). | Load `arabic-700.css` alongside `arabic-400.css` in `src/i18n/languages.ts`. | XS | Medium |
| 21 | Yes, low value | About 60 distinct icons in about 90 places, some chosen at runtime. As with 19, the font is downloaded once at install. | Drop, or later as part of a switch to Quasar's SVG icon set. | M | Low |
| 22 | No, at current sizes | The largest built-in category has 38 words, and 20,000 `compareKey` calls take about 5 ms. | Drop. Look again only if the packs grow a lot. | - | - |
| 23 | No, at current sizes | Custom data and history are small, and Vue batches the writes per tick. | Drop. | - | - |
| 24 | Yes, minor | `quasar build` runs vue-tsc and ESLint again (on `src` only) after the CI steps already did. | Optional: keep the CI steps, since they also lint the tests, and set `enableBuild: false` in the checker options. | XS | Low |
| 25 | Yes | `custom-sw.ts` is only used in InjectManifest mode. `pnpm-workspace.yaml` is unused (the project has an npm lockfile). The unused mode blocks in `quasar.config.ts`, the `src-pwa/package.json` name and the overridden manifest colors are all harmless. | Remove them in one cleanup change. | XS | Low |
| 26 | Partly | A bad saved language can only come from editing storage by hand or from a language being removed later. vue-i18n then falls back to Persian, but `<html lang>` and the language toggle don't match it. Moving to the versioned format would need a migration, or users lose their settings. | Validate `language` and the booleans on load, and keep the current format. | XS | Low |
| 28 | Yes, a real bug | A custom word can be a spelling variant of a built-in word in the same category (`Apple` and `apple`, `ي` and `ی`). The game shows only one of them. Hiding it on the result screen hides only the built-in word, because `.includes` misses the variant, so the custom one stays in the game. | Use `hasWord` for `isCustom` (`removeWord` already ignores case). Optionally refuse custom words that duplicate a built-in word. | XS | Low-Medium |

### Suggested order

1. High: 7, 1.
2. Medium: 9, 20, 2, 6, 8.
3. Quick low ones: 28, 5, 11, 15, 25, 26, 24, 17.
4. Later or drop: 12, 13, 21; drop 10, 14, 19, 22, 23. Item 18 is content work.

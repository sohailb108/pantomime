# Pantomime

## Releases

Pushing to `main` deploys the app, so a request to push includes making the release: do the steps below, commit them, then push. Bump the last version number unless another version is asked for. Don't create or push git tags unless asked.

On every release:

1. Bump the version in `package.json` (and the two matching `version` fields in `package-lock.json`).
2. Add an entry at the top of `src/data/changes.json` for that version, shown once to users in the "What's new" dialog:

   ```json
   { "version": "x.y.z", "changes": { "en": ["..."], "fa": ["..."] } }
   ```

   Write 2 to 5 short, plain-language lines about what users will notice, not commit-message wording. Both languages are required and should say the same things.

If a release has no user-visible changes, still bump the version, but say so and skip the entry.

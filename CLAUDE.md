# Pantomime

## Releases

On every release:

1. Bump the version in `package.json` (and the two matching `version` fields in `package-lock.json`).
2. Add an entry at the top of `src/data/changes.json` for that version, shown once to users in the "What's new" dialog:

   ```json
   { "version": "x.y.z", "changes": { "en": ["..."], "fa": ["..."] } }
   ```

   Write 2 to 5 short, plain-language lines about what users will notice, not commit-message wording. Both languages are required and should say the same things.

If a release has no user-visible changes, say so and skip the entry.

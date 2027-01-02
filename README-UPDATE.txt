FTS SPORE v12 update

Replace these four files in the root of your existing FTS-SPORE repository:
- app.js
- collect-spore.js
- index.html
- styles.css

Keep your existing roster.json, alt-links.json, data/spore-history.json,
and .github/workflows/update-spore-history.yml. Do not delete those files.

After committing the four replacements, open GitHub Actions and manually run
the existing Spore history update workflow. The collector now stores job names
and IDs from the Stats.win response where available, reads more possible job
fields from the official Fantasia rankings response, and logs field diagnostics
if no job names are resolved.

The sidebar countdown now follows the scheduled UTC snapshots at 00:00 and
12:00 GMT+0. It also displays the live server time in GMT+0.

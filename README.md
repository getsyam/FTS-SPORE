# FTS-SPORE v4

This is a front-end update for the existing FTS-SPORE repository.

## What changed
- Clickable sorting for Rank, Character, Job, Level, Experience, Fame, Quests, Cards and Status.
- Activity rules: Active within 7 days; Semi Active from 8 through 29 days; Inactive at 30 days or more.
- Characters without a usable activity timestamp show No recent data.
- Alt accounts remain individual ranking rows and display `ALT OF [MAIN]` beneath the character name.
- Roster manager can add/remove characters and link/unlink alts.
- Export buttons create `roster.json` and `alt-links.json` for syncing changes to GitHub.
- Reads the existing `roster.json` and `data/spore-history.json`. Does not replace the collector or workflow.

## Install
Upload and replace only:
- `index.html`
- `styles.css`
- `app.js`

Also upload the included `alt-links.json` as a new root file.

Do not replace or delete your existing:
- `roster.json`
- `collect-spore.js`
- `.github/workflows/update-spore-history.yml`
- `data/spore-history.json`

## Important data limitation
FantasiaStats history supplies rank, level, fame, quests, cards and EXP changes. It does not currently provide a job field in the collector output, so the Job column displays `—` unless a job value is added to the player history data later. The dashboard does not invent job values.

Roster and alt edits are stored in this browser. To sync them to GitHub, use the export buttons in Manage Roster and upload the exported JSON files to the repository. Alt links do not remove characters from rankings.

## Status calculation
The dashboard uses the most recent available stat-change timestamp from the history record. If no usable timestamp exists, it displays `No recent data` rather than guessing.

# FTS-SPORE

A separate Spore guild tracker frontend using the FTNS-RANK visual language.

## Included in this version
- FTNS style sidebar, dark navy panels, compact typography, and blue/cyan accents.
- Overview, activity, guild rankings, and roster management views.
- Manual add/remove roster controls. Entries persist in the current browser using localStorage.
- Comparison period selector: 12h, 24h, 3d, 7d, 14d, 30d.
- Singapore clock and countdown to the next 08:00 / 20:00 SGT collection window.

## Important current limitation
This is the corrected visual and roster frontend. It does not yet fetch official rankings, detect guild membership, or store historical snapshots. The official rankings source must be checked for guild membership fields before automatic Spore roster discovery can be promised. A backend collector and persistent database are also required for scheduled snapshots and cross-device history.

## Publish on GitHub Pages
Upload `index.html`, `styles.css`, `app.js`, and `README.md` to the root of the `FTS-SPORE` repository. Keep the repository separate from FTNS-RANK.


## Spore roster and history collection

The supplied roster contains 237 unique character names in `roster.json`. The GitHub Actions workflow fetches each character's existing history from the FantasiaStats player API and writes `data/spore-history.json` twice daily at 08:00 and 20:00 Singapore time. The history periods are 12h, 24h, 7d, 30d and all time.

The initial website roster is preloaded in browser storage. At this stage, adding or removing names in the website does not update `roster.json`; edit `roster.json` in GitHub to change the scheduled collector's roster.

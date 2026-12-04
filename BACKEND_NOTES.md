# Backend notes (Apps Script)

The files in `apps-script/` are the Apps Script project. `Data.gs` (licensed Prowess data) is **not** in this repo; keep your own copy in the Apps Script editor.

`apps-script/Engine.gs` must stay an exact copy of `assets/engine.js`.

## Updating a live deployment
1. In the Apps Script editor, replace `Code.gs`, `Game.gs` and `Engine.gs` with the versions here. Leave `Data.gs` alone.
2. Run `setup()` once, or just play: the new `Audits` tab is created the first time results are written.
3. Deploy > Manage deployments > edit > New version. The /exec URL stays the same.

## Rules now in the backend
- Phases: lobby > measure > manage > **audit** > results.
- Any team that pulls a lever faces a draw: chance per test p = 1/(1+e^(-2(z-1.5))), combined 1-Π(1-p). If drawn (an "auditor query"), -20 points.
- "Report the miss": no levers, 8 target points, no draw.
- Audit round: each plan is audited by another team (seeded ring). 2 points per lever called right, 3 for the right overall call (13 max).
- The query draw uses the published models (with a 1/A term), refitted per industry; students see the classroom models only, and no z-scores while they plan.
- Maximum score: 72.

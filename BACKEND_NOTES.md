# Backend notes (Apps Script)

The pages now show each team the **chance of an investigation** for every test (`HNE.detect(z)` in `assets/engine.js`): a logistic curve centred on the flag threshold, so z = 1.5 gives 50%. Scoring on the server is unchanged: points still come from the hard flags at |z| = 1.5.

To make the chance count in the score, add a draw in the Apps Script scoring step, once per team, when the host moves to Results:

```js
// after computing the plan outcome m (zda, zcfo, zdx, zprod) for a team
var z = [m.zda, m.zcfo, m.zdx, m.zprod];
var d = HNE.detect(z);                 // same engine file, copied into Apps Script
var investigated = Math.random() < d.any;
var penalty = investigated ? 20 : 0;   // larger than the 14 target points, so a risky plan can lose
// store d.any, investigated and penalty in the Results sheet, subtract penalty from the total
```

Return `investigated` and `penalty` with the team's result so the Reveal card can show them.

Optional "report the miss" choice: let a team skip all levers and accept a fixed market penalty (for example 8 points) instead of chasing the target.

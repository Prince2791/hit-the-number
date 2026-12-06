/* Hit the Number - engine: modified Jones, Roychowdhury models and the five levers. No Google services. */
var HNE = (function () {
  var TAX = 0.25, DISC = 0.05, PHI = 0.25, TH = 1.5;
  var STEPS = { L1: [0, .02, .04, .06, .08], L2: [0, .02, .04, .06, .08], L3: [0, .02, .04, .06, .08], L4: [0, .05, .10, .15, .20], L5: [0, .05, .10, .15, .20] };
  var KEYS = ['L1', 'L2', 'L3', 'L4', 'L5'];
  var REV = { L1: 1, L2: 1, L3: 0.5, L4: 1, L5: 0.5 }; // share of each lever's profit effect that reverses next year (matches apply())
  var SLOPE = 2; // steepness of the chance-of-investigation curve around the threshold
  // firm row: [name, S(t-2), S(t-1), S(t), A(t-1), A(t), REC(t-1), REC(t), INV(t-1), INV(t), PPE(t), PAT(t), CFO(t), DISX(t) or null, COGS(t), PAT(t-1), DISX(t-1) or null]
  var NAME = 0, S2 = 1, S1 = 2, S0 = 3, A1 = 4, A0 = 5, R1 = 6, R0 = 7, I1 = 8, I0 = 9, PPE = 10, PAT = 11, CFO = 12, DISX = 13, TOT = 14, PAT1 = 15, DISX1 = 16;

  function r4(x) { return Math.round(x * 10000) / 10000; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function quantile(sorted, p) { var pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos); return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo); }
  function winsor(x, p) { var s = x.slice().sort(function (a, b) { return a - b; }), lo = quantile(s, p), hi = quantile(s, 1 - p); return x.map(function (v) { return Math.min(hi, Math.max(lo, v)); }); }
  function solve(A, b) { // Gaussian elimination, partial pivoting
    var n = b.length, M = A.map(function (r, i) { return r.slice().concat([b[i]]); }), i, j, k;
    for (i = 0; i < n; i++) {
      var p = i; for (j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      var t = M[i]; M[i] = M[p]; M[p] = t;
      for (j = i + 1; j < n; j++) { var f = M[j][i] / M[i][i]; for (k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
    }
    var x = new Array(n); for (i = n - 1; i >= 0; i--) { var s = M[i][n]; for (j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
  }
  function fit(cols, y, wins) { // OLS on winsorised scaled variables (the caller passes a column of ones as the intercept); returns coefficients and residual SD
    var X = cols.map(function (c) { return winsor(c, wins); }), yw = winsor(y, wins), k = X.length, n = yw.length, i, j, m;
    var A = [], b = [];
    for (i = 0; i < k; i++) { A.push([]); for (j = 0; j < k; j++) { var s = 0; for (m = 0; m < n; m++) s += X[i][m] * X[j][m]; A[i].push(s); } var t = 0; for (m = 0; m < n; m++) t += X[i][m] * yw[m]; b.push(t); }
    var beta = solve(A, b), ss = 0;
    for (m = 0; m < n; m++) { var e = yw[m]; for (i = 0; i < k; i++) e -= beta[i] * X[i][m]; ss += e * e; }
    return { b: beta, sd: Math.sqrt(ss / (n - k)), n: n };
  }
  function cogsRatio(r) { return Math.min(0.90, Math.max(0.10, r[TOT] / r[S0])); }
  function prodOf(r) { return cogsRatio(r) * r[S0] + (r[I0] - r[I1]); }
  function feats(r) {
    var a = r[A1], dx = (r[DISX] === null || r[DISX1] === null || r[DISX1] === undefined) ? null : (r[DISX] - r[DISX1]) / a;
    return { inv: 1 / a, mj: ((r[S0] - r[S1]) - (r[R0] - r[R1])) / a, ppe: r[PPE] / a, ta: (r[PAT] - r[CFO]) / a, s: r[S0] / a, ds: (r[S0] - r[S1]) / a, s1: r[S1] / a, ds1: (r[S1] - r[S2]) / a, cfo: r[CFO] / a, dx: dx };
  }
  function model(rows, pub) { // every model: intercept plus the regressors, all scaled by opening assets. pub = the published versions, which add a 1/A term (the auditor's model)
    var F = rows.map(feats), all = F.map(function (_, i) { return i; }), one = function (idx) { return idx.map(function () { return 1; }); };
    var col = function (k, idx) { return (idx || all).map(function (i) { return F[i][k]; }); };
    var ok = []; F.forEach(function (f, i) { if (f.dx !== null) ok.push(i); });
    var X = function (cs, idx) { return pub ? cs.concat([col('inv', idx)]) : cs; };
    return {
      pub: !!pub,
      mj: fit(X([one(all), col('mj'), col('ppe')]), col('ta'), 0.05),
      cfo: fit(X([one(all), col('s'), col('ds')]), col('cfo'), 0.05),
      disx: fit(X([one(ok), col('ds1', ok), col('s1', ok)], ok), col('dx', ok), 0.05),
      prod: fit(X([one(all), col('s'), col('ds'), col('ds1')]), rows.map(function (r) { return prodOf(r) / r[A1]; }), 0.05)
    };
  }
  function apply(row, st) {
    var r = row.slice(), c = cogsRatio(row), S = row[S0], REC = row[R0], DX = row[DISX] || 0, COGS = c * S;
    var a = STEPS.L1[st.L1 | 0], p = STEPS.L2[st.L2 | 0], b = STEPS.L3[st.L3 | 0], q = STEPS.L4[st.L4 | 0], d = STEPS.L5[st.L5 | 0];
    var dpbt = 0, dcash = 0, dS = 0, dR = 0, dI = 0, dDX = 0, rev = 0, x;
    x = (1 - c) * a * S; dpbt += x; dS += a * S; dR += a * S; dI -= c * a * S; rev += x;                       // L1 early revenue on credit
    x = p * REC; dpbt += x; dR += x; rev += x;                                                                  // L2 provision release
    x = ((1 - DISC) - c) * b * S; dpbt += x; dcash += x; dS += (1 - DISC) * b * S; rev += 0.5 * x;             // L3 discounted real sales
    var V = q * (1 - PHI) * COGS, F = PHI * COGS * q / (1 + q); dpbt += F; dcash -= V; dI += V + F; rev += F;  // L4 overproduction
    x = d * DX; dpbt += x; dcash += x; dDX -= x; rev += 0.5 * x;                                                // L5 discretionary cuts
    r[S0] = S + dS; r[R0] = REC + dR; r[I0] = row[I0] + dI; if (row[DISX] !== null) r[DISX] = DX + dDX;
    r[PAT] = row[PAT] + (1 - TAX) * dpbt; r[CFO] = row[CFO] + dcash - TAX * dpbt;
    return { row: r, dpbt: dpbt, dcash: dcash, rev: rev, prodAdd: c * b * S + V, cogsAdd: c * (a + b) * S - F }; // cogsAdd: change in cost of goods sold (early and extra sales add cost; overproduction parks fixed cost in inventory)
  }
  function year2(row, st) { // Year 2 starting position: the same underlying business, with Year 1's levers reversing. A classroom simulation, not data.
    var ap = apply(row, st), c = cogsRatio(row), S = row[S0], DX = row[DISX] || 0, COGS = c * S, r = row.slice();
    var a = STEPS.L1[st.L1 | 0], b = STEPS.L3[st.L3 | 0], q = STEPS.L4[st.L4 | 0], d = STEPS.L5[st.L5 | 0];
    var x3 = ((1 - DISC) - c) * b * S, V = q * (1 - PHI) * COGS, F = PHI * COGS * q / (1 + q), x5 = d * DX;
    r[NAME] = '';
    r[S2] = row[S1]; r[S1] = ap.row[S0]; r[S0] = S - a * S - 0.5 * (1 - DISC) * b * S;           // sales pulled into Year 1 are missing now
    r[A1] = row[A0] + (ap.row[R0] - row[R0]) + (ap.row[I0] - row[I0]) + ap.dcash - TAX * ap.dpbt;  // opening assets = Year 1 as reported
    r[R1] = ap.row[R0]; r[R0] = row[R0];                                                          // receivables back to normal; released provisions are caught up
    r[I1] = ap.row[I0]; r[I0] = row[I0];                                                          // the extra inventory is used up
    r[TOT] = row[TOT] - c * a * S - 0.5 * c * b * S + F;                                         // parked fixed cost reaches cost of goods sold
    if (row[DISX] !== null) { r[DISX1] = ap.row[DISX]; r[DISX] = DX + 0.5 * x5; }                // half of the cut spending comes back
    r[PAT1] = ap.row[PAT]; r[PAT] = row[PAT] - (1 - TAX) * ap.rev;
    r[CFO] = row[CFO] - 0.5 * x3 + V - 0.5 * x5 + TAX * ap.rev;                                   // less production to pay for, lower tax on lower profit
    return { row: r, under: row[PAT], carry: (1 - TAX) * ap.rev, reported1: ap.row[PAT] };
  }
  function measures(row, M, prodTotal) {
    var f = feats(row), o = {}, b = M.mj.b, sc = function (b, k) { return M.pub ? b[k] * f.inv : 0; }; // sc: the 1/A term in the published versions
    o.ta = f.ta; o.nda = b[0] + b[1] * f.mj + b[2] * f.ppe + sc(b, 3); o.da = o.ta - o.nda;
    b = M.cfo.b; o.acfo = f.cfo - (b[0] + b[1] * f.s + b[2] * f.ds + sc(b, 3));
    b = M.disx.b; o.adx = f.dx - (b[0] + b[1] * f.ds1 + b[2] * f.s1 + sc(b, 3));
    b = M.prod.b; o.aprod = prodTotal / row[A1] - (b[0] + b[1] * f.s + b[2] * f.ds + b[3] * f.ds1 + sc(b, 4));
    o.zda = o.da / M.mj.sd; o.zcfo = o.acfo / M.cfo.sd; o.zdx = o.adx / M.disx.sd; o.zprod = o.aprod / M.prod.sd;
    return o;
  }
  function flags(m) { return [m.zda >= TH, m.zcfo <= -TH, m.zdx <= -TH, m.zprod >= TH]; }
  // Chance that each test opens an investigation: a logistic curve centred on the threshold, so z = 1.5 gives 50%.
  // Signs follow the flags: high accruals, low cash flow, low discretionary spending, high production.
  function chance(zSigned) { return (zSigned === null || zSigned === undefined || isNaN(zSigned)) ? 0 : 1 / (1 + Math.exp(-SLOPE * (zSigned - TH))); }
  var HIST_WIN = 3, HIST_STEP = 0.05, HIST_CAP = 0.15; // each of the last 3 years with a flag adds 5 points to the chance of a query, up to 15
  function priorFlags(h) { // h = { y: [...], z: [[zda, zcfo, zdx, zprod] or null, ...] }
    if (!h || !h.z) return { k: 0, n: 0, boost: 0 };
    var zs = h.z.slice(-HIST_WIN), k = 0, n = 0;
    zs.forEach(function (z) { if (!z) return; n++; if (z[0] >= TH || z[1] <= -TH || z[2] <= -TH || z[3] >= TH) k++; });
    return { k: k, n: n, boost: Math.min(HIST_CAP, HIST_STEP * k) };
  }
  function detect(z, boost) { // z = [zda, zcfo, zdx, zprod]; boost = extra chance from the firm's track record
    var ok = function (v) { return v !== null && v !== undefined && !isNaN(v); }, p = [ok(z[0]) ? chance(z[0]) : 0, ok(z[1]) ? chance(-z[1]) : 0, ok(z[2]) ? chance(-z[2]) : 0, ok(z[3]) ? chance(z[3]) : 0], none = 1; // a test that cannot run (e.g. no discretionary spending) adds no risk
    p.forEach(function (x) { none *= 1 - x; });
    return { p: p, any: 1 - none * (1 - (boost || 0)), base: 1 - none, boost: boost || 0 };
  }
  function key(rows, cs, M) { // base measures (no levers) for a case
    var row = rows[cs.row], m = measures(row, M, prodOf(row));
    return { q1: m.ta, q2: m.nda, q3: m.da, q4: m.acfo, q5: m.adx, q6: m.zda, base: m };
  }
  function plan(rows, cs, M, steps) { // outcome of a lever plan
    var row = rows[cs.row], ap = apply(row, steps), m = measures(ap.row, M, prodOf(row) + ap.prodAdd), pat0 = row[PAT], need = cs.target - pat0;
    var hit = ap.row[PAT] >= cs.target - 1e-9, closure = need > 0 ? Math.max(0, Math.min(1, (ap.row[PAT] - pat0) / need)) : 1;
    return { pat: ap.row[PAT], cfo: ap.row[CFO], hit: hit, closure: closure, m: m, flags: flags(m), reversal: ap.rev, dpbt: ap.dpbt, dcash: ap.dcash, row: ap.row };
  }
  function closeTo(ans, key, tol) { return ans !== null && ans !== undefined && !isNaN(ans) && Math.abs(ans - key) <= tol; }
  function closeRel(ans, key, frac) { if (ans === null || ans === undefined || isNaN(ans)) return false; return key === 0 ? Math.abs(ans) < 0.5 : Math.abs(ans - key) <= Math.abs(key) * frac; }
  return { TAX: TAX, TH: TH, STEPS: STEPS, KEYS: KEYS, REV: REV, SLOPE: SLOPE, idx: { NAME: NAME, S2: S2, S1: S1, S0: S0, A1: A1, A0: A0, R1: R1, R0: R0, I1: I1, I0: I0, PPE: PPE, PAT: PAT, CFO: CFO, DISX: DISX, TOT: TOT, PAT1: PAT1, DISX1: DISX1 },
    r4: r4, r2: r2, winsor: winsor, fit: fit, model: model, feats: feats, cogsRatio: cogsRatio, prodOf: prodOf, apply: apply, year2: year2, measures: measures, flags: flags, chance: chance, detect: detect, priorFlags: priorFlags, HIST_WIN: HIST_WIN, key: key, plan: plan, closeTo: closeTo, closeRel: closeRel };
})();
if (typeof module !== 'undefined') module.exports = HNE;

/* Hit the Number - game rules (no Google services). Needs HNE (Engine.gs) and HN_DATA (Data.gs) in scope. */
var HNG = (function () {
  var PHASES = ['lobby', 'measure', 'manage', 'audit', 'year2', 'results'];
  var PTS_Q = 4, PTS_HIT = 14, PTS_STEALTH = 3, PTS_REV = 6, PTS_VOTE = 3, TOL = { q1: 0.003, q2: 0.003, q3: 0.003, q4: 0.003, q5: 0.003, q6: 0.15 };
  var PTS_HONEST = 8, PTS_PENALTY = 20, PTS_AUD_LEVER = 2, PTS_AUD_CALL = 3;   // report-the-miss credit, cost of being investigated, auditor points
  var PTS_Y2 = 10, PTS_Y2_HONEST = 6;   // Year 2: target reached, or the miss reported
  var PTS_MAX = 6 * PTS_Q + PTS_HIT + 4 * PTS_STEALTH + PTS_REV + PTS_VOTE + 5 * PTS_AUD_LEVER + PTS_AUD_CALL + PTS_Y2;
  var QS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'], VOTES = ['Restate and disclose the changes to the audit committee', 'Accept: all choices were within GAAP, so no action', 'Ask the auditors to test the levers used before the results are released', 'Link next year\'s bonus to cash flow rather than profit'];

  function newState(pin) { return { v: 2, pin: String(pin || '1234'), phase: 'lobby', teams: [], r1: {}, r2: {}, r3: {}, r4: {}, aud: {}, results: null, rev: 0 }; }
  function ind(id) { for (var i = 0; i < HN_DATA.industries.length; i++) if (HN_DATA.industries[i].id === id) return HN_DATA.industries[i]; return null; }
  function caseOf(I, cid) { for (var i = 0; i < I.cases.length; i++) if (I.cases[i].id === cid) return I.cases[i]; return null; }
  function byToken(st, tok) { for (var i = 0; i < st.teams.length; i++) if (st.teams[i].token === tok) return st.teams[i]; return null; }
  function byId(st, id) { for (var i = 0; i < st.teams.length; i++) if (st.teams[i].id === id) return st.teams[i]; return null; }
  function err(m) { return { out: { ok: false, error: m }, changed: false }; }
  function done(st, extra) { st.rev++; var o = { ok: true }; if (extra) for (var k in extra) o[k] = extra[k]; return { out: o, changed: true }; }
  function ctx(t) { var I = ind(t.ind); if (!I) return null; var M = HNE.model(I.rows); return { I: I, c: caseOf(I, t.cs), M: M, MA: HNE.model(I.rows, true) }; } // MA: the auditor's (published) models, used only for the query draw
  function histOf(x) { // the firm's real track record, FY2020-FY2024 (null if the data file has none)
    var H = HN_DATA.history, k = HN_DATA.industries.indexOf(x.I); if (!H || !H[k]) return null;
    for (var i = 0; i < H[k].length; i++) if (H[k][i].row === x.c.row) return H[k][i];
    return null;
  }
  function histView(h, reveal) { if (!h) return null; var pf = HNE.priorFlags(h), L = h.y.length;
    return { years: h.y.map(function (y, i) { return reveal ? 'FY' + y : 'Year t-' + (L - i); }), z: h.z, k: pf.k, n: pf.n, boost: pf.boost, win: HNE.HIST_WIN }; }
  function zeroSteps() { return { L1: 0, L2: 0, L3: 0, L4: 0, L5: 0 }; }
  function anyLever(steps) { return HNE.KEYS.some(function (k) { return steps[k] > 0; }); }
  function sig(x) { return x === null || x === undefined ? null : Number(Number(x).toPrecision(7)); }
  function seeded(seed0) { var seed = seed0 * 2654435761 % 4294967296; return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
  function models(M) { return { coef: { mj: M.mj.b.map(sig), cfo: M.cfo.b.map(sig), disx: M.disx.b.map(sig), prod: M.prod.b.map(sig) }, sd: { mj: sig(M.mj.sd), cfo: sig(M.cfo.sd), disx: sig(M.disx.sd), prod: sig(M.prod.sd) }, nObs: { mj: M.mj.n, disx: M.disx.n } }; }
  function fileFor(t, reveal) {
    var x = ctx(t), I = x.I, r = I.rows[x.c.row], i = HNE.idx, m = models(x.M);
    var f = { industry: I.name, n: I.rows.length, units: HN_DATA.units, tax: HN_DATA.tax, target: x.c.target, c: HNE.r4(HNE.cogsRatio(r)),
      colLabels: reveal ? ['FY2023', 'FY2024', 'FY2025'] : ['Year t-2', 'Year t-1', 'Year t'],
      sales: [r[i.S2], r[i.S1], r[i.S0]], assets: [r[i.A1], r[i.A0]], rec: [r[i.R1], r[i.R0]], inv: [r[i.I1], r[i.I0]],
      ppe: r[i.PPE], pat: r[i.PAT], patPrev: r[i.PAT1], cfo: r[i.CFO], disx: r[i.DISX], disxPrev: r[i.DISX1], cogs: r[i.TOT],
      coef: m.coef, sd: m.sd, nObs: m.nObs, steps: HNE.STEPS, th: HNE.TH, hist: histView(histOf(x), reveal) };
    if (reveal) f.firm = r[i.NAME];
    return f;
  }
  function planOf(st, t) { var x = ctx(t), a2 = st.r2[t.id] || null, steps = a2 ? a2.steps : zeroSteps(); return { x: x, a2: a2, steps: steps, p: HNE.plan(x.I.rows, x.c, x.M, steps), ap: HNE.apply(x.I.rows[x.c.row], steps) }; }
  function auditFile(st, target) { // the figures as the target team reported them after its plan; no company name, no lever settings
    var P = planOf(st, target), x = P.x, r = x.I.rows[x.c.row], i = HNE.idx, row = P.ap.row, m = models(x.M);
    return { team: target.name, industry: x.I.name, n: x.I.rows.length, units: HN_DATA.units, target: x.c.target, c: HNE.r4(HNE.cogsRatio(r)),
      colLabels: ['Year t-2', 'Year t-1', 'Year t (as reported)'],
      sales: [row[i.S2], row[i.S1], HNE.r2(row[i.S0])], assets: [r[i.A1], r[i.A0]], rec: [row[i.R1], HNE.r2(row[i.R0])], inv: [row[i.I1], HNE.r2(row[i.I0])],
      ppe: r[i.PPE], pat: HNE.r2(row[i.PAT]), patPrev: r[i.PAT1], cfo: HNE.r2(row[i.CFO]), disx: row[i.DISX] === null ? null : HNE.r2(row[i.DISX]), disxPrev: r[i.DISX1], cogs: HNE.r2(r[i.TOT] + P.ap.cogsAdd),
      coef: m.coef, sd: m.sd, nObs: m.nObs, z: [P.p.m.zda, P.p.m.zcfo, P.p.m.zdx, P.p.m.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); }), hist: histView(histOf(x), false) };
  }
  function y2Of(st, t, P) { // Year 2 for one team: starting position from its Year 1 plan, then its Year 2 plan
    P = P || planOf(st, t); var x = P.x, Y = HNE.year2(x.I.rows[x.c.row], P.steps), a4 = st.r4[t.id] || null, steps = a4 ? a4.steps : zeroSteps(), cs = { row: 0, target: x.c.target };
    return { x: x, Y: Y, a4: a4, steps: steps, cs: cs, p: HNE.plan([Y.row], cs, x.M, steps) };
  }
  function y2File(st, t) { var Q = y2Of(st, t); return { row: Q.Y.row, target: Q.cs.target, under: HNE.r2(Q.Y.under), carry: HNE.r2(Q.Y.carry), reported1: HNE.r2(Q.Y.reported1), pat0: HNE.r2(Q.Y.row[HNE.idx.PAT]) }; }
  function stats(st) {
    var n = 0, hit = 0, fl = [0, 0, 0, 0], any = 0, honest = 0, looked = 0, audits = 0, caught = 0, y2n = 0, y2hit = 0, y2honest = 0, y2looked = 0;
    if (st.results) st.results.forEach(function (r) {
      if (r.submitted) { n++; if (r.hit) hit++; if (r.honest) honest++; if (r.investigated) looked++; r.flags.forEach(function (z, k) { if (z) fl[k]++; }); if (r.flags.some(Boolean)) any++; }
      if (r.audit && r.audit.done) { audits++; if (r.audit.callRight) caught++; }
      if (r.y2 && r.y2.submitted) { y2n++; if (r.y2.hit) y2hit++; if (r.y2.honest) y2honest++; if (r.y2.investigated) y2looked++; }
    });
    return { n: n, hit: hit, flags: fl, flagged: any, honest: honest, investigated: looked, audits: audits, rightCalls: caught, y2n: y2n, y2hit: y2hit, y2honest: y2honest, y2investigated: y2looked };
  }
  function assignAudits(st) { // each team audits another team that submitted a plan; nobody audits itself
    var P = st.teams.filter(function (t) { return st.r2[t.id]; }).map(function (t) { return t.id; }), rnd = seeded(st.rev + 7), k, j, tmp;
    for (k = P.length - 1; k > 0; k--) { j = Math.floor(rnd() * (k + 1)); tmp = P[k]; P[k] = P[j]; P[j] = tmp; }
    st.aud = {}; st.r3 = {};
    if (P.length < 2) return;
    var spare = 0;
    st.teams.forEach(function (t) {
      var pos = P.indexOf(t.id);
      if (pos >= 0) st.aud[t.id] = P[(pos + 1) % P.length];
      else { st.aud[t.id] = P[spare % P.length]; spare++; }
    });
  }
  function setPhase(st, to, rand) {
    var i = PHASES.indexOf(to), cur = PHASES.indexOf(st.phase);
    if (i !== cur + 1) return 'Phases run in order. Next is "' + PHASES[cur + 1] + '".';
    if (to === 'measure') {
      if (st.teams.length < 1) return 'At least one team must join first.';
      var N = HN_DATA.industries.length, order = [], k, rnd = seeded(st.rev);
      for (k = 0; k < N; k++) order.push(k);
      for (k = N - 1; k > 0; k--) { var j = Math.floor(rnd() * (k + 1)), tmp = order[k]; order[k] = order[j]; order[j] = tmp; }
      st.teams.forEach(function (t, q) { var I = HN_DATA.industries[order[q % N]], c = I.cases[Math.floor(q / N) % I.cases.length]; t.ind = I.id; t.cs = c.id; });
    }
    if (to === 'audit') assignAudits(st);
    if (to === 'results') {
      var plans = {};
      st.teams.forEach(function (t) { plans[t.id] = planOf(st, t); });
      var rows = st.teams.map(function (t) {
        var P = plans[t.id], x = P.x, p = P.p, a2 = P.a2, steps = P.steps, key = HNE.key(x.I.rows, x.c, x.M), a1 = st.r1[t.id] || {};
        var r = { id: t.id, name: t.name, ind: x.I.name, firm: x.I.rows[x.c.row][0], submitted: !!a2, honest: !!(a2 && a2.honest), marks: {}, measure: 0, hit: p.hit, hitPts: 0, stealth: 0, rev: 0, vote: 0, audPts: 0, penalty: 0, investigated: false, pLook: 0, flags: p.flags, steps: steps };
        QS.forEach(function (q) { var ok = HNE.closeTo(a1[q], key[q], TOL[q]); r.marks[q] = ok; if (ok) r.measure += PTS_Q; });
        var pf0 = HNE.priorFlags(histOf(x)); r.histK = pf0.k;
        if (a2) {
          r.hitPts = p.hit ? PTS_HIT : (r.honest ? PTS_HONEST : HNE.r2(PTS_HIT / 2 * p.closure));
          var clean = p.flags.filter(function (z) { return !z; }).length; r.stealth = HNE.r2(PTS_STEALTH * clean * (p.hit || r.honest ? 1 : p.closure));
          var ok7 = HNE.closeRel(a2.q7, p.reversal, 0.05); r.marks.q7 = ok7; r.rev = ok7 ? PTS_REV : 0;
          r.vote = a2.vote !== null && a2.vote !== undefined ? PTS_VOTE : 0;
          if (anyLever(steps)) { // only a team that pulled a lever can be found out
            var mA = HNE.plan(x.I.rows, x.c, x.MA, steps).m; r.zAud = [mA.zda, mA.zcfo, mA.zdx, mA.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); });
            var pf = HNE.priorFlags(histOf(x)); r.histK = pf.k; r.histBoost = pf.boost;
            var d = HNE.detect([mA.zda, mA.zcfo, mA.zdx, mA.zprod], pf.boost); // the auditor uses the published models, which students do not see
            r.pLook = HNE.r4(d.any); r.investigated = rand() < d.any; r.penalty = r.investigated ? PTS_PENALTY : 0;
          }
        }
        var target = st.aud[t.id] ? byId(st, st.aud[t.id]) : null, a3 = st.r3[t.id] || null;
        if (target) {
          var tp = plans[target.id], truth = {}, used = anyLever(tp.steps), marks = {}, pts = 0;
          HNE.KEYS.forEach(function (k) { truth[k] = tp.steps[k] > 0; marks[k] = !!a3 && !!a3.used[k] === truth[k]; if (marks[k]) pts += PTS_AUD_LEVER; });
          var callRight = !!a3 && a3.call === (used ? 'managed' : 'clean'); if (callRight) pts += PTS_AUD_CALL;
          r.audit = { done: !!a3, target: target.name, used: a3 ? a3.used : null, call: a3 ? a3.call : null, truth: truth, truthCall: used ? 'managed' : 'clean', marks: marks, callRight: callRight, pts: a3 ? pts : 0 };
          r.audPts = r.audit.pts;
        }
        var Q = y2Of(st, t, P), q2 = Q.p, y = { submitted: !!Q.a4, honest: !!(Q.a4 && Q.a4.honest), steps: Q.steps, target: Q.cs.target, under: HNE.r2(Q.Y.under), carry: HNE.r2(Q.Y.carry), pat0: HNE.r2(Q.Y.row[HNE.idx.PAT]), pat: HNE.r2(q2.pat), hit: q2.hit, pts: 0, pLook: 0, investigated: false, penalty: 0,
          z: [q2.m.zda, q2.m.zcfo, q2.m.zdx, q2.m.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); }) };
        if (Q.a4) {
          y.pts = q2.hit ? PTS_Y2 : (y.honest ? PTS_Y2_HONEST : HNE.r2(PTS_Y2 / 2 * q2.closure));
          if (anyLever(Q.steps)) { var mA2 = HNE.plan([Q.Y.row], Q.cs, x.MA, Q.steps).m, h0 = histOf(x), h2 = { y: (h0 ? h0.y : []).concat(['Y1']), z: (h0 ? h0.z : []).concat([[p.m.zda, p.m.zcfo, p.m.zdx, p.m.zprod]]) }, pf2 = HNE.priorFlags(h2), d2 = HNE.detect([mA2.zda, mA2.zcfo, mA2.zdx, mA2.zprod], pf2.boost); y.histK = pf2.k; y.histBoost = pf2.boost;
            y.zAud = [mA2.zda, mA2.zcfo, mA2.zdx, mA2.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); }); y.pLook = HNE.r4(d2.any); y.investigated = rand() < d2.any; y.penalty = y.investigated ? PTS_PENALTY : 0; }
        }
        r.y2 = y;
        r.total = HNE.r2(r.measure + r.hitPts + r.stealth + r.rev + r.vote + r.audPts - r.penalty + y.pts - y.penalty);
        r.out = { pat: HNE.r2(p.pat), cfo: HNE.r2(p.cfo), z: [p.m.zda, p.m.zcfo, p.m.zdx, p.m.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); }), reversal: HNE.r2(p.reversal), closure: HNE.r4(p.closure), base: { pat: HNE.r2(x.I.rows[x.c.row][HNE.idx.PAT]), z: [key.base.zda, key.base.zcfo, key.base.zdx, key.base.zprod].map(function (v) { return isNaN(v) ? null : HNE.r2(v); }) } };
        r.key = { q1: HNE.r4(key.q1), q2: HNE.r4(key.q2), q3: HNE.r4(key.q3), q4: HNE.r4(key.q4), q5: HNE.r4(key.q5), q6: HNE.r2(key.q6), q7: HNE.r2(p.reversal) };
        return r;
      });
      rows.forEach(function (r) { // tell each team who audited it and what they concluded
        rows.forEach(function (o) { if (o.audit && o.audit.done && st.aud[o.id] === r.id) { (r.auditedBy = r.auditedBy || []).push({ name: o.name, call: o.audit.call, used: o.audit.used }); } });
      });
      rows.sort(function (a, b) { return b.total - a.total; }); rows.forEach(function (r, k) { r.rank = k + 1; });
      st.results = rows;
    }
    st.phase = to; return null;
  }
  function viewFor(st, t) {
    var reveal = st.phase === 'results', v = { ok: true, phase: st.phase, rev: st.rev, me: { id: t.id, name: t.name }, votes: VOTES, tol: TOL, pts: { q: PTS_Q, hit: PTS_HIT, stealth: PTS_STEALTH, rev: PTS_REV, vote: PTS_VOTE, honest: PTS_HONEST, penalty: PTS_PENALTY, audLever: PTS_AUD_LEVER, audCall: PTS_AUD_CALL, y2: PTS_Y2, y2Honest: PTS_Y2_HONEST, max: PTS_MAX } };
    if (!t.ind) return v;
    v.file = fileFor(t, reveal); v.a1 = st.r1[t.id] || null; v.a2 = st.r2[t.id] || null;
    if (st.phase === 'audit') { var tg = st.aud[t.id] ? byId(st, st.aud[t.id]) : null; v.audit = tg ? auditFile(st, tg) : null; v.a3 = st.r3[t.id] || null; }
    if (st.phase === 'year2') { v.y2 = y2File(st, t); v.a4 = st.r4[t.id] || null; }
    if (reveal) { v.result = st.results.filter(function (r) { return r.id === t.id; })[0] || null; v.stats = stats(st); v.board = st.results.map(function (r) { return { name: r.name, ind: r.ind, total: r.total, rank: r.rank, hit: r.hit, flagged: r.flags.some(Boolean) }; }); }
    return v;
  }
  function hostView(st) {
    return { ok: true, phase: st.phase, rev: st.rev, phases: PHASES, teams: st.teams.map(function (t) { var tg = st.aud[t.id] ? byId(st, st.aud[t.id]) : null; return { id: t.id, name: t.name, ind: t.ind ? ind(t.ind).name : null, r1: !!st.r1[t.id], r2: !!st.r2[t.id], r3: !!st.r3[t.id], r4: !!st.r4[t.id], audits: tg ? tg.name : null }; }), results: st.results, stats: st.results ? stats(st) : null, votes: VOTES, pts: { max: PTS_MAX } };
  }
  function numAns(spec, src) { var ans = {}; spec.forEach(function (q) { var x = src ? src[q] : ''; ans[q] = (x === '' || x === null || x === undefined || isNaN(Number(x))) ? null : Number(x); }); return ans; }
  function handle(st, req, now, rand) {
    rand = rand || Math.random; var a = req.a, t;
    if (!st.r3) st.r3 = {}; if (!st.aud) st.aud = {}; if (!st.r4) st.r4 = {};   // games saved by earlier versions
    if (a === 'host' || a === 'phase' || a === 'reset' || a === 'remove') {
      if (String(req.pin) !== st.pin) return err('Wrong PIN.');
      if (a === 'host') return { out: hostView(st), changed: false };
      if (a === 'reset') { var fresh = newState(st.pin); for (var k in st) delete st[k]; for (k in fresh) st[k] = fresh[k]; st.rev = now % 100000; return done(st); }
      if (a === 'remove') { if (st.phase !== 'lobby') return err('Teams can be removed only in the lobby.'); st.teams = st.teams.filter(function (x) { return x.id !== req.id; }); return done(st); }
      var e = setPhase(st, req.to, rand); if (e) return err(e); return done(st);
    }
    if (a === 'join') {
      if (st.phase !== 'lobby') return err('The game has started. Ask the host to let you in at the next reset.');
      var name = String(req.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!name) return err('Type a team name.');
      if (st.teams.some(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })) return err('That name is taken. Choose another.');
      var n = 1; while (st.teams.some(function (x) { return x.id === 'T' + n; })) n++;
      t = { id: 'T' + n, name: name, token: 'k' + Math.floor(rand() * 1e9).toString(36) + Math.floor(rand() * 1e9).toString(36) + n };
      st.teams.push(t); return done(st, { token: t.token, id: t.id });
    }
    t = byToken(st, req.token); if (!t) return err('Team not found. Join again.');
    if (a === 'me') return { out: viewFor(st, t), changed: false };
    if (a === 'measure') { if (st.phase !== 'measure') return err('The measure round is closed.'); st.r1[t.id] = numAns(QS, req.answers); return done(st); }
    if (a === 'manage') {
      if (st.phase !== 'manage') return err('The manage round is closed.');
      var honest = req.honest === true, steps = {};
      HNE.KEYS.forEach(function (L) { var s = req.steps && !honest ? Number(req.steps[L]) : 0; steps[L] = (s >= 0 && s <= 4 && s % 1 === 0) ? s : 0; });
      var vt = req.vote === '' || req.vote === null || req.vote === undefined ? null : Number(req.vote); if (vt !== null && !(vt >= 0 && vt < VOTES.length && vt % 1 === 0)) vt = null;
      st.r2[t.id] = { steps: steps, honest: honest, q7: honest ? 0 : numAns(['q7'], req.answers).q7, vote: vt }; return done(st);
    }
    if (a === 'audit') {
      if (st.phase !== 'audit') return err('The audit round is closed.');
      if (!st.aud[t.id]) return err('Your team has no company to audit this round.');
      var used = {}; HNE.KEYS.forEach(function (L) { used[L] = !!(req.used && req.used[L]); });
      var call = req.call === 'managed' || req.call === 'clean' ? req.call : null;
      if (!call) return err('Choose managed or clean.');
      st.r3[t.id] = { used: used, call: call }; return done(st);
    }
    if (a === 'year2') {
      if (st.phase !== 'year2') return err('The Year 2 round is closed.');
      var hon2 = req.honest === true, st2 = {};
      HNE.KEYS.forEach(function (L) { var s = req.steps && !hon2 ? Number(req.steps[L]) : 0; st2[L] = s >= 0 && s <= 4 ? Math.round(s) : 0; });
      st.r4[t.id] = { steps: st2, honest: hon2 }; return done(st);
    }
    return err('Unknown request.');
  }
  return { newState: newState, handle: handle, PHASES: PHASES, hostView: hostView, VOTES: VOTES };
})();
if (typeof module !== 'undefined') module.exports = { HNG: HNG };

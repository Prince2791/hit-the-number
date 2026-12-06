/* Hit the Number - Google Apps Script server. Bound to a Google Sheet.
   Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone. Run setup() once first. */
var CHUNK = 40000, CACHE_SECONDS = 21600;

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Config', 'State', 'Teams', 'Deals', 'Audits', 'Year 2', 'Results'].forEach(function (n) { if (!ss.getSheetByName(n)) ss.insertSheet(n); });
  var cfg = ss.getSheetByName('Config');
  if (!cfg.getRange('A1').getValue()) cfg.getRange('A1:B1').setValues([['PIN', "'1234"]]);
}
function doGet(e) {
  var req = { a: 'ping' };
  try { if (e && e.parameter && e.parameter.q) req = JSON.parse(e.parameter.q); } catch (x) { return reply_({ ok: false, error: 'Bad request.' }); }
  return reply_(route_(req));
}
function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return reply_({ ok: false, error: 'Bad request.' }); }
  return reply_(route_(req));
}
function reply_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function route_(req) {
  if (req.a === 'ping') return { ok: true, game: 'hit-the-number' };
  if (req.a === 'me' || req.a === 'host') return HNG.handle(load_(), req, Date.now()).out;   // reads need no lock
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (x) { return { ok: false, error: 'Busy. Try again.' }; }
  try {
    var st = load_(), r = HNG.handle(st, req, Date.now());
    if (r.changed) { save_(st); if (req.a === 'phase' && st.phase === 'results') record_(st); }
    return r.out;
  } finally { lock.releaseLock(); }
}
function pin_() {
  var v = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Config').getRange('B1').getDisplayValue();
  return String(v || '1234').replace(/^'/, '');
}
function load_() {
  var cache = CacheService.getScriptCache(), n = cache.get('hn_n'), json = null;
  if (n) {
    var keys = []; for (var i = 0; i < Number(n); i++) keys.push('hn_' + i);
    var got = cache.getAll(keys), parts = [];
    for (i = 0; i < keys.length; i++) { if (got[keys[i]] === undefined || got[keys[i]] === null) { parts = null; break; } parts.push(got[keys[i]]); }
    if (parts) json = parts.join('');
  }
  if (!json) { // cache lost: rebuild from the State tab
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('State'), last = sh.getLastRow();
    if (last > 0) json = sh.getRange(1, 1, last, 1).getDisplayValues().map(function (r) { return String(r[0]).replace(/^#/, ''); }).join('');
  }
  var st = null;
  if (json) { try { st = JSON.parse(json); } catch (x) { st = null; } }
  if (!st) st = HNG.newState(pin_());
  st.pin = pin_();
  return st;
}
function save_(st) {
  var json = JSON.stringify(st), parts = [];
  for (var i = 0; i < json.length; i += CHUNK) parts.push(json.substr(i, CHUNK));
  var cache = CacheService.getScriptCache(), map = { hn_n: String(parts.length) };
  parts.forEach(function (p, k) { map['hn_' + k] = p; });
  cache.putAll(map, CACHE_SECONDS);
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('State');
  sh.clearContents();
  sh.getRange(1, 1, parts.length, 1).setValues(parts.map(function (p) { return ['#' + p]; }));   // '#' keeps Sheets from reading a chunk as a number
}
function record_(st) { // readable record, written when results are shown
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  function write(name, rows) { var sh = ss.getSheetByName(name) || ss.insertSheet(name); sh.clearContents(); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); }
  var teams = [['Team', 'Name', 'Industry', 'Firm']];
  st.results.forEach(function (r) { teams.push([r.id, "'" + r.name, r.ind, r.firm]); });
  write('Teams', teams);
  var deals = [['Team', 'Submitted', 'Reported the miss', 'L1 early revenue', 'L2 provisions', 'L3 discounted sales', 'L4 overproduction', 'L5 cut discretionary', 'Profit after plan', 'Hit target', 'Flag: accruals', 'Flag: cash flow', 'Flag: discretionary', 'Flag: production', 'Reversal next year', 'Prior flagged years (of 3)', 'Chance of auditor query', 'Auditor query drawn', 'Penalty']];
  st.results.forEach(function (r) { deals.push([r.id, r.submitted ? 'yes' : 'no', r.honest ? 'yes' : '', r.steps.L1, r.steps.L2, r.steps.L3, r.steps.L4, r.steps.L5, r.out.pat, r.hit ? 'yes' : 'no', r.flags[0] ? 'yes' : '', r.flags[1] ? 'yes' : '', r.flags[2] ? 'yes' : '', r.flags[3] ? 'yes' : '', r.out.reversal, r.histK || 0, r.pLook || 0, r.investigated ? 'yes' : '', r.penalty || 0]); });
  write('Deals', deals);
  var audits = [['Auditor team', 'Audited team', 'Submitted', 'Call', 'Right call', 'Said L1', 'Said L2', 'Said L3', 'Said L4', 'Said L5', 'Truth L1', 'Truth L2', 'Truth L3', 'Truth L4', 'Truth L5', 'Points']];
  st.results.forEach(function (r) { var a = r.audit; if (!a) return; var u = a.used || {}, k = ['L1', 'L2', 'L3', 'L4', 'L5'];
    audits.push(["'" + r.name, "'" + a.target, a.done ? 'yes' : 'no', a.call || '', a.callRight ? 'yes' : '', ].concat(k.map(function (L) { return u[L] ? 'yes' : ''; }), k.map(function (L) { return a.truth[L] ? 'yes' : ''; }), [a.pts])); });
  if (audits.length > 1) write('Audits', audits);
  var y2 = [['Team', 'Submitted', 'Reported the miss', 'Underlying profit', 'Year 1 reversal (after tax)', 'Profit before Year 2 levers', 'L1', 'L2', 'L3', 'L4', 'L5', 'Profit after plan', 'Target', 'Hit target', 'Chance of auditor query', 'Auditor query drawn', 'Points', 'Penalty']];
  st.results.forEach(function (r) { var y = r.y2; if (!y) return; y2.push([r.id, y.submitted ? 'yes' : 'no', y.honest ? 'yes' : '', y.under, y.carry, y.pat0, y.steps.L1, y.steps.L2, y.steps.L3, y.steps.L4, y.steps.L5, y.pat, y.target, y.hit ? 'yes' : 'no', y.pLook || 0, y.investigated ? 'yes' : '', y.pts, y.penalty]); });
  if (y2.length > 1) write('Year 2', y2);
  var res = [['Rank', 'Team', 'Industry', 'Measure', 'Hit target', 'Stealth', 'Reversal', 'Vote', 'Audit', 'Penalty', 'Year 2', 'Year 2 penalty', 'Total']];
  st.results.forEach(function (r) { var y = r.y2 || {}; res.push([r.rank, "'" + r.name, r.ind, r.measure, r.hitPts, r.stealth, r.rev, r.vote, r.audPts || 0, r.penalty || 0, y.pts || 0, y.penalty || 0, r.total]); });
  write('Results', res);
}

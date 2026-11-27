/**
 * Money app ⇄ Budget Tracking sheet.
 *
 * Paste this into the Budget Tracking spreadsheet: Extensions → Apps Script.
 * 1. Run setup() once (authorise when asked). It creates your app key and
 *    shows it in a pop-up in the spreadsheet. Copy it into the app.
 * 2. Deploy → New deployment → type "Web app" → Execute as: Me,
 *    Who has access: Anyone → Deploy. Copy the Web app URL into the app.
 *
 * The app sends entries here; they land in Expenses (columns B–I), tagged in
 * column K ("App ID") so edits and deletes on the phone update the same row.
 * Nothing here contains secrets: the key lives in Script Properties.
 */

const EXPENSES = 'Expenses';
const INCOME = 'Income';
const SUMMARY = 'Monthly Summary';
const FIRST_ROW = 8;      // data starts at row 8 (Net Worth imports B8:E)
const ID_COL = 11;        // column K
const ACCOUNTS = ['RBC Chequing', 'RBC Savings', 'RBC Mastercard', 'WS Chequing',
  'WS Credit Card', 'Kaspi', 'Halyk', 'Cash', 'Other'];

function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('APP_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    props.setProperty('APP_KEY', key);
  }
  const ex = SpreadsheetApp.getActive().getSheetByName(EXPENSES);
  const h = ex.getRange(FIRST_ROW - 1, ID_COL);
  if (!h.getValue()) {
    h.setValue('App ID').setFontColor('#999999').setFontSize(9);
  }
  Logger.log('App key: ' + key);
  try {
    SpreadsheetApp.getUi().alert('Money app key', 'Copy this into the app (Settings → App key):\n\n' + key, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) { /* run from editor without UI: key is in the log */ }
}

/** Run this if the key ever leaks: makes a new one (re-enter it in the app). */
function resetKey() {
  PropertiesService.getScriptProperties().deleteProperty('APP_KEY');
  setup();
}

function doGet() {
  return ContentService.createTextOutput('Money app endpoint is running.');
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Bad request' }); }
  const key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
  if (!key || req.key !== key) return out_({ ok: false, error: 'Wrong app key' });

  const ss = SpreadsheetApp.getActive();
  const ex = ss.getSheetByName(EXPENSES);
  const res = { ok: true, results: [] };

  // Simple form for Siri Shortcuts: {key, amount, category, vendor?, account?, currency?, note?, date?}
  if (req.amount !== undefined && !req.ops) {
    req.ops = [{ op: 'upsert', e: {
      id: 's' + Date.now().toString(36), amount: req.amount, category: req.category || 'Other',
      vendor: req.vendor || '', account: req.account || '', currency: req.currency || 'CAD',
      note: req.note || '', date: req.date || Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd')
    } }];
  }

  if (req.ops && req.ops.length) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      req.ops.forEach(function (op) {
        try {
          if (op.op === 'upsert') res.results.push({ id: op.e.id, ok: true, row: upsert_(ex, op.e) });
          else if (op.op === 'delete') res.results.push({ id: op.id, ok: true, row: remove_(ex, op.id) });
          else res.results.push({ id: op.id, ok: false, error: 'Unknown op' });
        } catch (err) {
          res.results.push({ id: op.e ? op.e.id : op.id, ok: false, error: String(err.message || err) });
        }
      });
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
  if (req.meta) res.meta = meta_(ss, ex);
  return out_(res);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function lastRow_(sh) {
  const vals = sh.getRange(FIRST_ROW, 2, sh.getMaxRows() - FIRST_ROW + 1, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i][0] !== '' && vals[i][0] !== null) return FIRST_ROW + i;
  return FIRST_ROW - 1;
}

function findRow_(sh, id) {
  const last = Math.max(lastRow_(sh), FIRST_ROW);
  const ids = sh.getRange(FIRST_ROW, ID_COL, last - FIRST_ROW + 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(id)) return FIRST_ROW + i;
  return 0;
}

function parseDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) throw new Error('Bad date');
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

function upsert_(ex, e) {
  const amount = Number(e.amount);
  if (!e.id) throw new Error('Missing id');
  if (!isFinite(amount) || amount === 0) throw new Error('Bad amount');
  if (!e.category) throw new Error('Missing category');
  const cur = String(e.currency || 'CAD').toUpperCase();
  let row = findRow_(ex, e.id);
  if (!row) {
    const last = lastRow_(ex);
    row = last + 1;
    if (row > ex.getMaxRows()) ex.insertRowsAfter(ex.getMaxRows(), 50);
    if (last >= FIRST_ROW) ex.getRange(last, 2, 1, 8).copyTo(ex.getRange(row, 2, 1, 8), { formatOnly: true });
  }
  const isCad = cur === 'CAD';
  ex.getRange(row, 2, 1, 8).setValues([[
    parseDate_(e.date), String(e.vendor || '').trim(), isCad ? amount : '', e.category,
    String(e.note || '').trim(), e.account || '', cur, isCad ? '' : amount
  ]]);
  ex.getRange(row, 2).setNumberFormat('dd mmm yyyy');
  if (!isCad) ex.getRange(row, 4).setFormula('=I' + row + '*J' + row);
  ex.getRange(row, ID_COL).setValue(e.id).setFontColor('#999999').setFontSize(9);
  return row;
}

function remove_(ex, id) {
  const row = findRow_(ex, id);
  if (row) ex.deleteRow(row);
  return row; // 0 = already gone, still fine
}

function ym_(d, tz) { return Utilities.formatDate(d, tz, 'yyyy-MM'); }

function meta_(ss, ex) {
  const tz = ss.getSpreadsheetTimeZone();
  const now = new Date();
  const thisYm = ym_(now, tz);
  const prevYm = ym_(new Date(now.getFullYear(), now.getMonth() - 1, 15), tz);

  const sum = ss.getSheetByName(SUMMARY);
  const categories = sum.getRange('A4:B31').getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) { return { name: String(r[0]), target: typeof r[1] === 'number' ? r[1] : null }; });

  const last = lastRow_(ex);
  const rows = last >= FIRST_ROW ? ex.getRange(FIRST_ROW, 2, last - FIRST_ROW + 1, 6).getValues() : [];
  const spent = {}, prevSpent = {}, vend = {};
  const accounts = ACCOUNTS.slice();
  rows.forEach(function (r, i) {
    const d = r[0] instanceof Date ? r[0] : new Date(r[0]);
    const amt = Number(r[2]) || 0, cat = String(r[3] || 'Other');
    if (!isNaN(d)) {
      const ym = ym_(d, tz);
      if (ym === thisYm) spent[cat] = (spent[cat] || 0) + amt;
      else if (ym === prevYm) prevSpent[cat] = (prevSpent[cat] || 0) + amt;
    }
    const v = String(r[1] || '').trim();
    if (v && amt > 0) {
      const k = v.toLowerCase();
      const o = vend[k] || (vend[k] = { v: v, n: 0, cats: {}, accts: {}, last: i });
      o.n++; o.last = i; o.v = v;
      o.cats[cat] = (o.cats[cat] || 0) + 1;
      if (r[5]) o.accts[r[5]] = (o.accts[r[5]] || 0) + 1;
    }
    if (r[5] && accounts.indexOf(String(r[5])) < 0) accounts.push(String(r[5]));
  });
  const top = function (o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0] || ''; };
  const vendors = Object.keys(vend).map(function (k) { return vend[k]; })
    .sort(function (a, b) { return (b.n * 3 + b.last / 50) - (a.n * 3 + a.last / 50); })
    .slice(0, 250)
    .map(function (o) { return { v: o.v, c: top(o.cats), a: top(o.accts), n: o.n }; });

  let income = 0;
  const inc = ss.getSheetByName(INCOME);
  const il = lastRow_(inc);
  if (il >= FIRST_ROW) {
    inc.getRange(FIRST_ROW, 2, il - FIRST_ROW + 1, 3).getValues().forEach(function (r) {
      const d = r[0] instanceof Date ? r[0] : new Date(r[0]);
      if (!isNaN(d) && ym_(d, tz) === thisYm) income += Number(r[2]) || 0;
    });
  }

  return { month: thisYm, prevMonth: prevYm, categories: categories, spent: spent, prevSpent: prevSpent,
    income: income, vendors: vendors, accounts: accounts, updated: new Date().toISOString() };
}

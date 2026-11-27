'use strict';
// Money — quick expense logging into the Budget Tracking Google Sheet.
// Entries are kept on the phone and sent to the sheet's Apps Script when online.

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const EMOJI = {
  'Rent': '🏠', 'Utilities': '💡', 'Telecom': '📱', 'Insurance': '🛡️', 'Groceries': '🛒', 'Restaurant': '🍽️',
  'Food Delivery': '🛵', 'Coffee shops': '☕', 'Going out': '🍻', 'Public transportation': '🚇', 'Taxi': '🚕',
  'Gas': '⛽', 'Car maintenance': '🔧', 'Clothing': '👕', 'Shopping': '🛍️', 'Electronics': '💻',
  'Personal care': '🧴', 'Medical': '💊', 'Gym': '🏋️', 'Subscriptions': '🔁', 'Entertainment': '🎟️',
  'Gifts': '🎁', 'Travel': '✈️', 'Hotel': '🏨', 'Work': '💼', 'Work (reimbursed)': '🧾', 'Fees': '🏦', 'Other': '📦'
};
const SHORT = { 'Public transportation': 'Transit', 'Coffee shops': 'Coffee', 'Food Delivery': 'Delivery', 'Car maintenance': 'Car', 'Work (reimbursed)': 'Reimbursed', 'Personal care': 'Care', 'Subscriptions': 'Subs', 'Entertainment': 'Fun' };
const DEFAULT_CATS = Object.keys(EMOJI);
const DEFAULT_QUICK = ['Groceries', 'Restaurant', 'Coffee shops', 'Food Delivery', 'Going out', 'Taxi', 'Public transportation', 'Shopping'];
const DEFAULT_ACCTS = ['WS Credit Card', 'RBC Mastercard', 'WS Chequing', 'RBC Chequing', 'RBC Savings', 'Cash', 'Kaspi', 'Halyk', 'Other'];
const CURS = ['CAD', 'KZT', 'USD', 'EUR', 'GBP', 'TRY'];
const SYM = { CAD: '$', USD: 'US$', EUR: '€', GBP: '£', KZT: '₸', TRY: '₺' };
const DEC = c => (c === 'KZT' ? 0 : 2);

// ---------- storage ----------
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let S = Object.assign({ url: '', key: '', account: 'WS Credit Card', currency: 'CAD', quick: DEFAULT_QUICK }, load('money.settings', {}));
let E = load('money.entries', {});   // id -> entry
let M = load('money.meta', null);    // last data from the sheet
let syncErr = load('money.syncErr', '');
const saveS = () => store('money.settings', S);
const saveE = () => store('money.entries', E);

const configured = () => !!(S.url && S.key);
const cats = () => (M && M.categories && M.categories.length ? M.categories.map(c => c.name) : DEFAULT_CATS);
const accounts = () => { const a = (M && M.accounts) || DEFAULT_ACCTS; return [...new Set([S.account, ...a].filter(Boolean))]; };
const emo = c => EMOJI[c] || '•';

// ---------- dates & money ----------
const pad2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => iso(new Date());
const yday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return iso(d); };
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
function dayLabel(s) {
  if (s === today()) return 'Today';
  if (s === yday()) return 'Yesterday';
  const d = fromIso(s);
  return d.toLocaleDateString('en-CA', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
function money(n, cur = 'CAD', dec) {
  const d = dec ?? DEC(cur);
  const s = Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  return (n < 0 ? '−' : '') + (cur === 'KZT' ? s + ' ₸' : (SYM[cur] || cur + ' ') + s);
}
const round0 = n => money(n, 'CAD', 0);
const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-CA', { month: 'long' }); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------- toast ----------
let toastT;
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action)}</button>` : '');
  t.classList.toggle('plain', !action);
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('on'); fn(); };
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), action ? 4500 : 2200);
}

// ---------- add form ----------
const F = { amt: '', cat: '', vendor: '', date: today(), account: S.account, currency: S.currency, note: '', catAuto: false };

function resetForm() {
  Object.assign(F, { amt: '', cat: '', vendor: '', date: today(), account: S.account, currency: S.currency, note: '', catAuto: false });
  $('#vendor').value = '';
  renderAdd();
}

function renderAmt() {
  const el = $('#amt');
  el.classList.toggle('zero', !F.amt);
  $('#amt-sym').textContent = F.currency === 'KZT' ? '₸' : (SYM[F.currency] || F.currency);
  let v = F.amt || '0';
  const [i, d] = v.split('.');
  v = Number(i || 0).toLocaleString('en-CA') + (d !== undefined ? '.' + d : '');
  $('#amt-val').textContent = v;
  $('#b-save').disabled = !(parseFloat(F.amt) > 0);
  $('#b-save').textContent = parseFloat(F.amt) > 0 && F.cat ? `Save ${money(parseFloat(F.amt), F.currency)} · ${F.cat}` : 'Save';
}

function quickCats() {
  const all = cats();
  const q = (S.quick || DEFAULT_QUICK).filter(c => all.includes(c))
    .slice(0, 8);
  // If a non-quick category is picked, show it in place of the last slot so you can see it.
  if (F.cat && !q.includes(F.cat)) { if (q.length >= 8) q[7] = F.cat; else q.push(F.cat); }
  return q;
}

function renderCats() {
  const q = quickCats();
  $('#cats').innerHTML = q.map(c => `<button class="cat${F.cat === c ? ' on' : ''}" data-c="${esc(c)}"><span class="e">${emo(c)}</span><span class="n">${esc(SHORT[c] || c)}</span></button>`).join('')
    ;
}

function renderOpts() {
  $('#o-date-l').textContent = dayLabel(F.date);
  $('#o-date').classList.toggle('set', F.date !== today());
  $('#f-date').value = F.date;
  $('#f-date').max = today();
  const accts = accounts();
  $('#f-acct').innerHTML = accts.map(a => `<option${a === F.account ? ' selected' : ''}>${esc(a)}</option>`).join('');
  $('#o-acct-l').textContent = '💳 ' + (F.account || 'Account');
  $('#o-acct').classList.toggle('set', F.account !== S.account);
  $('#f-cur').innerHTML = CURS.map(c => `<option${c === F.currency ? ' selected' : ''}>${c}</option>`).join('');
  $('#o-cur-l').textContent = F.currency;
  $('#o-cur').classList.toggle('set', F.currency !== S.currency);
  $('#o-note-l').textContent = F.note ? '📝 ' + (F.note.length > 18 ? F.note.slice(0, 18) + '…' : F.note) : '+ Note';
  $('#o-note').classList.toggle('set', !!F.note);
}

function renderAddBanner() {
  const b = $('#add-banner');
  if (!configured()) b.innerHTML = `<div class="banner">Not connected to your sheet yet. Entries are kept on the phone.<button id="bn-setup">Set up</button></div>`;
  else b.innerHTML = '';
  const s = $('#bn-setup'); if (s) s.onclick = openSettings;
}

function renderAdd() { renderAmt(); renderCats(); renderOpts(); renderAddBanner(); }

function keyPress(k) {
  let a = F.amt;
  if (k === '⌫') a = a.slice(0, -1);
  else if (k === '.') { if (DEC(F.currency) && !a.includes('.')) a = (a || '0') + '.'; }
  else {
    if (a === '0') a = '';
    const [i, d] = a.split('.');
    if (d !== undefined && d.length >= DEC(F.currency)) return;
    if (d === undefined && (i || '').length >= 8) return;
    a += k;
  }
  F.amt = a;
  renderAmt();
}

function buildKeys() {
  const ks = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];
  $('#keys').innerHTML = ks.map(k => `<button class="key${k === '.' || k === '⌫' ? ' fn' : ''}" data-k="${k}">${k}</button>`).join('');
  let holdT;
  $('#keys').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) keyPress(b.dataset.k); });
  const back = $('#keys [data-k="⌫"]');
  back.addEventListener('touchstart', () => { holdT = setTimeout(() => { F.amt = ''; renderAmt(); }, 550); }, { passive: true });
  back.addEventListener('touchend', () => clearTimeout(holdT));
}

// Vendor suggestions: vendors from the sheet + ones typed in the app.
function vendorList() {
  const map = new Map();
  Object.values(E).filter(e => e.vendor && !e.del).sort((a, b) => b.updated - a.updated)
    .forEach(e => { const k = e.vendor.toLowerCase(); if (!map.has(k)) map.set(k, { v: e.vendor, c: e.category, a: e.account, n: 5 }); });
  ((M && M.vendors) || []).forEach(o => { const k = o.v.toLowerCase(); if (!map.has(k)) map.set(k, o); });
  return [...map.values()];
}
function renderSugg() {
  const q = $('#vendor').value.trim().toLowerCase();
  const box = $('#sugg');
  if (document.activeElement !== $('#vendor')) { box.hidden = true; return; }
  const list = vendorList();
  const hits = (q ? list.filter(o => o.v.toLowerCase().includes(q)).sort((a, b) => (b.v.toLowerCase().startsWith(q)) - (a.v.toLowerCase().startsWith(q))) : list).slice(0, 5);
  if (!hits.length || (hits.length === 1 && hits[0].v.toLowerCase() === q)) { box.hidden = true; return; }
  box.innerHTML = hits.map((o, i) => `<button data-i="${i}"><span>${emo(o.c)}</span><span>${esc(o.v)}</span><span class="c">${esc(o.c || '')}</span></button>`).join('');
  box.hidden = false;
  box.querySelectorAll('button').forEach(b => b.onmousedown = b.ontouchstart = ev => { ev.preventDefault(); pickVendor(hits[+b.dataset.i]); });
}
function pickVendor(o) {
  $('#vendor').value = F.vendor = o.v;
  if (o.c && (!F.cat || F.catAuto)) { F.cat = o.c; F.catAuto = true; }
  $('#vendor').blur();
  $('#sugg').hidden = true;
  renderAdd();
}

function saveEntry() {
  const amount = parseFloat(F.amt);
  if (!(amount > 0)) return;
  if (!F.cat) { const c = $('#cats'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); toast('Pick a category'); return; }
  const e = { id: uid(), date: F.date, vendor: F.vendor.trim(), amount, currency: F.currency, category: F.cat, account: F.account, note: F.note.trim(), created: Date.now(), updated: Date.now(), rev: 1, status: 'pending', everSynced: false };
  E[e.id] = e; saveE();
  resetForm();
  toast(`Saved ${money(amount, e.currency)} · ${e.category}`, 'Undo', () => { deleteEntry(e.id, true); toast('Removed'); });
  renderBadge();
  sync();
}

// ---------- notes / category / edit sheets ----------
function sheet(html, onMount) {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  const close = () => bd.remove();
  bd.addEventListener('click', e => { if (e.target === bd) close(); });
  document.body.appendChild(bd);
  bd.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  onMount && onMount(bd.querySelector('.sheet'), close);
  return close;
}

function openNote() {
  sheet(`<button class="xbtn" data-close>✕</button><h3>Note</h3>
    <input class="field" id="n-in" type="text" placeholder="e.g. lunch with team" value="${esc(F.note)}" enterkeyhint="done">
    <div class="btnrow">${F.note ? '<button class="btn secondary" id="n-clear">Clear</button>' : ''}<button class="btn" id="n-ok">Done</button></div>`, (el, close) => {
    const inp = el.querySelector('#n-in');
    setTimeout(() => inp.focus(), 50);
    const done = () => { F.note = inp.value.trim(); close(); renderOpts(); };
    el.querySelector('#n-ok').onclick = done;
    inp.onkeydown = e => { if (e.key === 'Enter') done(); };
    const c = el.querySelector('#n-clear'); if (c) c.onclick = () => { F.note = ''; close(); renderOpts(); };
  });
}

function catGrid(sel) {
  return `<div class="allcats">${cats().map(c => `<button class="cat${sel === c ? ' on' : ''}" data-c="${esc(c)}"><span class="e">${emo(c)}</span><span class="n">${esc(SHORT[c] || c)}</span></button>`).join('')}</div>`;
}
function openAllCats(cur, onPick) {
  sheet(`<button class="xbtn" data-close>✕</button><h3>Category</h3>${catGrid(cur)}`, (el, close) => {
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { close(); onPick(b.dataset.c); });
  });
}

function openEdit(id) {
  const e = E[id]; if (!e) return;
  const curOpts = CURS.map(c => `<option${c === e.currency ? ' selected' : ''}>${c}</option>`).join('');
  const acOpts = [...new Set([e.account, ...accounts()])].filter(Boolean).map(a => `<option${a === e.account ? ' selected' : ''}>${esc(a)}</option>`).join('');
  const catOpts = [...new Set([e.category, ...cats()])].map(c => `<option${c === e.category ? ' selected' : ''}>${esc(c)}</option>`).join('');
  const status = e.status === 'error' ? `<p class="help bad">Not saved to sheet: ${esc(e.err || 'error')}. Fix and save again.</p>`
    : e.status === 'pending' ? `<p class="help">Waiting to sync to your sheet.</p>` : `<p class="help ok">✓ In your sheet</p>`;
  sheet(`<button class="xbtn" data-close>✕</button><h3>Edit expense</h3>${status}
    <div class="grid2"><div><label>Amount</label><input class="field" id="e-amt" type="text" inputmode="decimal" value="${e.amount}"></div>
      <div><label>Currency</label><select class="field" id="e-cur">${curOpts}</select></div></div>
    <label>Where</label><input class="field" id="e-ven" type="text" value="${esc(e.vendor)}" autocomplete="off">
    <label>Category</label><select class="field" id="e-cat">${catOpts}</select>
    <div class="grid2"><div><label>Date</label><input class="field" id="e-date" type="date" value="${e.date}"></div>
      <div><label>Account</label><select class="field" id="e-acct">${acOpts}</select></div></div>
    <label>Note</label><input class="field" id="e-note" type="text" value="${esc(e.note)}">
    <div class="btnrow"><button class="btn danger" id="e-del">Delete</button><button class="btn" id="e-save">Save</button></div>`, (el, close) => {
    el.querySelector('#e-save').onclick = () => {
      const amount = parseFloat(String(el.querySelector('#e-amt').value).replace(/[^0-9.\-]/g, ''));
      if (!(amount > 0)) { toast('Enter an amount'); return; }
      Object.assign(e, { amount, currency: el.querySelector('#e-cur').value, vendor: el.querySelector('#e-ven').value.trim(), category: el.querySelector('#e-cat').value,
        date: el.querySelector('#e-date').value || e.date, account: el.querySelector('#e-acct').value, note: el.querySelector('#e-note').value.trim(),
        updated: Date.now(), rev: (e.rev || 1) + 1, status: 'pending', err: '' });
      saveE(); close(); renderHist(); renderBadge(); toast('Updated'); sync();
    };
    el.querySelector('#e-del').onclick = () => {
      if (!confirmInline(el.querySelector('#e-del'))) return;
      close(); deleteEntry(id); toast('Deleted');
    };
  });
}
// Two-tap delete (no browser dialogs).
function confirmInline(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; btn.textContent = 'Tap again to delete';
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Delete'; }, 3000);
  return false;
}

function deleteEntry(id) {
  const e = E[id]; if (!e) return;
  if (!e.everSynced && !syncing) delete E[id];
  else Object.assign(e, { del: true, status: 'pending', rev: (e.rev || 1) + 1, updated: Date.now() });
  saveE(); renderHist(); renderBadge(); renderMonth(); sync();
}

// ---------- sync ----------
let syncing = false, syncAgain = false;
async function api(body) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(S.url, { method: 'POST', body: JSON.stringify(Object.assign({ key: S.key }, body)), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctl.signal });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); } catch { throw new Error(/<html/i.test(txt) ? 'Script not deployed for "Anyone" access' : 'Unexpected reply'); }
    if (!j.ok) throw new Error(j.error || 'Error');
    return j;
  } finally { clearTimeout(t); }
}
const pendingList = () => Object.values(E).filter(e => e.status !== 'synced');

async function sync(opts = {}) {
  if (!configured()) return false;
  if (syncing) { syncAgain = syncAgain || true; return false; }
  // Deletes of entries that never reached the sheet are just dropped.
  Object.values(E).forEach(e => { if (e.del && !e.everSynced) delete E[e.id]; });
  const list = pendingList().filter(e => e.status !== 'error' || opts.retryErrors !== false);
  const ops = list.map(e => e.del ? { op: 'delete', id: e.id } : { op: 'upsert', e: { id: e.id, date: e.date, vendor: e.vendor, amount: e.amount, currency: e.currency, category: e.category, account: e.account, note: e.note } });
  const revs = Object.fromEntries(list.map(e => [e.id, e.rev]));
  if (!ops.length && !opts.meta) { saveE(); return true; }
  syncing = true; renderSyncState();
  let ok = false;
  try {
    const j = await api({ ops, meta: !!opts.meta || ops.length > 0 });
    (j.results || []).forEach(r => {
      const e = E[r.id]; if (!e) return;
      if (r.ok) {
        e.everSynced = true;
        if (e.rev === revs[r.id]) { if (e.del) delete E[r.id]; else { e.status = 'synced'; e.err = ''; } }
      } else if (e.rev === revs[r.id]) { e.status = 'error'; e.err = r.error; }
    });
    if (j.meta) { M = j.meta; store('money.meta', M); }
    syncErr = ''; ok = true;
  } catch (err) {
    syncErr = err.name === 'AbortError' ? 'Timed out' : (navigator.onLine === false || /fetch|network|load failed/i.test(err.message) ? 'offline' : err.message);
  } finally {
    syncing = false;
    store('money.syncErr', syncErr);
    prune(); saveE();
    renderBadge(); renderSyncState(); renderHist(); renderMonth();
    if (ok && $('#v-add').classList.contains('on')) { renderCats(); renderOpts(); }
  }
  if (syncAgain) { syncAgain = false; setTimeout(() => sync(), 300); }
  return ok;
}
// Keep ~4 months of synced history on the phone.
function prune() {
  const cut = iso(new Date(Date.now() - 120 * 864e5));
  Object.values(E).forEach(e => { if (e.status === 'synced' && e.date < cut) delete E[e.id]; });
}

function renderBadge() {
  const n = pendingList().length;
  const b = $('#badge'); b.hidden = !n; b.textContent = n;
}
function renderSyncState() { $('#b-sync').textContent = syncing ? '…' : '↻'; $('#b-refresh').textContent = syncing ? '…' : '↻'; }

// ---------- history ----------
function renderHist() {
  const el = $('#hist');
  const list = Object.values(E).filter(e => !e.del).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  const pend = pendingList();
  let top = '';
  if (!configured()) top = `<div class="banner">Not connected yet — entries stay on this phone.<button id="h-setup">Set up</button></div>`;
  else if (syncErr && syncErr !== 'offline' && pend.length) top = `<div class="banner warn">Can't reach your sheet: ${esc(syncErr)}<button id="h-retry">Retry</button></div>`;
  else if (pend.length) top = `<div class="banner">${pend.length} waiting to sync${syncErr === 'offline' ? ' — will send when you\'re online' : ''}<button id="h-retry">Sync</button></div>`;
  else if (list.length) top = `<p class="help ok" style="margin:0 4px 8px">✓ Everything is in your sheet</p>`;
  if (!list.length) { el.innerHTML = top + `<div class="empty">No expenses logged from this phone yet.<br>Tap <b>＋ Add</b> to log one.</div>`; bindHistTop(); return; }
  const groups = {};
  list.forEach(e => (groups[e.date] = groups[e.date] || []).push(e));
  el.innerHTML = top + Object.keys(groups).map(d => {
    const items = groups[d];
    const cad = items.filter(e => e.currency === 'CAD').reduce((s, e) => s + e.amount, 0);
    return `<h2><span>${esc(dayLabel(d))}</span><span>${cad ? money(cad) : ''}</span></h2><div class="list">${items.map(e => `
      <button class="item" data-id="${e.id}"><span class="e">${emo(e.category)}</span>
        <span class="grow"><div class="t">${esc(e.vendor || e.category)}</div><div class="s">${esc([e.vendor ? e.category : '', e.account, e.note].filter(Boolean).join(' · '))}</div></span>
        <span><div class="a">${money(e.amount, e.currency)}</div>${e.status === 'pending' ? '<div class="st">waiting</div>' : e.status === 'error' ? '<div class="st err">not saved</div>' : ''}</span>
      </button>`).join('')}</div>`;
  }).join('') + `<p class="help" style="text-align:center;margin-top:14px">Shows what you logged on this phone. Bank-statement rows live in the sheet.</p>`;
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => openEdit(b.dataset.id));
  bindHistTop();
}
function bindHistTop() {
  const r = $('#h-retry'); if (r) r.onclick = () => sync();
  const s = $('#h-setup'); if (s) s.onclick = openSettings;
}

// ---------- month ----------
let monthMode = 'this';
function renderMonth() {
  const el = $('#month');
  if (!configured()) { el.innerHTML = `<div class="empty">Connect the app to your Budget Tracking sheet to see this month's spending.<button class="btn" id="m-setup">Set up</button></div>`; $('#m-setup').onclick = openSettings; return; }
  if (!M) { el.innerHTML = `<div class="empty">${syncing ? 'Loading from your sheet…' : 'No data yet. Tap ↻ to load.'}</div>`; return; }
  const isThis = monthMode === 'this';
  const ym = isThis ? M.month : M.prevMonth;
  $('#month-title').textContent = monthName(ym);
  const spent = Object.assign({}, isThis ? M.spent : M.prevSpent);
  // Add CAD entries still waiting to sync, so the numbers are current.
  let waiting = 0;
  if (isThis) pendingList().forEach(e => { if (!e.everSynced && !e.del && e.currency === 'CAD' && e.date.startsWith(ym)) { spent[e.category] = (spent[e.category] || 0) + e.amount; waiting++; } });
  const targets = Object.fromEntries((M.categories || []).map(c => [c.name, c.target]));
  const total = Object.values(spent).reduce((s, v) => s + v, 0);
  const reimb = spent['Work (reimbursed)'] || 0;
  const tgt = Object.values(targets).reduce((s, v) => s + (v || 0), 0);
  const [y, m] = ym.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const dayN = isThis ? new Date().getDate() : dim;
  const pace = tgt * dayN / dim;
  const pct = tgt ? Math.min(100, total / tgt * 100) : 0;
  const cls = total > tgt ? 'over' : total > pace * 1.05 ? 'near' : '';
  const rows = Object.keys(spent).filter(c => Math.abs(spent[c]) >= 0.005).sort((a, b) => spent[b] - spent[a]);
  const unspent = (M.categories || []).filter(c => c.target && !spent[c.name]).map(c => c.name);
  el.innerHTML = `
    <div class="seg"><button data-m="this" class="${isThis ? 'on' : ''}">This month</button><button data-m="prev" class="${!isThis ? 'on' : ''}">Last month</button></div>
    <div class="card">
      <div class="muted small">Spent in ${esc(monthName(ym))}</div>
      <div class="big">${round0(total)}</div>
      ${tgt ? `<div class="bar ${cls}"><i style="width:${pct}%"></i></div>
      <div class="spread small muted"><span>Target ${round0(tgt)}</span><span>${total <= tgt ? round0(tgt - total) + ' left' : round0(total - tgt) + ' over'}</span></div>` : ''}
      ${isThis && tgt ? `<p class="help">${total <= pace ? '✓ On pace' : '⚠︎ Ahead of pace'} — by day ${dayN} you'd expect about ${round0(pace)}.</p>` : ''}
      ${isThis && M.income ? `<div class="trio"><div><span class="small muted">Income</span><b>${round0(M.income)}</b></div><div><span class="small muted">Spent</span><b>${round0(total)}</b></div><div><span class="small muted">Saved</span><b class="${M.income - total >= 0 ? 'ok' : 'bad'}">${round0(M.income - total)}</b></div></div>` : ''}
      ${reimb ? `<p class="help">Includes ${round0(reimb)} to be reimbursed by work.</p>` : ''}
    </div>
    <h2><span>By category</span><span>spent / target</span></h2>
    <div class="list">${rows.map(c => {
      const t = targets[c], v = spent[c];
      const p = t ? Math.min(100, v / t * 100) : 0;
      const k = t ? (v > t ? 'over' : v > t * dayN / dim * 1.05 ? 'near' : '') : '';
      return `<div class="crow"><div class="spread"><span>${emo(c)} ${esc(c)}</span><span style="font-variant-numeric:tabular-nums"><b>${round0(v)}</b>${t ? `<span class="muted"> / ${round0(t)}</span>` : ''}</span></div>${t ? `<div class="bar ${k}"><i style="width:${p}%"></i></div>` : ''}</div>`;
    }).join('') || '<div class="empty">Nothing spent yet.</div>'}</div>
    ${unspent.length ? `<p class="help">Nothing yet in: ${unspent.map(esc).join(', ')}.</p>` : ''}
    <p class="help">${waiting ? `Includes ${waiting} expense${waiting > 1 ? 's' : ''} waiting to sync. ` : ''}From your sheet, updated ${new Date(M.updated).toLocaleString('en-CA', { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }).replace(/\.$/, '')}. Bank items you haven't imported yet aren't included.</p>`;
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { monthMode = b.dataset.m; renderMonth(); });
}

// ---------- settings ----------
function openSettings() {
  const quick = new Set(S.quick || DEFAULT_QUICK);
  sheet(`<button class="xbtn" data-close>✕</button><h3>Settings</h3>
    <label>Script web app URL</label><input class="field" id="s-url" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(S.url)}" autocomplete="off" autocapitalize="off">
    <label>App key</label><input class="field" id="s-key" type="text" placeholder="from setup() in Apps Script" value="${esc(S.key)}" autocomplete="off" autocapitalize="off" autocorrect="off">
    <button class="btn secondary" id="s-test">Test connection</button><p class="help" id="s-res"></p>
    <div class="grid2"><div><label>Usual card</label><select class="field" id="s-acct">${accounts().map(a => `<option${a === S.account ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></div>
      <div><label>Usual currency</label><select class="field" id="s-cur">${CURS.map(c => `<option${c === S.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></div></div>
    <label>Quick categories on the Add screen (up to 8)</label>
    <div class="chips" id="s-quick">${cats().map(c => `<button class="chip${quick.has(c) ? ' on' : ''}" data-c="${esc(c)}">${emo(c)} ${esc(c)}</button>`).join('')}</div>
    <button class="btn" id="s-save">Save</button>
    <button class="btn secondary" id="s-export">Export backup (CSV)</button>
    <p class="help">Expenses go to the Expenses tab of Budget Tracking, tagged in column K so edits on the phone update the same row. Your URL and key are stored only on this phone.</p>`, (el, close) => {
    const read = () => ({ url: el.querySelector('#s-url').value.trim(), key: el.querySelector('#s-key').value.trim() });
    el.querySelectorAll('#s-quick [data-c]').forEach(b => b.onclick = () => {
      const c = b.dataset.c;
      if (quick.has(c)) quick.delete(c); else { if (quick.size >= 8) { toast('Up to 8 — remove one first'); return; } quick.add(c); }
      b.classList.toggle('on', quick.has(c));
    });
    el.querySelector('#s-test').onclick = async () => {
      const res = el.querySelector('#s-res');
      const { url, key } = read();
      if (!/^https:\/\/script\.google\.com\/.+\/exec/.test(url)) { res.innerHTML = '<span class="bad">The URL should start with https://script.google.com/ and end with /exec</span>'; return; }
      res.textContent = 'Connecting…';
      const old = { url: S.url, key: S.key };
      Object.assign(S, { url, key });
      try { const j = await api({ meta: true }); M = j.meta; store('money.meta', M); res.innerHTML = `<span class="ok">✓ Connected — found ${M.categories.length} categories and ${M.vendors.length} stores.</span>`; }
      catch (e) { res.innerHTML = `<span class="bad">✕ ${esc(e.message === 'Failed to fetch' || e.message === 'Load failed' ? 'Could not reach the script — check the URL' : e.message)}</span>`; Object.assign(S, old); }
    };
    el.querySelector('#s-save').onclick = () => {
      Object.assign(S, read(), { account: el.querySelector('#s-acct').value, currency: el.querySelector('#s-cur').value, quick: [...quick] });
      saveS(); close();
      F.account = S.account; F.currency = S.currency;
      renderAdd(); renderHist(); renderMonth(); toast('Settings saved');
      sync({ meta: true });
    };
    el.querySelector('#s-export').onclick = exportCsv;
  });
}

function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['date', 'vendor', 'amount', 'currency', 'category', 'account', 'note', 'status', 'id']]
    .concat(Object.values(E).filter(e => !e.del).sort((a, b) => a.date.localeCompare(b.date)).map(e => [e.date, e.vendor, e.amount, e.currency, e.category, e.account, e.note, e.status, e.id]));
  const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
  const file = new File([blob], `money-${today()}.csv`, { type: 'text/csv' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); }
}

// ---------- navigation & wiring ----------
function show(v) {
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'hist') renderHist();
  if (v === 'month') { renderMonth(); sync({ meta: true }); }
  window.scrollTo(0, 0);
}

function init() {
  buildKeys();
  document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => show(b.dataset.v));
  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.cat'); if (!b) return;
    F.cat = F.cat === b.dataset.c ? '' : b.dataset.c; F.catAuto = false; renderAdd();
  });
  const v = $('#vendor');
  v.addEventListener('input', () => { F.vendor = v.value; renderSugg(); });
  v.addEventListener('focus', renderSugg);
  v.addEventListener('blur', () => setTimeout(() => { $('#sugg').hidden = true; const m = vendorList().find(o => o.v.toLowerCase() === v.value.trim().toLowerCase()); if (m && m.c && (!F.cat || F.catAuto)) { F.cat = m.c; F.catAuto = true; renderAdd(); } }, 120));
  v.addEventListener('keydown', e => { if (e.key === 'Enter') v.blur(); });
  $('#f-date').addEventListener('change', e => { F.date = e.target.value || today(); if (F.date > today()) F.date = today(); renderOpts(); });
  $('#f-acct').addEventListener('change', e => { F.account = e.target.value; renderOpts(); });
  $('#f-cur').addEventListener('change', e => { F.currency = e.target.value; if (F.amt.includes('.') && !DEC(F.currency)) F.amt = F.amt.split('.')[0]; renderAdd(); });
  $('#o-note').onclick = openNote;
  $('#o-more').onclick = () => openAllCats(F.cat, c => { F.cat = c; F.catAuto = false; renderAdd(); });
  $('#b-save').onclick = saveEntry;
  $('#b-settings').onclick = openSettings;
  $('#b-sync').onclick = () => sync({ meta: true }).then(ok => ok && toast(pendingList().length ? 'Some items need fixing' : 'All synced'));
  $('#b-refresh').onclick = () => sync({ meta: true });
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (F.date < today() && !F.amt) F.date = today(); renderOpts(); sync({ meta: true }); } });
  setInterval(() => { if (pendingList().length) sync(); }, 60000);
  renderAdd(); renderBadge(); renderHist(); renderMonth();
  if (!configured() && !localStorage.getItem('money.welcomed')) { localStorage.setItem('money.welcomed', '1'); setTimeout(openSettings, 400); }
  sync({ meta: true });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();

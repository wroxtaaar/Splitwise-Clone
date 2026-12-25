// Each view returns { bar, body, fab } as HTML strings. app.js puts them on screen.
import { supported as updaterSupported } from '../updater.js';
import { supported as pushSupported, label as pushLabel } from '../push.js';
import { ME } from '../logic.js';
import * as store from '../store.js';
import * as m from '../model.js';
import { getStatus, statusText } from '../sync.js';
import { getSession } from '../auth.js';
import { isSelected, keyOf } from './selection.js';
import { esc, icon, money, dayOf, monthShort, monthLong, prettyDate, artStyle, artTile, avatarStyle, initial, cat, catTile } from './util.js';

const who = (id) => m.personName(id);
const whoLower = (id) => m.personName(id, { you: 'you' });

const iconBtn = (name, attrs, label) => `<button class="iconbtn" aria-label="${label}" ${attrs}>${icon(name)}</button>`;
const backBtn = () => iconBtn('back', 'data-act="back"', 'Back');
const bar = (left, title, right = '') => `<div class="topbar">${left}${title ? `<h1>${esc(title)}</h1>` : '<span class="spacer"></span>'}${right}</div>`;
// A small "Offline" chip shows only when the last sync failed; app.js updates it in place.
const chip = () => {
  const s = getStatus();
  const bad = s === 'offline' || s === 'error' || s === 'denied';
  return `<span class="syncchip" id="syncChip" ${bad ? '' : 'hidden'}>${esc(s === 'offline' ? 'Offline' : s === 'denied' ? 'Not allowed' : 'Sync problem')}</span>`;
};
const rootBar = (title, right = '') => `<div class="topbar"><h1 style="margin-left:12px">${esc(title)}</h1>${chip()}${right}</div>`;
const searchBtn = () => iconBtn('search', 'data-act="open" data-view="search"', 'Search');
const addFriendBtn = () => iconBtn('userPlus', 'data-act="sheet" data-sheet="friend"', 'Add friend');
const empty = (title, text) => `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;

function overallLine() {
  const o = m.overall();
  const note = o.personalLeftOut ? ' <span class="muted">(Personal group left out)</span>' : '';
  if (o.net > 0) return `Overall, you are owed <b class="pos">${money(o.net)}</b>${note}`;
  if (o.net < 0) return `Overall, you owe <b class="neg">${money(-o.net)}</b>${note}`;
  return `You are all settled up${note}`;
}

function balanceEnd(amount) {
  if (amount > 0) return `<span class="pos">owes you</span><b class="pos">${money(amount)}</b>`;
  if (amount < 0) return `<span class="neg">you owe</span><b class="neg">${money(-amount)}</b>`;
  return 'settled up';
}

function effectEnd(effect) {
  if (effect == null) return 'not involved';
  if (effect > 0) return `<span class="pos">you lent</span><b class="pos">${money(effect)}</b>`;
  if (effect < 0) return `<span class="neg">you borrowed</span><b class="neg">${money(-effect)}</b>`;
  return 'no balance';
}

/** The entry page's title: written on several lines it stays on several lines (older entries kept the lines in notes). */
function titleLines(e) {
  const own = String(e.description || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (own.length > 1) return { title: own.join('\n'), notes: e.notes === e.description ? '' : e.notes || '' };
  const notes = String(e.notes || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joined = notes.join(', ');
  if (notes.length > 1 && (e.description === joined || (e.description.endsWith('…') && joined.startsWith(e.description.slice(0, -1))))) {
    return { title: notes.join('\n'), notes: '' };
  }
  return { title: e.description, notes: e.notes || '' };
}

/** One line for lists: an imported multi-line description shows only its first line, then "…". */
export function listTitle(e) {
  const lines = String(e.notes || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (e.imported && lines.length > 1) return `${lines[0]}…`;
  return String(e.description || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(', ');
}

/** "4:19 PM" (the time the entry was added), so the list shows it without opening each entry. */
function addedClock(e) {
  const d = new Date(e.createdAt || '');
  if (!e.createdAt || Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
}

function expenseRow(e, { effect, showGroup = true, selectable = true } = {}) {
  const g = e.groupId && store.getRecord('groups', e.groupId);
  const eff = effect === undefined ? m.myEffectOn(e) : effect;
  const pick = selectable ? ` data-sel="${keyOf('expenses', e.id)}"` : ''; // long press selects, then taps tick rows
  return `<button class="row${selectable && isSelected('expenses', e.id) ? ' selected' : ''}" data-act="open" data-view="expense" data-id="${e.id}"${pick}>
    <div class="datebox">${monthShort(e.date)}<b>${dayOf(e.date)}</b></div>${catTile(e.description, 44, 26, e.category)}
    <div class="main"><div class="title">${esc(listTitle(e))}</div>
    <div class="sub">${[showGroup && g ? esc(g.name) : '', addedClock(e)].filter(Boolean).join(' · ')}</div></div>
    <div class="end">${eff === 0 && e.payer === ME && (e.splits || {})[ME] === e.amount ? `<span class="muted">you spent</span><b>${money(e.amount)}</b>` : effectEnd(eff)}</div></button>`;
}

/** Money you received is green, money you paid out is red; a payment between two other people stays plain. */
export const flowClass = (s) => (s.to === ME ? 'pos' : s.from === ME ? 'neg' : '');

function settlementRow(s, effect) {
  // Same look as Splitwise: date, a green money icon and one plain line ("A paid B ₹100.00"), nothing on the right.
  return `<button class="row payment-row${isSelected('settlements', s.id) ? ' selected' : ''}" data-act="open" data-view="settlement" data-id="${s.id}" data-sel="${keyOf('settlements', s.id)}">
    <div class="datebox">${monthShort(s.date)}<b>${dayOf(s.date)}</b></div>
    <div class="payment-icon">${icon('cash', 38)}</div>
    <div class="main"><div class="title">${who(s.from)} paid ${whoLower(s.to)} ${money(s.amount)}</div></div></button>`;
}

/** Expenses and payments, newest first, under month headings. */
function timeline(items, pairEffect = false, showGroup = true, prev = null) {
  let current = prev ? monthLong(prev.record.date) : '';
  return items
    .map((it) => {
      const month = monthLong(it.record.date);
      const head = month !== current ? `<div class="month">${month}</div>` : '';
      current = month;
      const effect = pairEffect ? it.effect : undefined;
      return head + (it.kind === 'expense' ? expenseRow(it.record, { effect, showGroup }) : settlementRow(it.record, it.effect));
    })
    .join('');
}

// ---------- paging: draw the first 50 rows, the rest only when the person scrolls down to them ----------
const PAGE = 50;
const MORE = '<div class="more" data-more><button class="btn block" data-act="load-more">Show more</button></div>';
let pending = null; // what the marker at the bottom of the page draws next
let want = 0; // rows to draw on the first pass (keeps what was already loaded across a re-render)
let shown = 0;
export const startPaging = (n = 0) => { want = n; shown = 0; pending = null; };
export const pagedCount = () => shown;
function paged(items, draw) {
  const n = Math.max(PAGE, want);
  shown = Math.min(n, items.length);
  pending = items.length > n ? { items, shown: n, draw } : null;
  return draw(items.slice(0, n), null) + (pending ? MORE : '');
}
/** HTML for the next 50 rows (plus a fresh marker if there are still more), or '' when everything is drawn. */
export function loadMore() {
  if (!pending) return '';
  const { items, draw } = pending;
  const next = items.slice(pending.shown, pending.shown + PAGE);
  const html = draw(next, items[pending.shown - 1]);
  pending.shown += next.length;
  shown = pending.shown;
  const done = pending.shown >= items.length;
  if (done) pending = null;
  return html + (done ? '' : MORE);
}

function debtLine(d) {
  if (d.from === ME) return `You owe ${esc(who(d.to))} <b class="neg">${money(d.amount)}</b>`;
  if (d.to === ME) return `${esc(who(d.from))} owes you <b class="pos">${money(d.amount)}</b>`;
  return `${esc(who(d.from))} owes ${esc(who(d.to))} <b>${money(d.amount)}</b>`;
}

// ---------- tabs ----------
export function groupsView(ui) {
  const rows = m.allGroups().map((g) => ({ g, s: m.groupSummary(g.id) }));
  const visible = rows.filter(({ s }) => !ui.hideSettled || s.lines.length);
  const loose = m.groupSummary(m.NO_GROUP);

  const row = (id, name, s, art) => {
    const head = !s.expenses.length && !s.settlements.length ? `<div class="group-line strong">no expenses</div>`
      : s.solo ? `<div class="group-line strong">you spent ${money(s.spent)}</div>`
      : s.net > 0 ? `<div class="group-line strong pos">you are owed ${money(s.net)}</div>`
      : s.net < 0 ? `<div class="group-line strong neg">you owe ${money(-s.net)}</div>`
      : `<div class="group-line strong">${s.lines.length ? 'balanced out' : 'settled up'}</div>`;
    const lines = s.lines.slice(0, 2).map((l) =>
      `<div class="group-line">${l.amount > 0 ? `${esc(who(l.id))} owes you <span class="pos">${money(l.amount)}</span>` : `you owe ${esc(who(l.id))} <span class="neg">${money(-l.amount)}</span>`}</div>`).join('');
    const more = s.lines.length > 2 ? `<div class="group-line">plus ${s.lines.length - 2} other balance${s.lines.length > 3 ? 's' : ''}</div>` : '';
    return `<button class="group-row" data-act="open" data-view="group" data-id="${id}">${art}<div class="group-info"><div class="group-name">${esc(name)}</div>${head}${lines}${more}</div></button>`;
  };

  const list = visible.map(({ g, s }) => row(g.id, g.name, s, artTile(g.id, icon(/home|ghar|house|flat|rent|room/i.test(g.name) ? 'home' : 'list', 46, 2.6)))).join('')
    + (!ui.hideSettled || loose.lines.length ? row(m.NO_GROUP, 'Non-group expenses', loose, artTile(m.NO_GROUP, '', 'loose')) : '');

  const body = `<div class="content">
    <div class="overall"><div class="grow">${overallLine()}</div>${iconBtn('filter', 'data-act="toggle-settled"', ui.hideSettled ? 'Show settled groups' : 'Hide settled groups')}</div>
    ${list || empty(rows.length ? 'All settled up' : 'No groups yet', rows.length ? 'Nothing outstanding in any group.' : 'Create a group to start splitting expenses.')}
    <button class="pill-btn" data-act="sheet" data-sheet="group">${icon('userPlus', 22)} Start a new group</button></div>`;
  return { bar: rootBar('', searchBtn() + addFriendBtn()), body, fab: true };
}

/** Per-group balances between me and one friend, e.g. "Papa owes you ₹39,239.00 for “Ghar Ka Saman”". */
function friendBreakdown(friendId) {
  const out = [];
  const add = (name, summary) => {
    const line = summary.lines.find((l) => l.id === friendId);
    if (!line || line.amount === 0) return;
    const text = line.amount > 0
      ? `${esc(who(friendId))} owes you <span class="pos">${money(line.amount)}</span>`
      : `You owe ${esc(who(friendId))} <span class="neg">${money(-line.amount)}</span>`;
    out.push(`<div class="tl">${text} for “${esc(name)}”</div>`);
  };
  m.allGroups().filter((g) => !m.isPersonalGroup(g)).forEach((g) => add(g.name, m.groupSummary(g.id)));
  add('non-group expenses', m.groupSummary(m.NO_GROUP));
  return out.join('');
}

export function friendsView(ui = {}) {
  const o = m.overall();
  const all = m.myFriends();
  const open = all.filter((f) => (o.balances[f.id] || 0) !== 0);
  const settled = all.filter((f) => (o.balances[f.id] || 0) === 0);
  const shown = ui.showSettledFriends ? all : open;
  const rowOf = (f) => `<button class="row" data-act="open" data-view="friend" data-id="${f.id}">
    <div class="avatar" style="${avatarStyle(f.id)}">${esc(initial(f.name))}</div>
    <div class="main"><div class="title">${esc(f.name)}</div></div>
    <div class="end">${balanceEnd(o.balances[f.id] || 0)}</div></button><div class="tree">${friendBreakdown(f.id)}</div>`;
  const toggle = settled.length
    ? `<div class="hint" style="text-align:center;margin-top:18px">${ui.showSettledFriends ? '' : 'Hiding friends that have been settled up over one month.'}</div>
       <button class="pill-btn" data-act="toggle-settled-friends">${ui.showSettledFriends ? 'Hide settled-up friends' : `Show ${settled.length} settled-up friend${settled.length === 1 ? '' : 's'}`}</button>`
    : '';
  const body = `<div class="content"><div class="overall"><div class="grow">${overallLine()}</div>${iconBtn('filter', 'data-act="toggle-settled-friends"', 'Show or hide settled-up friends')}</div>
    ${shown.map(rowOf).join('') || empty(all.length ? 'All settled up' : 'No friends yet', all.length ? 'Nobody owes anything.' : 'Add a friend to start sharing expenses.')}
    ${toggle}
    <button class="pill-btn" data-act="sheet" data-sheet="friend">${icon('userPlus', 22)} ${all.length ? 'Add more friends' : 'Add a friend'}</button></div>`;
  return { bar: rootBar('', searchBtn() + addFriendBtn()), body, fab: true };
}

/** "on 17 Dec 2026 at 4:19 PM" from when the entry was really added (falls back to the entry's own date). */
function addedAt(e) {
  const d = new Date(e.createdAt || e.updatedAt || '');
  if (!e.createdAt || Number.isNaN(d.getTime())) return `on ${prettyDate(e.date)}`;
  const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const clock = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const own = e.date && e.date !== `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    ? ` (dated ${prettyDate(e.date)})` : '';
  return `on ${day} at ${clock}${own}`;
}

function activityTimestamp(record) {
  const raw = record.createdAt || record.updatedAt || record.date;
  if (!raw) return prettyDate(record.date);
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return prettyDate(record.date);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  const clock = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const when = diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? `${diff} days ago` : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${when}, ${clock}`;
}

const FIELD = { description: 'Description', amount: 'Amount', date: 'Date', payer: 'Paid by', from: 'From', to: 'To', name: 'Name' };

/** "Amount ₹200.00 → ₹250.00" for one changed field of an edited record (plain text, escaped once at the end). */
function changeText(c) {
  if (c.f === 'other') return 'Other details';
  const show = (v) => (c.f === 'amount' ? money(v || 0) : ['payer', 'from', 'to'].includes(c.f) ? who(v) : c.f === 'date' ? prettyDate(v) : `“${v ?? ''}”`);
  return esc(`${FIELD[c.f] || c.f}: ${show(c.from)} → ${show(c.to)}`);
}

/** What a logged edit or delete says it was about, from the snapshots kept in the entry. */
function logSubject(r) {
  const first = r.items[0];
  const rec = first.rec;
  const gName = (id) => (id && (store.getRecord('groups', id)?.name || r.items.find((i) => i.coll === 'groups' && i.rec.id === id)?.rec.name)) || '';
  const inGroup = (id) => (gName(id) ? ` in <b>“${esc(gName(id))}”</b>` : '');
  if (r.items.length > 1 && first.coll !== 'groups' && first.coll !== 'people') return `${r.items.length} items`;
  if (first.coll === 'groups') {
    const extra = r.items.length - 1;
    return `the group <b>“${esc(rec.name)}”</b>${extra ? ` and its ${extra} expense${extra === 1 ? '' : 's'} and payments` : ''}`;
  }
  if (first.coll === 'people') return `<b>“${esc(rec.name)}”</b> from your friends`;
  if (first.coll === 'settlements') return `a payment from <b>${esc(who(rec.from))}</b> to <b>${esc(whoLower(rec.to))}</b>${inGroup(rec.groupId)}`;
  return `<b>“${esc(listTitle(rec))}”</b>${inGroup(rec.groupId)}`;
}

export function activityView() {
  const logRow = ({ record: r }) => {
    const verb = r.kind === 'delete' ? 'deleted' : 'edited';
    const first = r.items[0];
    const detail = r.kind === 'edit'
      ? (r.note || []).map(changeText).join(' · ')
      : first.coll === 'expenses' || first.coll === 'settlements'
        ? (r.items.length === 1 ? money(first.rec.amount) : '')
        : '';
    const action = r.undone
      ? `<span class="activity-undone">Undone${r.undoneBy && r.undoneBy !== r.by ? ' by ' + esc(who(r.undoneBy)) : ''}</span>`
      : `<button class="activity-undo" data-act="undo-activity" data-id="${r.id}">Undo</button>`;
    return `<div class="activity-row activity-log${r.undone ? ' undone' : ''}">
      <div class="activity-symbol">${icon(r.kind === 'delete' ? 'trash' : 'edit', 25)}</div>
      <div class="activity-main">
        <div class="activity-title">${esc(who(r.by))} ${verb} ${logSubject(r)}.</div>
        ${detail ? `<div class="activity-balance">${detail}</div>` : ''}
        <div class="activity-time">${activityTimestamp({ createdAt: r.at })}</div>
      </div>
      ${action}
    </div>`;
  };
  const activityRow = ({ kind, record: r }) => {
    if (kind === 'log') return logRow({ record: r });
    if (kind === 'settlement') {
      return `<button class="activity-row activity-payment" data-act="open" data-view="settlement" data-id="${r.id}">
        <div class="activity-symbol">${icon('swap', 27)}</div>
        <div class="activity-main"><div class="activity-title">${esc(who(r.from))} paid ${esc(whoLower(r.to))}</div><div class="activity-time">${activityTimestamp(r)}</div></div>
        <div class="activity-amount ${flowClass(r)}">${money(r.amount)}</div>
      </button>`;
    }
    const g = r.groupId && store.getRecord('groups', r.groupId);
    const eff = m.myEffectOn(r);
    const line = eff == null ? 'You are not involved' : eff > 0 ? `You get back ${money(eff)}` : `You owe ${money(-eff)}`;
    const actor = r.createdBy || r.payer;
    const action = 'added'; // later edits have their own entries, with an Undo
    return `<button class="activity-row" data-act="open" data-view="expense" data-id="${r.id}">
      <span class="activity-art">${catTile(r.description, 42, 26, r.category)}
        <span class="activity-avatar ${actor === ME ? 'activity-me' : ''}" style="${actor === ME ? '' : avatarStyle(actor)}">${actor === ME ? '' : esc(initial(who(actor)))}</span>
      </span>
      <span class="activity-main">
        <span class="activity-title">${esc(who(actor))} ${action} <b>“${esc(listTitle(r))}”</b>${g ? ' in <b>“' + esc(g.name) + '”</b>' : ''}.</span>
        <span class="activity-balance ${eff > 0 ? 'pos' : eff < 0 ? 'neg' : ''}">${line}</span>
        <span class="activity-time">${activityTimestamp(r)}</span>
      </span>
    </button>`;
  };
  const rows = paged(m.activityFeed(), (chunk) => chunk.map(activityRow).join(''));
  return { bar: rootBar('', searchBtn()), body: `<div class="content activity-content"><h2 class="activity-heading">Recent activity</h2>${rows || empty('No activity yet', 'Add an expense to get started.')}</div>`, fab: true };
}

export function accountView() {
  const st = store.getState();
  const me = store.getRecord('people', ME);
  const status = getStatus();
  const email = getSession()?.user?.email || '';
  const theme = (v, text) => `<button class="${st.settings.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${text}</button>`;
  const body = `<div class="content">
    <div class="card"><h3>Profile</h3>
      <form id="profileForm"><div class="field"><label for="meName">Your name (the other person sees this)</label><input class="input" id="meName" value="${esc(me?.name || '')}" maxlength="40"></div>
      <div class="field"><label for="currency">Currency symbol</label><input class="input" id="currency" value="${esc(st.settings.currency)}" maxlength="4"></div>
      <button class="btn solid">Save</button></form></div>
    <div class="card"><h3>Appearance</h3><div class="seg">${theme('system', 'System')}${theme('light', 'Light')}${theme('dark', 'Dark')}</div></div>
    <div class="card"><h3>Sync</h3>
      <div class="hint" style="margin:0 0 10px"><span class="status-dot ${status}" id="syncDot"></span><span id="syncStatus">${esc(statusText(status))}</span></div>
      <div class="kv"><span class="muted">Signed in as</span><span>${esc(email)}</span></div>
      <div class="btn-row"><button type="button" class="btn solid" data-act="sync-now">Sync now</button><button type="button" class="btn danger" data-act="sign-out">Sign out</button></div>
      <small class="note">Changes sync automatically on every device you are signed in on, and are kept on this phone when you are offline.</small></div>
    ${pushSupported() ? `<div class="card"><h3>Notifications</h3><div class="hint" style="margin:0 0 10px" id="pushStatus">${esc(pushLabel())}</div><div class="btn-row"><button type="button" class="btn" data-act="enable-push">Turn on / check</button></div></div>` : ''}
    ${updaterSupported() ? `<div class="card"><h3>App updates</h3><div class="hint" style="margin:0 0 10px" id="updateStatus">Checked when you open the app and every few minutes. A yellow Update button appears at the top when a new version is ready.</div><div class="btn-row"><button type="button" class="btn" data-act="check-update">Check for update</button></div></div>` : ''}
    <div class="card"><h3>Backup</h3><div class="btn-row"><button class="btn" data-act="export">Export JSON</button><button class="btn" data-act="import">Restore JSON</button></div>
      <input type="file" id="importFile" accept="application/json" hidden></div>
    <div class="card"><h3>Import history</h3><div class="hint" style="margin:0 0 10px">Bring in a group exported from Splitwise (one CSV file per group).</div>
      <div class="btn-row"><button class="btn" data-act="import-csv">Import Splitwise CSV</button></div>
      <input type="file" id="importCsv" accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel" multiple hidden></div>
  </div>`;
  return { bar: rootBar('Account'), body, fab: false };
}

// ---------- details ----------
export function groupView(id) {
  const real = id !== m.NO_GROUP ? store.getRecord('groups', id) : null;
  if (id !== m.NO_GROUP && !real) return null;
  const s = m.groupSummary(id);
  const items = [
    ...s.expenses.map((record) => ({ kind: 'expense', record })),
    ...s.settlements.map((record) => ({ kind: 'settlement', record, effect: record.to === ME ? -record.amount : record.from === ME ? record.amount : 0 })),
  ].sort(m.byRecent);
  const sum = s.solo ? `<div>${items.length ? `You spent <b>${money(s.spent)}</b>` : 'No expenses yet'}</div>` : s.debts.length ? s.debts.map((d) => `<div>${debtLine(d)}</div>`).join('') : `<div class="muted">${items.length ? 'You are all settled up' : 'No expenses yet'}</div>`;
  const n = real ? real.members.length : 0;
  const banner = `<header class="banner" style="${real ? artStyle(id) : 'background:linear-gradient(135deg,#1ec2a0 50%,#8a58d0 50%)'}">
    <div class="banner-top"><button class="circ" data-act="back" aria-label="Back">${icon('back', 22)}</button>${real ? `<button class="circ" data-act="sheet" data-sheet="group" data-id="${id}" aria-label="Group settings">${icon('gear', 20)}</button>` : ''}</div>
    <h1>${esc(real ? real.name : 'Non-group expenses')}</h1>
    ${real ? `<button class="chip" data-act="sheet" data-sheet="members" data-id="${id}" aria-label="View ${n} group members">${icon('users', 18)} <span>${n} ${n === 1 ? 'person' : 'people'}</span></button>` : ''}
  </header>`;
  const body = `${banner}
    <div class="sumline">${sum}</div>
    <div class="pills" aria-label="Group actions">
      <button data-act="sheet" data-sheet="settle" data-group="${id}">Settle up</button>
      ${real ? `<button data-act="sheet" data-sheet="members" data-id="${id}">${icon('users', 16)} People</button>` : ''}
      <button data-act="share-group">Share</button>
    </div>
    <div class="content group-expenses">${paged(items, (chunk, prev) => timeline(chunk, false, false, prev))}${items.length ? '' : empty('Nothing here yet', 'Tap Add expense to add the first one.')}
    ${real ? `<div class="btn-row" style="margin-top:18px"><button class="btn danger block" data-act="delete-group" data-id="${id}">Delete group</button></div>` : ''}</div>`;
  return { bar: '', body, fab: true };
}

export function friendView(id) {
  const f = store.getRecord('people', id);
  if (!f) return null;
  const { items, balance } = m.friendLedger(id);
  const headline = balance > 0 ? `${esc(f.name)} owes you <span class="pos">${money(balance)}</span>` : balance < 0 ? `You owe ${esc(f.name)} <span class="neg">${money(-balance)}</span>` : 'You are all settled up';
  const body = `<div class="content">
    <div class="row" style="border:0;padding-top:4px"><div class="avatar" style="${avatarStyle(id)};width:64px;height:64px;flex-basis:64px;font-size:26px">${esc(initial(f.name))}</div>
      <div class="main"><div style="font-size:20px;font-weight:600">${esc(f.name)}</div></div></div>
    <div class="summary"><div class="big">${headline}</div></div>
    <div class="pills" style="padding-left:0"><button data-act="sheet" data-sheet="settle" data-friend="${id}">Settle up</button></div>
    ${paged(items, (chunk, prev) => timeline(chunk, true, true, prev))}${items.length ? '' : empty('No shared expenses', `You and ${f.name} haven’t shared anything yet.`)}</div>`;
  const editBtn = f.isUser ? '' : iconBtn('edit', `data-act="sheet" data-sheet="friend" data-id="${id}"`, 'Edit friend');
  return { bar: bar(backBtn(), '', editBtn), body, fab: true };
}

export function expenseView(id) {
  const e = store.getRecord('expenses', id);
  if (!e || !m.canSeeExpense(e)) return null;
  const shown = titleLines(e);
  const c = cat(e.description, e.category);
  const own = (e.splits || {})[e.payer] || 0;
  const avatar = (pid) => (pid === ME ? '<div class="avatar mepie"></div>' : `<div class="avatar" style="${avatarStyle(pid)}">${esc(initial(who(pid)))}</div>`);
  const others = Object.entries(e.splits || {}).filter(([pid, owed]) => pid !== e.payer && owed > 0)
    .map(([pid, owed]) => `<div class="tl">${esc(who(pid))} owes ${money(owed)}</div>`).join('');
  const body = `<div class="xhead" style="background:${c.bg}"><div class="xbar"><button class="iconbtn" data-act="back" aria-label="Back">${icon('back')}</button><span class="spacer"></span>
      <button class="iconbtn" data-act="delete-expense" data-id="${id}" aria-label="Delete">${icon('trash')}</button><button class="iconbtn" data-act="sheet" data-sheet="expense" data-id="${id}" aria-label="Edit">${icon('edit')}</button></div>
      <div class="xicon">${icon(c.icon, 54)}</div></div>
    <div class="xt"><div class="xtitle" style="white-space:pre-line">${esc(shown.title)}</div><div class="xamt">${money(e.amount)}</div>
      <div class="xmeta">Added${e.createdBy ? ' by ' + (e.createdBy === ME ? 'you' : esc(who(e.createdBy))) : ''} ${addedAt(e)}${(e.groupId && store.getRecord('groups', e.groupId)) ? ' · ' + esc(store.getRecord('groups', e.groupId).name) : ''}</div></div>
    <div class="payer">${avatar(e.payer)}<div>${esc(who(e.payer))} paid ${money(e.amount)}</div></div>
    <div class="tree"><div class="tl">${esc(who(e.payer))} paid ${money(e.amount)}${own > 0 ? ` and ${e.payer === ME ? 'owe' : 'owes'} ${money(own)}` : ''}</div>${others}</div>
    ${shown.notes ? `<div class="xnotes">${esc(shown.notes).replace(/\n/g, '<br>')}</div>` : ''}`;
  return { bar: '', body, fab: false };
}

export function settlementView(id) {
  const s = store.getRecord('settlements', id);
  if (!s) return null;
  const g = s.groupId && store.getRecord('groups', s.groupId);
  const body = `<div class="content"><div class="summary"><div class="big">${esc(who(s.from))} paid ${esc(whoLower(s.to))}</div>
    <div class="${flowClass(s)}" style="font-size:24px;font-weight:600;margin-top:6px">${money(s.amount)}</div><div class="sub muted">${prettyDate(s.date)}${g ? ' · ' + esc(g.name) : ''}</div>
    ${s.note ? `<div class="sub" style="margin-top:8px">${esc(s.note)}</div>` : ''}</div>
    <div class="btn-row"><button class="btn danger" data-act="delete-settlement" data-id="${id}">Delete payment</button></div></div>`;
  return { bar: bar(backBtn(), 'Payment'), body, fab: false };
}

export function searchView() {
  return { bar: bar(backBtn(), '', ''), body: `<div class="content"><input class="input" id="searchBox" placeholder="Search groups, friends, expenses" autocomplete="off"><div id="searchResults"></div></div>`, fab: false };
}

export function searchResults(query) {
  const q = query.trim().toLowerCase();
  if (!q) return '';
  const g = m.allGroups().filter((x) => x.name.toLowerCase().includes(q)).map((x) => `<button class="row" data-act="open" data-view="group" data-id="${x.id}"><div class="art small" style="${artStyle(x.id)}">${icon('users', 22)}</div><div class="main"><div class="title">${esc(x.name)}</div></div></button>`);
  const f = m.myFriends().filter((x) => x.name.toLowerCase().includes(q)).map((x) => `<button class="row" data-act="open" data-view="friend" data-id="${x.id}"><div class="avatar" style="${avatarStyle(x.id)}">${esc(initial(x.name))}</div><div class="main"><div class="title">${esc(x.name)}</div></div></button>`);
  const e = m.visibleExpenses().filter((x) => x.description.toLowerCase().includes(q) || (x.notes || '').toLowerCase().includes(q)).sort(m.byRecent).slice(0, 30).map((x) => expenseRow(x, { selectable: false }));
  const section = (t, a) => (a.length ? `<div class="section-title">${t}</div>${a.join('')}` : '');
  return section('Groups', g) + section('Friends', f) + section('Expenses', e) || empty('No matches', 'Try a different word.');
}

// ---------- sign-in and setup screens (full page, no tab bar) ----------
const authShell = (inner) => `<div class="auth"><div class="auth-logo"><svg width="56" height="56" viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#1ca585"/><path d="M148 176h216M148 336h216" stroke="#fff" stroke-width="40" stroke-linecap="round"/><path d="M200 256h112" stroke="#fff" stroke-width="40" stroke-linecap="round" opacity=".55"/></svg></div>${inner}</div>`;

export function loginScreen({ needServer = false, error = '', email = '', url = '', key = '' } = {}) {
  return authShell(`<h1>Expense</h1><p class="muted">Sign in to see your shared expenses.</p>
    <form id="loginForm" novalidate>
      ${needServer ? `<div class="field"><label for="a_url">Supabase project URL</label><input class="input" id="a_url" type="url" placeholder="https://xxxx.supabase.co" value="${esc(url)}" autocomplete="off" autocapitalize="off"></div>
      <div class="field"><label for="a_key">Anon public key</label><input class="input" id="a_key" placeholder="eyJ…" value="${esc(key)}" autocomplete="off" autocapitalize="off"></div>` : ''}
      <div class="field"><label for="a_email">Email</label><input class="input" id="a_email" type="email" value="${esc(email)}" autocomplete="username" autocapitalize="off"></div>
      <div class="field"><label for="a_pw">Password</label><input class="input" id="a_pw" type="password" autocomplete="current-password"></div>
      <div class="hint bad" id="authError" ${error ? '' : 'hidden'}>${esc(error)}</div>
      <button class="btn solid block" id="loginBtn">Sign in</button>
    </form>`);
}

export function splashScreen(message, { retry = false } = {}) {
  return authShell(`<p class="muted" id="splashMsg">${esc(message)}</p>${retry ? '<div class="btn-row" style="justify-content:center"><button class="btn solid" data-act="retry-boot">Try again</button><button class="btn" data-act="sign-out">Sign out</button></div>' : ''}`);
}

export function nameScreen() {
  return authShell(`<h1>What’s your name?</h1><p class="muted">The other person will see this on their phone, for example “Wasiq paid ₹500”.</p>
    <form id="nameForm" novalidate><div class="field"><label for="nameBox">Your name</label><input class="input" id="nameBox" maxlength="40" autocomplete="off"></div>
    <button class="btn solid block">Continue</button></form>`);
}

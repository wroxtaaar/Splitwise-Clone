import { ME, setMe, formatMoney } from './logic.js';
import * as store from './store.js';
import * as auth from './auth.js';
import * as sync from './sync.js';
import * as notif from './push.js';
import * as updater from './updater.js';
import * as views from './ui/views.js';
import { openSheet, sheetOpen, closeSheets, closeTopSheet } from './ui/sheets.js';
import { parseSplitwise } from './importer.js';
import { icon, toast, confirmDialog } from './ui/util.js';
import * as sel from './ui/selection.js';

// mode: which full-screen state the app is in. Only 'app' shows the tabs and lists.
const ui = { tab: 'groups', nav: [], hideSettled: false, mode: 'splash' };
const root = document.getElementById('app');
const TABS = [['groups', 'Groups', 'users'], ['friends', 'Friends', 'user'], ['activity', 'Activity', 'activity'], ['account', 'Account', 'account']];
const ROOT_VIEWS = { groups: views.groupsView, friends: views.friendsView, activity: views.activityView, account: views.accountView };
const DETAIL_VIEWS = { group: views.groupView, friend: views.friendView, expense: views.expenseView, settlement: views.settlementView, search: views.searchView };

function screen() {
  const top = ui.nav[ui.nav.length - 1];
  return top ? DETAIL_VIEWS[top.view]?.(top.id) : ROOT_VIEWS[ui.tab](ui);
}

let lastKey = '';
let lastDepth = 0;
let lastTab = '';
const memory = new Map(); // page -> where it was scrolled to and how many rows were loaded, for coming back to it
let queued = false;
export function render() {
  if (ui.mode !== 'app') return;
  const key = ui.tab + '/' + ui.nav.map((n) => n.view + n.id).join('/');
  if (key !== lastKey) sel.clear(); // leaving a page drops what was ticked on it
  sel.prune((coll, id) => Boolean(store.getRecord(coll, id)));
  if (key !== lastKey && lastKey) memory.set(lastKey, { y: window.scrollY, rows: views.pagedCount() }); // leaving: remember the spot
  const back = key !== lastKey && ui.nav.length < lastDepth && ui.tab === lastTab && memory.has(key); // Back to a page we left
  const kept = back ? memory.get(key) : null;
  const y = key === lastKey ? window.scrollY : kept ? kept.y : 0;
  views.startPaging(key === lastKey ? views.pagedCount() : kept ? kept.rows : 0); // a re-render keeps the rows already loaded
  let s = screen();
  let missing = false;
  if (!s) {
    missing = true;
    s = { bar: `<div class="topbar"><button class="iconbtn" data-act="back" aria-label="Back">${icon('back')}</button></div>`, body: '<div class="content"><div class="empty"><b>Not found</b>This item no longer exists.</div></div>' };
  }
  const cur = ui.nav.at(-1);
  // like Splitwise, the tab bar stays visible inside a group or a friend's page
  const tabs = cur && cur.view !== 'group' && cur.view !== 'friend' ? '' : `<nav class="tabs">${TABS.map(([id, label, ic]) => `<button class="tab ${ui.tab === id ? 'active' : ''}" data-act="tab" data-tab="${id}">${icon(ic)}<span>${label}</span></button>`).join('')}</nav>`;
  const ctx = cur?.view === 'group' ? ` data-group="${cur.id}"` : cur?.view === 'friend' ? ` data-friend="${cur.id}"` : '';
  const fab = s.fab && !sel.selected.size ? `<button class="fab" data-act="sheet" data-sheet="expense"${ctx}>${icon('receipt', 24)} Add expense</button>` : '';
  const selbar = sel.selected.size
    ? `<div class="selbar" role="toolbar" aria-label="Selected items"><span class="count">${sel.countText(sel.selected.size)}</span><button class="btn danger" data-act="sel-delete">Delete</button><button class="btn" data-act="sel-cancel">Cancel</button></div>`
    : '';
  // A newer build is waiting: a yellow "Update" pill at the top of every page, only while there is one.
  const updatePill = ui.update
    ? `<button class="update-pill" data-act="install-update" aria-label="Install the new version"${updating ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM12,20c-4.42,0 -8,-3.58 -8,-8s3.58,-8 8,-8 8,3.58 8,8 -3.58,8 -8,8zM11,16h2v-4h3l-4,-4 -4,4h3z"/></svg>${updating ? 'Updating…' : 'Update'}</button>`
    : '';
  root.innerHTML = s.bar + s.body + fab + selbar + updatePill + tabs;
  window.scrollTo(0, y);
  lastKey = key;
  lastDepth = ui.nav.length;
  lastTab = ui.tab;
  watchMore();
  if (ui.nav.at(-1)?.view === 'search') bindSearch();
  if (missing) history.back(); // the item was deleted (here or on another device): leave its page
}

// Long lists draw 50 rows; the next 50 are added just before you reach the end.
let moreWatcher = null;
function loadMoreRows() {
  const marker = root.querySelector('[data-more]');
  if (!marker) return;
  marker.insertAdjacentHTML('beforebegin', views.loadMore());
  marker.remove();
  watchMore();
}
function watchMore() {
  moreWatcher?.disconnect();
  const marker = root.querySelector('[data-more]');
  if (!marker || !('IntersectionObserver' in window)) return;
  moreWatcher = new IntersectionObserver((entries) => { if (entries.some((en) => en.isIntersecting)) loadMoreRows(); }, { rootMargin: '700px 0px' });
  moreWatcher.observe(marker);
}

// Changes arriving from the other phone must not wipe what you are typing: wait until you stop.
const typing = () => root.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
function scheduleRender(source) {
  if (queued) return;
  queued = true;
  requestAnimationFrame(function run() {
    if (source === 'remote' && typing()) { setTimeout(() => requestAnimationFrame(run), 1000); return; }
    queued = false;
    render();
  });
}

function bindSearch() {
  const box = document.getElementById('searchBox');
  const out = document.getElementById('searchResults');
  box.addEventListener('input', () => { out.innerHTML = views.searchResults(box.value); });
  box.focus();
}

function push(view) {
  ui.nav.push(view);
  history.pushState({ d: ui.nav.length }, '');
  render();
}

// ---- history: the Android back button / browser back walks up the view stack ----
history.replaceState({ d: -1 }, '');
history.pushState({ d: 0 }, '');
window.addEventListener('popstate', (e) => {
  if (ui.mode !== 'app') return;
  if (sheetOpen()) { // back closes the top sheet and stays on the same view
    closeTopSheet();
    history.pushState({ d: ui.nav.length }, '');
    return;
  }
  if (sel.selected.size) { // back cancels a selection and stays on the same page
    sel.clear();
    history.pushState({ d: ui.nav.length }, '');
    render();
    return;
  }
  const d = e.state?.d ?? 0;
  if (d < 0) {
    // At the root of a tab. Friends / Activity / Account: Back goes Home (Groups) first; only Back on Home leaves the app.
    if (ui.tab !== 'groups') {
      ui.tab = 'groups';
      history.pushState({ d: 0 }, '');
      render();
      window.scrollTo(0, 0);
      return;
    }
    history.back();
    return;
  }
  ui.nav.length = Math.min(ui.nav.length, d);
  render();
});

// ---- Android hardware/gesture Back (native app): handled directly, no reliance on WebView history ----
(function nativeBack() {
  const App = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.App : null;
  if (!App?.addListener) return;
  App.addListener('backButton', () => {
    if (ui.mode !== 'app') { App.exitApp(); return; }
    if (sheetOpen()) { closeTopSheet(); return; }
    if (sel.selected.size) { sel.clear(); render(); return; }
    if (ui.nav.length) { ui.nav.pop(); render(); return; }
    if (ui.tab !== 'groups') { ui.tab = 'groups'; render(); window.scrollTo(0, 0); return; }
    App.exitApp();
  });
})();

// ---- theme ----
function applyTheme() {
  const t = store.getState().settings.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

// ---- full-screen states ----
function showLogin(error = '', email = '') {
  ui.mode = 'login';
  closeSheets();
  root.innerHTML = views.loginScreen({ needServer: !auth.configured(), error, email, ...auth.server() });
  window.scrollTo(0, 0);
}
function showSplash(message, retry = false) {
  ui.mode = 'splash';
  root.innerHTML = views.splashScreen(message, { retry });
}
function showName() {
  ui.mode = 'name';
  root.innerHTML = views.nameScreen();
  document.getElementById('nameBox').focus();
}
function showApp() {
  ui.mode = 'app';
  ui.tab = 'groups';
  ui.nav = [];
  lastKey = '';
  render();
}

/** Signed in: load this user's data, sync, and show the app. */
async function enter(session) {
  setMe(session.user.id);
  store.init(session.user.id);
  applyTheme();
  if (store.getRecord('people', ME)) showApp(); // returning device: show cached data at once
  else showSplash('Setting up…');
  await sync.start();
  if (ui.mode === 'login') return; // the session was rejected while syncing
  if (!store.getRecord('people', ME)) {
    // First time on this phone and no name yet: only ask once we know the server doesn't already have one.
    if (sync.getStatus() !== 'connected') { showSplash(sync.statusText() || 'Could not reach the server.', true); return; }
    showName();
    return;
  }
  if (ui.mode !== 'app') showApp();
  startPush();
  runUpdate(false);
  startUpdatePolling();
}

let updating = false;
let lastUpdateCheck = 0;

/**
 * Looks for a newer build. It never installs by itself: a newer build only makes the Update pill appear
 * (tapping it installs, see installUpdate). `manual` also says what it found, from Account -> App updates.
 */
async function runUpdate(manual) {
  if (!updater.supported() || updating) return;
  lastUpdateCheck = Date.now();
  const say = (t) => { const el = document.getElementById('updateStatus'); if (el) el.textContent = t; if (manual) toast(t); };
  try {
    const info = await updater.check();
    const was = Boolean(ui.update);
    ui.update = info.newer ? info : null;
    if (Boolean(ui.update) !== was && ui.mode === 'app') render();
    say(info.newer ? 'A new version is ready: tap Update at the top.' : `Up to date (build ${info.installed}).`);
  } catch (e) {
    if (manual) say(updater.explain(e));
  }
}

/** The Update pill was tapped: download, check and install the build found by runUpdate. */
async function installUpdate() {
  if (!ui.update || updating) return;
  updating = true;
  render();
  toast(`Updating to build ${ui.update.latest}… the app will restart.`);
  try {
    await updater.install(ui.update);
    setTimeout(() => { updating = false; render(); }, 30000); // normally the app is replaced before this; allow a retry if not
  } catch (e) {
    updating = false;
    render();
    toast(updater.explain(e));
  }
}

// Check when the app is opened, every couple of minutes while it is open, and when it comes back to the front.
let updatePolling = false;
function startUpdatePolling() {
  if (updatePolling || !updater.supported()) return;
  updatePolling = true;
  setInterval(() => { if (document.visibilityState === 'visible') runUpdate(false); }, 2 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > 60 * 1000) runUpdate(false);
  });
}

function startPush() {
  notif.start({
    onOpen: () => { // tapped a notification: show what's new
      if (ui.mode !== 'app') return;
      const depth = ui.nav.length;
      ui.tab = 'activity';
      ui.nav = [];
      render();
      if (depth) history.go(-depth);
      sync.syncNow();
    },
    onForeground: (n) => { toast(n.title || 'New activity'); sync.syncNow(); },
  });
}

function leaveToLogin(message) {
  sync.stop();
  auth.signOut();
  showLogin(message || '');
}
sync.onAuthLost(() => leaveToLogin('Your session expired. Please sign in again.'));

// ---- actions ----
// ---- select several rows: long press ticks a row, then taps tick or untick others ----
let pressTimer = null;
let pressStart = null;
let suppressClick = false;
const LONG_PRESS_MS = 450;
const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };

document.addEventListener('pointerdown', (e) => {
  const row = ui.mode === 'app' ? e.target.closest?.('[data-sel]') : null;
  if (!row) return;
  pressStart = { x: e.clientX, y: e.clientY };
  cancelPress();
  pressTimer = setTimeout(() => {
    pressTimer = null;
    const [coll, id] = sel.splitKey(row.dataset.sel);
    sel.select(coll, id);
    suppressClick = true; // the finger lifting after a long press must not also open the row
    navigator.vibrate?.(15);
    render();
  }, LONG_PRESS_MS);
}, { passive: true });
document.addEventListener('pointermove', (e) => {
  if (pressTimer && pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) cancelPress(); // scrolling
}, { passive: true });
document.addEventListener('pointerup', () => { cancelPress(); setTimeout(() => { suppressClick = false; }, 120); });
document.addEventListener('pointercancel', cancelPress);
document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-sel]')) e.preventDefault(); });

document.addEventListener('click', async (e) => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
  const row = e.target.closest('[data-sel]');
  if (row && sel.selected.size) { // selecting: a tap ticks or unticks the row instead of opening it
    const [coll, id] = sel.splitKey(row.dataset.sel);
    sel.toggle(coll, id);
    render();
    return;
  }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const d = t.dataset;
  switch (d.act) {
    case 'tab': { // leave any group/friend page, and unwind its history entries so Back still behaves
      const depth = ui.nav.length;
      ui.tab = d.tab;
      ui.nav = [];
      render();
      window.scrollTo(0, 0);
      if (depth) history.go(-depth);
      break;
    }
    case 'open': push({ view: d.view, id: d.id }); break;
    case 'back': history.back(); break;
    case 'load-more': loadMoreRows(); break;
    case 'sheet': openSheet(d.sheet, { id: d.id, groupId: d.group, friendId: d.friend }); break;
    case 'toggle-settled-friends': ui.showSettledFriends = !ui.showSettledFriends; render(); break;
    case 'toggle-settled': ui.hideSettled = !ui.hideSettled; toast(ui.hideSettled ? 'Hiding settled groups' : 'Showing all groups'); render(); break;
    case 'theme': store.setSettings({ theme: d.v }); break;
    case 'sel-cancel': sel.clear(); render(); break;
    case 'sel-delete': {
      const n = sel.selected.size;
      if (n && await confirmDialog(sel.confirmText(n))) {
        store.removeMany([...sel.selected].map(sel.splitKey));
        sel.clear();
        render();
        toast(sel.doneText(n) + '. Undo it in Activity');
      }
      break;
    }
    case 'delete-expense':
      if (await confirmDialog('Delete this expense?')) { store.removeRecord('expenses', d.id); toast('Expense deleted. Undo it in Activity'); }
      break;
    case 'share-group':
      await shareGroupImage();
      break;
    case 'delete-group':
      if (await confirmDialog('Delete this group and all of its expenses and payments?')) {
        store.removeGroup(d.id);
        toast('Group deleted. Undo it in Activity');
      }
      break;
    case 'delete-settlement':
      if (await confirmDialog('Delete this payment?')) { store.removeRecord('settlements', d.id); toast('Payment deleted. Undo it in Activity'); }
      break;
    case 'undo-activity': {
      const entry = store.getRecord('activity', d.id);
      if (entry && store.undoActivity(d.id)) toast(entry.kind === 'delete' ? 'Restored' : 'Change undone');
      break;
    }
    case 'sync-now':
      toast('Syncing…');
      await sync.syncNow();
      toast(sync.statusText());
      break;
    case 'enable-push': startPush(); break;
    case 'check-update': runUpdate(true); break;
    case 'install-update': installUpdate(); break;
    case 'sign-out':
      if (ui.mode !== 'app' || await confirmDialog('Sign out of this phone? Your data stays safe on the server.', 'Sign out')) { await notif.stop(); leaveToLogin(); }
      break;
    case 'retry-boot': { const s = auth.getSession(); if (s) { showSplash('Setting up…'); enter(s); } else showLogin(); break; }
    case 'export': exportBackup(); break;
    case 'import': document.getElementById('importFile').click(); break;
    case 'import-csv': document.getElementById('importCsv').click(); break;
  }
});

const friendly = (err) => (err instanceof TypeError ? 'Can’t reach the server. Check your connection and the project URL.' : err.message || 'Something went wrong');

document.addEventListener('submit', async (e) => {
  const id = e.target.id;
  if (id === 'profileForm') {
    e.preventDefault();
    const name = document.getElementById('meName').value.trim() || 'Me';
    const currency = document.getElementById('currency').value.trim() || '₹';
    store.setSettings({ currency });
    store.put('people', { id: ME, name, isUser: true });
    toast('Saved');
  } else if (id === 'loginForm') {
    e.preventDefault();
    const email = document.getElementById('a_email').value.trim();
    const password = document.getElementById('a_pw').value;
    const btn = document.getElementById('loginBtn');
    try {
      if (!auth.configured()) {
        auth.setServer(document.getElementById('a_url')?.value, document.getElementById('a_key')?.value);
        if (!auth.configured()) throw new Error('Enter the project URL (https://…) and the anon key from Supabase → Project Settings → API.');
      }
      if (!email || !password) throw new Error('Enter your email and password.');
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      await enter(await auth.signIn(email, password));
    } catch (err) {
      showLogin(friendly(err), email);
    }
  } else if (id === 'nameForm') {
    e.preventDefault();
    const name = document.getElementById('nameBox').value.trim();
    if (!name) { document.getElementById('nameBox').focus(); return; }
    store.put('people', { id: ME, name, isUser: true });
    showApp();
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'importCsv') {
    const files = [...e.target.files];
    e.target.value = '';
    const queue = [];
    for (const file of files) {
      try { queue.push({ fileName: file.name, parsed: parseSplitwise(await file.text()) }); }
      catch (err) { toast(`${file.name}: ${err.message}`); }
    }
    if (queue.length) openSheet('import', { queue });
    return;
  }
  if (e.target.id !== 'importFile') return;
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!(await confirmDialog('Replace everything on this device with this backup?', 'Restore'))) return;
    store.importBackup(data, ME);
    toast('Backup restored');
  } catch { toast('That file is not a valid backup'); }
});

/** A picture of the open group page (who owes what, newest entries first) to send on WhatsApp. */
async function shareGroupImage() {
  const q = (sel, root = document) => root.querySelector(sel);
  const title = q('.banner h1')?.textContent.trim() || 'Group';
  const summary = [...document.querySelectorAll('.sumline > div')].map((el) => ({ text: el.textContent.trim(), color: getComputedStyle(q('.pos, .neg', el) || el).color }));
  const lines = [];
  for (const el of document.querySelectorAll('.group-expenses > .month, .group-expenses > .row')) {
    if (lines.length >= 40) break;
    if (el.classList.contains('month')) { lines.push({ month: el.textContent.trim() }); continue; }
    const end = q('.end', el);
    lines.push({
      date: q('.datebox', el)?.innerText.replace(/\s+/g, ' ').trim() || '',
      title: q('.title', el)?.textContent.trim() || '',
      sub: q('.sub', el)?.textContent.trim() || '',
      end: end?.innerText.replace(/\s+/g, ' ').trim() || '',
      color: end ? getComputedStyle(q('b', end) || end).color : '#000',
    });
  }
  const W = 720, pad = 28, rowH = 74, headH = 70 + summary.length * 44 + 20;
  const H = headH + lines.reduce((n, l) => n + (l.month ? 46 : rowH), 0) + pad;
  const scale = 2, canvas = document.createElement('canvas');
  canvas.width = W * scale; canvas.height = H * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  const font = (w, px) => { c.font = `${w} ${px}px system-ui, -apple-system, Roboto, sans-serif`; };
  const fit = (text, max) => { let t = text; while (t.length > 3 && c.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : t.trimEnd() + '…'; };
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#1ec2a0'; c.fillRect(0, 0, W, 64);
  c.fillStyle = '#fff'; font(700, 26); c.textBaseline = 'middle'; c.fillText(title, pad, 33);
  let y = 64 + 12;
  for (const s of summary) { c.fillStyle = s.color; font(600, 24); c.fillText(fit(s.text, W - 2 * pad), pad, y + 22); y += 44; }
  y += 8;
  for (const l of lines) {
    if (l.month) { c.fillStyle = '#6b7280'; font(600, 18); c.fillText(l.month, pad, y + 28); y += 46; continue; }
    c.fillStyle = '#374151'; font(600, 16); c.fillText(l.date, pad, y + rowH / 2);
    c.fillStyle = '#111827'; font(600, 21); c.fillText(fit(l.title, 380), pad + 70, y + 26);
    c.fillStyle = '#6b7280'; font(400, 15); c.fillText(fit(l.sub, 380), pad + 70, y + 52);
    c.fillStyle = l.color; font(700, 20); c.textAlign = 'right'; c.fillText(fit(l.end, 230), W - pad, y + rowH / 2); c.textAlign = 'left';
    c.strokeStyle = '#e5e7eb'; c.beginPath(); c.moveTo(pad, y + rowH - 1); c.lineTo(W - pad, y + rowH - 1); c.stroke();
    y += rowH;
  }
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const file = new File([blob], `${title.replace(/\W+/g, '-')}.png`, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  } catch (err) { if (err.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Picture saved');
}

async function exportBackup() {
  const json = JSON.stringify({ app: 'splits', version: 3, exportedAt: new Date().toISOString(), ...store.snapshot() }, null, 2);
  const file = new File([json], `expenses-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  } catch (err) { if (err.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup downloaded');
}

// ---- boot ----
store.subscribe((source) => {
  if (source === 'settings') applyTheme();
  scheduleRender(source);
});
notif.onState((s) => {
  const el = document.getElementById('pushStatus');
  if (el) el.textContent = notif.label(s);
});
sync.onStatus((s) => {
  // update in place: re-rendering would wipe whatever is being typed
  const label = document.getElementById('syncStatus');
  if (label) label.textContent = sync.statusText(s);
  const dot = document.getElementById('syncDot');
  if (dot) dot.className = `status-dot ${s}`;
  const chip = document.getElementById('syncChip');
  if (chip) {
    const bad = s === 'offline' || s === 'error' || s === 'denied';
    chip.hidden = !bad;
    chip.textContent = s === 'offline' ? 'Offline' : s === 'denied' ? 'Not allowed' : 'Sync problem';
  }
});

applyTheme();
const session = auth.getSession();
if (auth.configured() && session) enter(session);
else showLogin();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

// Handy for debugging in the browser console.
window.__app = { ui, store, sync, auth, notif, formatMoney };

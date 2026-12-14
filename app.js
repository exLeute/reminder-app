import { isoDate, parseIso, addDays, addMonths, monthGrid, nextMonday, nextOccurrence, groupUpcoming, expiredDone, bucket, between, placeOrder, addMissingOrders, peaksOf, spaceOf, tick, progress } from './logic.js';
import * as db from './db.js';
import { strings } from './i18n.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uuid = () => crypto.randomUUID();
const svg = (d, sw = 2) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>', 2.4),
  next: svg('<path d="M9 5l7 7-7 7"/>', 2.4),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 2.4),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  settings: svg('<path d="M4 6h9M19 6h1M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="16" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 2.4).replace(/width="20" height="20"/, 'width="28" height="28"'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  wave: svg('<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>', 2.2),
  clock: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', 2.2),
  repeat: svg('<path d="M4 12a6 6 0 0 1 6-6h9l-3-3M20 12a6 6 0 0 1-6 6H5l3 3"/>', 2.2),
  cal: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>', 2.2),
  check: svg('<path d="M5 12l5 5 9-10"/>', 2.8),
  list: svg('<circle cx="5.5" cy="7" r="2"/><circle cx="5.5" cy="17" r="2"/><path d="M11 7h9M11 17h9"/>', 2.2),
  add: svg('<path d="M12 6v12M6 12h12"/>', 2.4),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  xfill: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="var(--bg)" stroke-width="2.2" stroke-linecap="round"/></svg>',
  play: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>',
};

/* ---------- settings & i18n ---------- */
const defaults = { theme: 'system', lang: 'en', dict: navigator.language?.startsWith('uk') ? 'uk-UA' : 'en-US', keep: 30 };
let S = { ...defaults, ...JSON.parse(localStorage.getItem('settings') || '{}') };
const saveSettings = () => localStorage.setItem('settings', JSON.stringify(S));
// Workspaces live in settings. The two defaults keep name null so they follow the app language until renamed.
const COLORS = ['indigo', 'teal', 'orange', 'pink', 'blue', 'green'];
if (!Array.isArray(S.spaces) || !S.spaces.length) S.spaces = [{ id: 'work', name: null, color: 'indigo' }, { id: 'personal', name: null, color: 'teal' }];
const cur = () => S.spaces.find((s) => s.id === S.space) || S.spaces[0];
const inSpace = (r) => spaceOf(r, S.spaces) === cur().id;
const t = (k, v = {}) => (strings[S.lang][k] ?? strings.en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]);
const locale = () => (S.lang === 'uk' ? 'uk-UA' : 'en-GB');
const fmt = (iso, opts) => new Intl.DateTimeFormat(locale(), opts).format(parseIso(iso));
const today = () => isoDate(new Date());
const nowHM = () => new Date().toTimeString().slice(0, 5);
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const spaceName = (s) => s.name || t(s.id === 'personal' ? 'spacePersonal' : 'spaceWork');
const BACKUP_NUDGE_DAYS = 30;

function dayLabel(iso) {
  const td = today();
  if (iso === td) return t('today');
  if (iso === addDays(td, 1)) return t('tomorrow');
  if (iso === addDays(td, -1)) return t('yesterday');
  return fmt(iso, { weekday: 'short', day: 'numeric', month: 'short', ...(iso.slice(0, 4) !== td.slice(0, 4) && { year: 'numeric' }) });
}

function applyStatic() {
  const root = document.documentElement;
  root.lang = S.lang;
  if (S.theme === 'system') delete root.dataset.theme; else root.dataset.theme = S.theme;
  root.dataset.accent = cur().color; // each workspace has its own accent colour
  document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
  document.querySelectorAll('[data-days]').forEach((el) => (el.textContent = t('days', { n: el.dataset.days })));
  document.querySelectorAll('.seg[data-key] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(S[b.parentElement.dataset.key]))));
  const now = new Date();
  $('#today-label').innerHTML = `${esc(new Intl.DateTimeFormat(locale(), { weekday: 'long' }).format(now))} <span>${esc(new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(now))}</span>`;
  syncBars();
}

// Android colours its status bar from theme-color: keep it equal to whatever screen is on top.
function syncBars() {
  const top = [screens.editor, screens.settings].find((el) => !el.hidden) || $('#list');
  let c = getComputedStyle(top).backgroundColor;
  if ($('#sheet-root').firstChild) { // a dialog's 40% black scrim is up: dim the status bar the same way
    const [r, g, b] = c.match(/\d+/g).map(Number);
    c = `rgb(${Math.round(r * 0.6)}, ${Math.round(g * 0.6)}, ${Math.round(b * 0.6)})`;
  }
  $('meta[name=theme-color]').content = c;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyStatic);

const PRIO = ['', 'low', 'medium', 'high'];
// Priority is one coloured dot: green = low, amber = medium, red = high.
const pdot = (p, label) => `<span class="pdot" data-p="${p || 0}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}></span>`;

/* ---------- data ---------- */
let items = [];
async function save(r) {
  await db.put(r);
  const copy = structuredClone(r);
  const i = items.findIndex((x) => x.id === r.id);
  if (i < 0) items.push(copy); else items[i] = copy;
}
async function remove(id) {
  await db.del(id);
  items = items.filter((r) => r.id !== id);
}
// Reminders saved before manual ordering get an order that keeps how they were sorted.
async function load() {
  items = await db.all();
  const changed = addMissingOrders(items);
  if (changed.length) await db.putMany(changed);
}
// The other open reminders listed in the same section as r.
const sectionOf = (r) => {
  const td = today(), k = bucket(r, td), sp = spaceOf(r, S.spaces);
  return items.filter((x) => !x.doneAt && x.id !== r.id && bucket(x, td) === k && spaceOf(x, S.spaces) === sp);
};
async function purge() {
  for (const r of expiredDone(items, S.keep, Date.now())) await remove(r.id);
}

/* ---------- list ---------- */
let tab = 'up';
const listEl = $('#items');
const searchEl = $('#search');
const words = () => searchEl.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
const escRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function highlight(text) {
  const ws = words();
  if (!ws.length) return esc(text);
  return text.split(new RegExp(`(${ws.map(escRe).join('|')})`, 'gi')).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

const openLists = new Set(); // reminders whose checklist is folded open in the list
function rowHtml(r) {
  const td = today();
  const [dn, tot] = progress(r.checklist);
  const ws = words();
  const open = tot && (openLists.has(r.id) || (ws.length && r.checklist.some((c) => ws.some((w) => c.text.toLowerCase().includes(w)))));
  const when = `${esc(dayLabel(r.date))}${r.time ? `, ${r.time}` : ''}`;
  const meta = [];
  if (r.doneAt || r.date < td) meta.push(`<span class="${r.doneAt ? '' : 'late'}">${when}</span>`);
  else if (r.time) meta.push(`<span class="${r.date === td && r.time < nowHM() ? 'late' : ''}">${I.clock}${r.time}</span>`);
  else meta.push(`<span>${esc(t('anyTime'))}</span>`);
  if (tot) meta.push(`<button class="ckn${dn === tot ? ' full' : ''}" data-act="ck" aria-expanded="${!!open}" aria-label="${esc(t('checklist'))} ${dn}/${tot}">${I.list}${dn}/${tot}</button>`);
  if (r.audio.length) meta.push(`<span class="vn">${I.wave}${fmtDur(r.audio.reduce((s, a) => s + a.duration, 0))}</span>`);
  if (r.repeat !== 'none') meta.push(`<span>${I.repeat}${esc(t(r.repeat))}</span>`);
  const action = t(r.doneAt ? 'restore' : 'done');
  return `<div class="row-wrap${r.doneAt ? ' done' : ''}" data-id="${esc(r.id)}">
<div class="swipe-bg" aria-hidden="true"><span class="act-del">${I.trash}${esc(t('delete'))}</span><span class="act-done">${I.check}${esc(action)}</span></div>
<div class="row"><button class="check${r.doneAt ? ' on' : ''}" aria-label="${esc(t(r.doneAt ? 'restore' : 'markDone'))}"><span>${r.doneAt ? I.check : ''}</span></button>
<div class="body"><p class="title">${highlight(r.text.trim() || t(tot ? 'checklist' : 'voiceNote'))}</p><p class="meta">${meta.join('')}</p>${open ? `<div class="ck-list">${r.checklist.map((c) =>
  `<button class="ck-li${c.done ? ' done' : ''}" data-ck="${esc(c.id)}" aria-pressed="${c.done}"><span class="ck-box">${I.check}</span><span>${highlight(c.text)}</span></button>`).join('')}</div>` : ''}</div>${r.priority ? pdot(r.priority, `${t('priority')}: ${t(PRIO[r.priority])}`) : ''}</div></div>`;
}

const section = (title, cls, list) =>
  `${title ? `<h2 class="group-title ${cls}">${esc(title)}</h2>` : ''}<div class="card ${cls}">${list.map(rowHtml).join('')}</div>`;

function groupTitle(key) {
  if (['overdue', 'today', 'tomorrow'].includes(key)) return t(key);
  return fmt(key, { weekday: 'long', day: 'numeric', month: 'short' });
}

function backupNudge() {
  const last = Number(localStorage.lastBackup || 0);
  const first = Math.min(...items.map((r) => r.createdAt));
  const since = Math.max(last, first); // don't nag on day one
  if (!items.length || Date.now() - since < BACKUP_NUDGE_DAYS * 864e5) return '';
  return `<div class="card nudge"><p>${esc(t('nudge', { d: last ? new Date(last).toLocaleDateString(locale()) : t('never') }))}</p><button class="primary" data-act="backup">${esc(t('backupNow'))}</button></div>`;
}

const upGroups = (list) => groupUpcoming(list, today()).map((g) => section(groupTitle(g.key), g.key === 'overdue' ? 'overdue' : '', g.items)).join('');

function render() {
  renderSpaces();
  const ws = words();
  const hay = (r) => [r.text, ...(r.checklist || []).map((c) => c.text)].join('\n').toLowerCase();
  const match = (r) => ws.every((w) => hay(r).includes(w));
  const mine = items.filter(inSpace);
  const up = mine.filter((r) => !r.doneAt);
  const done = mine.filter((r) => r.doneAt).sort((a, b) => b.doneAt - a.doneAt);
  $('#count-up').textContent = up.length || '';
  $('#count-done').textContent = done.length || '';
  $('#tab-up').setAttribute('aria-selected', String(tab === 'up'));
  $('#tab-done').setAttribute('aria-selected', String(tab === 'done'));
  $('#tabs').dataset.tab = tab;
  $('#search-clear').hidden = !ws.length;
  $('#list').classList.toggle('searching', ws.length > 0);
  let html = '';
  if (ws.length) { // search covers both tabs
    const u = up.filter(match), d = done.filter(match);
    $('#results').textContent = t('results', { n: u.length + d.length });
    html = upGroups(u) + (d.length ? section(t('done'), '', d) : '');
  } else if (tab === 'up') {
    html = upGroups(up);
  } else if (done.length) {
    html = `<p class="hint">${esc(S.keep ? t('keptFor', { n: S.keep }) : t('keptForever'))}</p>${section(null, '', done)}`;
  }
  $('#results').hidden = !ws.length;
  listEl.innerHTML = (ws.length ? '' : backupNudge()) + (html || `<p class="empty">${esc(t(ws.length ? 'noMatches' : tab === 'up' ? 'emptyUp' : 'emptyDone'))}</p>`);
  listEl.dispatchEvent(new Event('scroll')); // refresh the "more below" fade
}

// before: the reminder as it was before the tap that finished it (undo goes back to that).
async function toggleDone(id, before) {
  const r = items.find((x) => x.id === id);
  if (!r) return;
  if (r.doneAt) {
    await save({ ...r, doneAt: null });
    return render();
  }
  const prev = before || structuredClone(r);
  const nd = nextOccurrence(r.date, r.repeat, today());
  const next = nd && { ...prev, id: uuid(), date: nd, createdAt: Date.now() };
  if (next?.checklist) next.checklist = next.checklist.map((c) => ({ ...c, done: false })); // a repeating list starts fresh
  if (next) { next.order = placeOrder(sectionOf(next), next.priority || 0); await save(next); }
  await save({ ...r, doneAt: Date.now(), repeat: 'none' }); // the repeat lives on in `next`
  render();
  toast(t(next ? 'doneNext' : 'markedDone'), t('undo'), async () => {
    if (next) await remove(next.id);
    await save(prev);
    render();
  });
}

// Tick one checklist item from the list; ticking the last one finishes the reminder.
async function tickInList(id, cid) {
  const r = items.find((x) => x.id === id);
  if (!r?.checklist) return;
  const before = structuredClone(r);
  const checklist = tick(r.checklist, cid);
  await save({ ...r, checklist });
  const [d, n] = progress(checklist);
  if (!r.doneAt && d === n) return toggleDone(id, before);
  render();
}

/* ---------- workspaces ---------- */
const spacesEl = $('#spaces');
function renderSpaces() {
  spacesEl.innerHTML = S.spaces.map((s) => `<button class="sp" data-sp="${esc(s.id)}" aria-pressed="${s === cur()}" style="--c: var(--c-${s.color})"><i></i><span>${esc(spaceName(s))}</span></button>`).join('')
    + `<button class="sp add" data-act="add-space" aria-label="${esc(t('newSpace'))}">${I.add}</button>`;
}
spacesEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'add-space') return spaceDialog(null);
  if (b.dataset.sp === cur().id) return spaceDialog(cur()); // tap the current one again to rename, recolour or delete it
  S.space = b.dataset.sp;
  saveSettings();
  applyStatic();
  render();
  listEl.scrollTop = 0;
  b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
});

function spaceDialog(sp) {
  const root = $('#sheet-root');
  let color = sp?.color || COLORS.find((c) => !S.spaces.some((s) => s.color === c)) || COLORS[0];
  const box = openDialog(`<h2>${esc(t(sp ? 'editSpace' : 'newSpace'))}</h2>
<input class="field" id="sp-name" maxlength="24" autocomplete="off" enterkeyhint="done" autocapitalize="sentences" placeholder="${esc(t('spaceName'))}" aria-label="${esc(t('spaceName'))}" value="${sp ? esc(spaceName(sp)) : ''}">
<div class="swatches">${COLORS.map((c) => `<button data-c="${c}" aria-pressed="${c === color}" aria-label="${c}" style="--c: var(--c-${c})"></button>`).join('')}</div>
<button class="opt ok" data-act="save">${esc(t(sp ? 'save' : 'create'))}</button>
${sp && S.spaces.length > 1 ? `<button class="opt cancel del" data-act="del">${esc(t('deleteSpace'))}</button>` : ''}
<button class="opt cancel" data-act="cancel">${esc(t('cancel'))}</button>`, 'space');
  const input = box.querySelector('#sp-name');
  setTimeout(() => input.focus(), 50);
  const commit = () => {
    const name = input.value.trim();
    if (!name) return input.focus();
    if (sp) {
      if (name !== spaceName(sp)) sp.name = name; // untouched default names keep following the language
      sp.color = color;
    } else {
      const s = { id: uuid(), name, color };
      S.spaces.push(s);
      S.space = s.id;
    }
    saveSettings();
    closeDialog();
    applyStatic();
    render();
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && commit());
  root.onclick = async (e) => {
    if (e.target.classList.contains('scrim')) return closeDialog();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.c) {
      color = b.dataset.c;
      box.querySelectorAll('[data-c]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      return;
    }
    if (b.dataset.act === 'save') return commit();
    if (b.dataset.act === 'cancel') return closeDialog();
    if (b.dataset.act === 'del') {
      const to = S.spaces.find((s) => s !== sp);
      const moving = items.filter((r) => spaceOf(r, S.spaces) === sp.id);
      const ok = await sheet({ title: t('deleteSpaceQ', { name: spaceName(sp) }),
        message: moving.length ? t('deleteSpaceMsg', { n: moving.length, to: spaceName(to) }) : '', options: [{ label: t('delete'), kind: 'danger', value: true }] });
      if (!ok) return;
      for (const r of moving) await save({ ...r, space: to.id }); // nothing is deleted with a workspace
      S.spaces = S.spaces.filter((s) => s !== sp);
      if (S.space === sp.id) S.space = to.id;
      saveSettings();
      applyStatic();
      render();
    }
  };
}

async function confirmDelete(id) {
  const ok = await sheet({ title: t('deleteTitle'), message: t('deleteMsg'), options: [{ label: t('delete'), kind: 'danger', value: true }] });
  if (ok) { await remove(id); render(); }
}

// Swipe: left = done/restore, right = delete (with confirmation).
// Long-press: lift the reminder and drag it up or down within its day.
const THRESH = 80;
const LONG_PRESS = 350;
let drag = null;   // touch that may become a swipe or a long-press
let press = null;  // long-press timer
let ro = null;     // reorder in progress
let suppressClick = false;
const quietClick = () => { suppressClick = true; setTimeout(() => (suppressClick = false), 60); };
listEl.addEventListener('pointerdown', (e) => {
  const wrap = e.target.closest('.row-wrap');
  if (!wrap || e.button !== 0 || ro) return;
  drag = { wrap, row: wrap.querySelector('.row'), x: e.clientX, y: e.clientY, cy: e.clientY, dx: 0, locked: false };
  if (tab === 'up' && !words().length) press = setTimeout(() => startReorder(e.pointerId), LONG_PRESS);
});
listEl.addEventListener('pointermove', (e) => {
  if (ro) { ro.y = e.clientY; moveReorder(); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.cy = e.clientY;
  if (!drag.locked) {
    if (Math.hypot(dx, dy) < 10) return;
    clearTimeout(press); // moved before the long-press: it's a scroll or a swipe
    if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // vertical: let the list scroll
    drag.locked = true;
    try { drag.wrap.setPointerCapture(e.pointerId); } catch {}
    drag.row.style.transition = 'none';
  }
  drag.dx = dx;
  drag.row.style.transform = `translateX(${dx}px)`;
  drag.wrap.dataset.dir = dx < 0 ? 'left' : 'right';
  const armed = Math.abs(dx) > THRESH;
  if (armed !== drag.wrap.classList.contains('armed')) { drag.wrap.classList.toggle('armed', armed); navigator.vibrate?.(8); }
});
const endDrag = () => {
  clearTimeout(press);
  if (ro) return dropReorder();
  if (!drag) return;
  const { wrap, row, dx, locked } = drag;
  drag = null;
  if (!locked) return;
  quietClick();
  row.style.transition = 'transform .22s ease';
  if (dx < -THRESH) {
    row.style.transform = 'translateX(-110%)';
    setTimeout(() => toggleDone(wrap.dataset.id), 200);
    return;
  }
  row.style.transform = '';
  setTimeout(() => { delete wrap.dataset.dir; wrap.classList.remove('armed'); }, 220);
  if (dx > THRESH) confirmDelete(wrap.dataset.id);
};
listEl.addEventListener('pointerup', endDrag);
listEl.addEventListener('pointercancel', endDrag);
listEl.addEventListener('contextmenu', (e) => e.preventDefault()); // long-press is ours, not the browser's menu
listEl.addEventListener('touchmove', (e) => ro && e.cancelable && e.preventDefault(), { passive: false }); // the finger drags, the list doesn't scroll

function startReorder(pointerId) {
  if (!drag || drag.locked) return;
  const { wrap, cy } = drag;
  drag = null;
  const card = wrap.parentElement;
  const rows = [...card.querySelectorAll(':scope > .row-wrap')];
  ro = { wrap, card, rows, from: rows.indexOf(wrap), y0: cy, y: cy, s0: listEl.scrollTop,
    tops: rows.map((el) => el.offsetTop), hs: rows.map((el) => el.offsetHeight) };
  ro.to = ro.from;
  try { wrap.setPointerCapture(pointerId); } catch {}
  card.insertAdjacentHTML('afterbegin', '<div class="slot" aria-hidden="true"></div>');
  ro.slot = card.firstElementChild;
  card.classList.add('reordering');
  card.previousElementSibling?.classList.add('on');
  listEl.classList.add('dragging');
  wrap.classList.add('lifted');
  navigator.vibrate?.(15);
  moveReorder();
  ro.raf = requestAnimationFrame(autoScroll);
}

// Where the lifted reminder would land if dropped now (its top inside the card).
const slotTop = ({ tops, hs, from, to }) => (to > from ? tops[to] + hs[to] - hs[from] : tops[to]);

function moveReorder() {
  const { rows, tops, hs, from, wrap } = ro;
  const h = hs[from];
  const cardH = tops.at(-1) + hs.at(-1);
  const dy = Math.min(Math.max(ro.y - ro.y0 + listEl.scrollTop - ro.s0, -tops[from]), cardH - tops[from] - h);
  wrap.style.translate = `0 ${dy}px`;
  // A neighbour swaps once the dragged card's leading edge passes its middle.
  const top = tops[from] + dy;
  const to = rows.reduce((n, el, j) => n + (j > from && top + h > tops[j] + hs[j] / 2) - (j < from && top < tops[j] + hs[j] / 2), from);
  if (to !== ro.to) navigator.vibrate?.(5);
  ro.to = to;
  rows.forEach((el, j) => { // the others slide aside to open the gap
    if (j === from) return;
    const s = j < from && j >= to ? h : j > from && j - 1 < to ? -h : 0;
    el.style.translate = s ? `0 ${s}px` : '';
  });
  ro.slot.style.cssText = `top:${slotTop(ro)}px;height:${h}px`;
}

// Near the top or bottom edge of the list: scroll, faster the closer the finger is.
function autoScroll() {
  if (!ro) return;
  const r = listEl.getBoundingClientRect();
  const edge = 72;
  const v = ro.y < r.top + edge ? ro.y - r.top - edge : ro.y > r.bottom - edge ? ro.y - r.bottom + edge : 0;
  if (v) { const s = listEl.scrollTop; listEl.scrollTop += v / 4; if (listEl.scrollTop !== s) moveReorder(); }
  ro.raf = requestAnimationFrame(autoScroll);
}

async function dropReorder() {
  const st = ro;
  ro = null;
  cancelAnimationFrame(st.raf);
  quietClick();
  const { wrap, rows, from, to, tops } = st;
  wrap.classList.replace('lifted', 'dropping');
  wrap.style.translate = `0 ${slotTop(st) - tops[from]}px`;
  await new Promise((res) => setTimeout(res, 230));
  if (to !== from) {
    const others = rows.filter((el) => el !== wrap).map((el) => items.find((x) => x.id === el.dataset.id));
    const r = items.find((x) => x.id === wrap.dataset.id);
    try { await save({ ...r, order: between(others[to - 1]?.order, others[to]?.order) }); } catch { toast(t('saveFailed')); }
  }
  listEl.classList.remove('dragging');
  render();
}
listEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-act=backup]')) return exportBackup();
  const wrap = e.target.closest('.row-wrap');
  if (!wrap || suppressClick) return;
  const ck = e.target.closest('[data-ck]');
  if (ck) return tickInList(wrap.dataset.id, ck.dataset.ck);
  if (e.target.closest('[data-act=ck]')) {
    if (!openLists.delete(wrap.dataset.id)) openLists.add(wrap.dataset.id);
    return render();
  }
  if (e.target.closest('.check')) toggleDone(wrap.dataset.id);
  else openEditor(items.find((r) => r.id === wrap.dataset.id));
});

$('#tab-up').onclick = () => { tab = 'up'; render(); };
$('#tab-done').onclick = () => { tab = 'done'; render(); };
searchEl.addEventListener('input', render);
searchEl.addEventListener('keydown', (e) => e.key === 'Enter' && searchEl.blur()); // "Search" key just closes the keyboard
$('#search-clear').onclick = () => { searchEl.value = ''; render(); searchEl.focus(); };

// + button: tap = new reminder. Hold = Dictate (above) and Record (left) appear; slide onto one and let go.
const fab = $('#btn-new'), fabs = $('#fabs');
let hold = null;
// + opens the note on finger-lift; Android then delivers that same tap as a click to whatever is now
// under the finger (the note's Record button sits right where + was). Swallow that leftover click.
let swallowUntil = 0;
document.addEventListener('click', (e) => {
  if (performance.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); }
}, true);
const openFromFab = () => { swallowUntil = performance.now() + 500; openEditor(null); };
fab.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault(); // no follow-up mouse events either (they'd focus the note's text under the finger)
  try { fab.setPointerCapture(e.pointerId); } catch {}
  const h = hold = { open: false, pick: null };
  h.timer = setTimeout(() => { h.open = true; fabs.classList.add('open'); navigator.vibrate?.(12); }, 280);
});
const holdMove = (e) => {
  if (!hold?.open) return;
  const pick = [...fabs.querySelectorAll('.fab-opt')].find((o) => {
    const r = o.querySelector('.ic').getBoundingClientRect();
    return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < 48;
  }) || null;
  if (pick === hold.pick) return;
  hold.pick?.classList.remove('hot');
  pick?.classList.add('hot');
  if (pick) navigator.vibrate?.(6);
  hold.pick = pick;
};
fab.addEventListener('pointermove', holdMove);
const endHold = (e) => {
  if (!hold) return;
  holdMove(e); // where the finger is when it lifts decides
  const { open, pick, timer } = hold;
  hold = null;
  clearTimeout(timer);
  fabs.classList.remove('open');
  pick?.classList.remove('hot');
  if (e.type === 'pointercancel') return;
  if (!open) return openFromFab();
  if (!pick) return; // let go elsewhere: nothing
  openFromFab();
  if (pick.dataset.act === 'record') startRecording(); else toggleDictation();
};
fab.addEventListener('pointerup', endHold);
fab.addEventListener('pointercancel', endHold);
fab.addEventListener('contextmenu', (e) => e.preventDefault());
fab.addEventListener('click', (e) => e.detail === 0 && openEditor(null)); // keyboard Enter/Space
$('#btn-settings').onclick = () => { updateSettingsInfo(); openScreen('settings'); };

/* ---------- navigation (Android back button / gesture closes screens) ---------- */
const screens = { editor: $('#editor'), settings: $('#settings') };
function openScreen(name) {
  screens[name].hidden = false;
  history.pushState({ screen: name }, '');
  syncBars();
}
addEventListener('popstate', async () => {
  closeDialog();
  if (!screens.editor.hidden && !(await closeEditor())) return;
  screens.settings.hidden = true;
  syncBars();
  render();
});

/* ---------- editor ---------- */
let ed = null;
let edIsNew = false; // a new note may already have a draft saved; dropped again if it ends up empty
const edText = $('#ed-text');
const edAudio = $('#ed-audio');
const edCheck = $('#ed-check');

function openEditor(r) {
  edIsNew = !r;
  ed = r ? structuredClone(r) : { id: uuid(), text: '', date: today(), time: null, repeat: 'none', priority: 0, audio: [], createdAt: Date.now(), doneAt: null, space: cur().id };
  edText.value = ed.text;
  setStatus(null);
  renderEditor();
  renderAudio();
  renderChecklist();
  openScreen('editor');
}

function renderEditor() {
  const p = ed.priority || 0;
  $('#ed-meta-label').textContent = `${dayLabel(ed.date)}${ed.time ? ` · ${ed.time}` : ''}`;
  $('#ed-meta').classList.toggle('late', !ed.doneAt && ed.date < today());
  $('#ed-meta-rep').hidden = ed.repeat === 'none';
  $('#ed-meta-p').hidden = !p;
  $('#ed-meta-p').dataset.p = p;
}

// Waveform: the real shape when recorded with peaks, a stable made-up one for older voice notes.
const PEAKS = 40;
const barH = (v) => `${Math.round(4 + v * 22)}px`;
const bars = (a) => Array.from({ length: PEAKS }, (_, i) =>
  `<i style="height:${barH(a.peaks ? a.peaks[i] ?? 0 : ((a.id.charCodeAt(i % a.id.length) * (i + 7)) % 20) / 20)}"></i>`).join('');
function renderAudio() {
  stopPlayer();
  edAudio.innerHTML = ed.audio.map((a) => `<div class="voice" data-id="${esc(a.id)}">
<button class="play" aria-label="${esc(t('play'))}">${I.play}</button><div class="bars" aria-hidden="true">${bars(a)}</div>
<span class="dur">${fmtDur(a.duration)}</span><button class="x" aria-label="${esc(t('deleteVoice'))}">${I.x}</button></div>`).join('');
  edAudio.dispatchEvent(new Event('scroll'));
}

// Checklist: one line per item. Enter starts the next item; Enter on an empty item ends the list.
function renderChecklist(focusId, atStart) {
  edCheck.innerHTML = (ed.checklist || []).map((c) => `<div class="ck${c.done ? ' done' : ''}" data-id="${esc(c.id)}">
<button class="ck-box" aria-pressed="${c.done}" aria-label="${esc(t('markDone'))}">${I.check}</button>
<textarea class="ck-text" rows="1" enterkeyhint="next" autocapitalize="sentences" aria-label="${esc(t('checklist'))}">${esc(c.text)}</textarea>
<button class="ck-x" tabindex="-1" aria-label="${esc(t('removeItem'))}">${I.x}</button></div>`).join('');
  const ta = focusId && edCheck.querySelector(`[data-id="${focusId}"] .ck-text`);
  if (!ta) return;
  ta.focus();
  const at = atStart ? 0 : ta.value.length;
  ta.setSelectionRange(at, at);
}
const ckIndex = (el) => ed.checklist.findIndex((c) => c.id === el.closest('.ck').dataset.id);
function removeItem(i, focusPrev) {
  ed.checklist.splice(i, 1);
  const prev = ed.checklist[i - 1];
  if (!ed.checklist.length) delete ed.checklist;
  renderChecklist(focusPrev && prev?.id);
  if (focusPrev && !prev) edText.focus();
}
// Enter arrives as a newline in the text (every keyboard does that); a pasted list splits the same way.
edCheck.addEventListener('input', (e) => {
  const ta = e.target.closest('.ck-text');
  if (!ta) return;
  const i = ckIndex(ta);
  if (!ta.value.includes('\n')) { ed.checklist[i].text = ta.value; return; }
  const [first, ...more] = ta.value.split('\n');
  if (!first.trim() && !more.join('').trim()) { removeItem(i); document.activeElement?.blur(); return; } // Enter on an empty item: done listing
  ed.checklist[i].text = first;
  const added = more.map((text) => ({ id: uuid(), text, done: false }));
  ed.checklist.splice(i + 1, 0, ...added);
  renderChecklist(added.at(-1).id, true);
});
edCheck.addEventListener('keydown', (e) => {
  const ta = e.target.closest('.ck-text');
  if (ta && e.key === 'Backspace' && !ta.value) { e.preventDefault(); removeItem(ckIndex(ta), true); }
});
edCheck.addEventListener('pointerdown', (e) => e.target.closest('.ck-x, .ck-box') && e.preventDefault()); // keep the keyboard up
edCheck.addEventListener('click', (e) => {
  const b = e.target.closest('.ck-box, .ck-x');
  if (!b) return;
  const i = ckIndex(b);
  if (b.classList.contains('ck-x')) return removeItem(i);
  const id = ed.checklist[i].id;
  ed.checklist = tick(ed.checklist, id);
  renderChecklist();
});
$('#ed-check-add').onclick = () => {
  ed.checklist ??= [];
  const blank = ed.checklist.find((c) => !c.done && !c.text.trim());
  if (blank) return renderChecklist(blank.id);
  const c = { id: uuid(), text: '', done: false };
  const at = ed.checklist.findIndex((x) => x.done);
  ed.checklist.splice(at < 0 ? ed.checklist.length : at, 0, c);
  renderChecklist(c.id);
};

// Resolves true when closed. On a failed save it stays open so nothing typed is lost.
let closing = false;
async function closeEditor() {
  if (closing) return false;
  closing = true;
  try {
    stopDictation();
    await stopRecording();
    stopPlayer();
    ed.text = edText.value;
    if (ed.checklist) {
      ed.checklist = ed.checklist.filter((c) => c.text.trim());
      if (!ed.checklist.length) delete ed.checklist;
    }
    if (ed.text.trim() || ed.audio.length || ed.checklist) {
      // New, re-prioritised or moved to another day: goes to the top of its priority band there.
      const was = items.find((x) => x.id === ed.id);
      const td = today();
      if (!was || (was.priority || 0) !== (ed.priority || 0) || bucket(was, td) !== bucket(ed, td) || spaceOf(was, S.spaces) !== spaceOf(ed, S.spaces)) ed.order = placeOrder(sectionOf(ed), ed.priority || 0);
      await save(ed);
    } else if (edIsNew && items.some((x) => x.id === ed.id)) {
      await remove(ed.id); // an autosaved draft that ended up empty
    }
    screens.editor.hidden = true;
    ed = null;
    return true;
  } catch {
    toast(t('saveFailed'));
    history.pushState({ screen: 'editor' }, '');
    return false;
  } finally {
    closing = false;
  }
}

$('#ed-back').onclick = () => history.back();
$('#ed-save').onclick = () => history.back();
$('#ed-meta').onclick = detailsSheet;

// One sheet for date, time, repeat and priority; every tap applies at once.
// Time wheels: 5-minute steps, rows of 36px (keep in step with .wheel in style.css).
const ROW = 36;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function detailsSheet() {
  const root = $('#sheet-root');
  const td = today();
  const quick = [[t('today'), td], [t('tomorrow'), addDays(td, 1)], [fmt(nextMonday(td), { weekday: 'short', day: 'numeric' }), nextMonday(td)]];
  const ui = { open: null, month: ed.date.slice(0, 7) }; // open: 'cal' | 'time' | null, one at a time so it fits
  const seg = (k, opts, cls = '') => `<div class="seg ${cls}" data-k="${k}">${opts.map(([label, v, pre = '', aria = '']) =>
    `<button data-v="${esc(v)}" aria-pressed="${String(ed[k] ?? 0) === String(v)}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${pre}${label ? `<span>${esc(label)}</span>` : ''}</button>`).join('')}`;
  const box = openDialog('', 'details');
  box.setAttribute('aria-label', t('details'));
  // Calendar / wheels float over the popup, pinned under (or above) the button that opened them.
  const pop = document.createElement('div');
  pop.className = 'pop';
  root.append(pop);

  const calendar = () => {
    const wd = Array.from({ length: 7 }, (_, i) => fmt(addDays('2024-01-01', i), { weekday: 'narrow' })); // 1 Jan 2024 = Monday
    return `<div class="calendar"><div class="cal-head">
<button data-act="prev" aria-label="${esc(t('prevMonth'))}">${I.back}</button><span class="cal-title">${esc(fmt(`${ui.month}-01`, { month: 'long', year: 'numeric' }))}</span><button data-act="next" aria-label="${esc(t('nextMonth'))}">${I.next}</button></div>
<div class="cal-grid">${wd.map((d) => `<span class="wd" aria-hidden="true">${esc(d)}</span>`).join('')}${monthGrid(ui.month).map((d) => (d
    ? `<button data-day="${d}" class="${d === td ? 'today' : d < td ? 'past' : ''}" aria-pressed="${d === ed.date}" aria-label="${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}">${Number(d.slice(8))}</button>`
    : '<span></span>')).join('')}</div></div>`;
  };
  const wheels = () => `${seg('time', ['09:00', '12:00', '15:00', '18:00'].map((v) => [v, v]), 'quick')}</div>
<div class="wheels"><div class="wheel" data-w="h" tabindex="0" aria-label="${esc(t('hours'))}">${HOURS.map((h) => `<span>${h}</span>`).join('')}</div><b aria-hidden="true">:</b>
<div class="wheel" data-w="m" tabindex="0" aria-label="${esc(t('minutes'))}">${MINS.map((m) => `<span>${m}</span>`).join('')}</div></div>`;

  const draw = () => {
    const other = !quick.some(([, v]) => v === ed.date);
    box.innerHTML = `<h3>${esc(t('date'))}</h3>${seg('date', quick)}
<button data-act="cal" aria-expanded="${ui.open === 'cal'}" aria-pressed="${other || ui.open === 'cal'}">${I.cal}<span>${esc(other ? fmt(ed.date, { day: 'numeric', month: 'short' }) : t('otherDate'))}</span></button></div>
<h3>${esc(t('time'))}</h3><div class="seg"><button data-act="time" aria-expanded="${ui.open === 'time'}" aria-pressed="${!!ed.time}">${I.clock}<span class="tv">${esc(ed.time || t('addTime'))}</span></button>${ed.time ? `<button class="x" data-act="notime" aria-label="${esc(t('clearTime'))}">${I.x}</button>` : ''}</div>
<h3>${esc(t('repeat'))}</h3>${seg('repeat', ['none', 'daily', 'weekly', 'monthly'].map((k) => [t(k), k]))}</div>
<h3>${esc(t('priority'))}</h3>${seg('priority', [['', 0, `<span class="pnone">${I.x}</span>`, t('noPriority')], ...[1, 2, 3].map((p) => [t(PRIO[p]), p, pdot(p)])], 'prio')}</div>
${S.spaces.length > 1 ? `<h3>${esc(t('space'))}</h3><div class="sp-row">${S.spaces.map((s) =>
  `<button class="sp" data-space="${esc(s.id)}" aria-pressed="${spaceOf(ed, S.spaces) === s.id}" style="--c: var(--c-${s.color})"><i></i><span>${esc(spaceName(s))}</span></button>`).join('')}</div>` : ''}
<button class="opt ok" data-act="ok">${esc(t('ok'))}</button>`;
    pop.hidden = !ui.open;
    if (!ui.open) return void (pop.innerHTML = '');
    const btn = box.querySelector(`[data-act=${ui.open}]`);
    // The button grows into the panel's tab: same face, tapping it closes the panel.
    pop.innerHTML = `<div class="pop-tab"><button data-act="${ui.open}" aria-expanded="true">${btn.innerHTML}</button></div>
<div class="pop-body">${ui.open === 'cal' ? calendar() : wheels()}</div>`;
    place(btn);
    if (ui.open === 'time') setupWheels();
    else setupSwipe();
  };
  // Tab sits exactly over the button's cell in its row; the body spans the row's width under it (above if no room).
  const place = (btn) => {
    const row = btn.parentElement.getBoundingClientRect(), a = btn.getBoundingClientRect();
    const l = Math.max(row.left, a.left - 3), r = Math.min(row.right, a.right + 3); // 3px = .seg padding
    const tab = pop.firstElementChild;
    Object.assign(tab.style, { marginLeft: `${l - row.left}px`, width: `${r - l}px`, height: `${row.height}px` });
    Object.assign(pop.style, { left: `${row.left}px`, width: `${row.width}px` });
    const h = pop.offsetHeight;
    const up = row.top + h > innerHeight - 8 && row.bottom - h >= 8;
    pop.classList.toggle('up', up);
    pop.classList.toggle('fl', l - row.left < 1); // tab flush with the left edge: no curve there
    pop.classList.toggle('fr', row.right - r < 1);
    pop.style.top = `${up ? row.bottom - h : row.top}px`;
  };

  // Wheels scroll natively (snap + momentum); the time is taken once a wheel settles.
  const setupWheels = () => {
    const [hw, mw] = pop.querySelectorAll('.wheel');
    const [h, m] = ed.time.split(':').map(Number);
    hw.scrollTop = h * ROW;
    mw.scrollTop = Math.min(11, Math.round(m / 5)) * ROW;
    const pick = (w) => Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / ROW)));
    const value = () => `${HOURS[pick(hw)]}:${MINS[pick(mw)]}`;
    let last = value(); // an old 11:32 stays 11:32 until a wheel is actually turned
    let settle;
    const commit = () => {
      const v = value();
      if (v === last) return;
      last = ed.time = v;
      box.querySelector('.tv').textContent = v;
      pop.querySelectorAll('.quick button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
      renderEditor();
    };
    for (const w of [hw, mw]) {
      const mark = () => [...w.children].forEach((c, i) => c.classList.toggle('sel', i === pick(w)));
      mark();
      w.addEventListener('scroll', () => { mark(); clearTimeout(settle); settle = setTimeout(commit, 140); }, { passive: true });
      w.addEventListener('click', (e) => { // tap a number to roll it into the middle
        const i = [...w.children].indexOf(e.target);
        if (i >= 0) w.scrollTo({ top: i * ROW, behavior: 'smooth' });
      });
      w.addEventListener('keydown', (e) => {
        const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (d) { e.preventDefault(); w.scrollBy({ top: d * ROW, behavior: 'smooth' }); }
      });
    }
  };
  // Swipe the calendar sideways to change month.
  const setupSwipe = () => {
    const g = pop.querySelector('.cal-grid');
    let x0 = null;
    g.onpointerdown = (e) => (x0 = e.clientX);
    g.onpointerup = (e) => {
      const dx = e.clientX - (x0 ?? e.clientX);
      x0 = null;
      if (Math.abs(dx) > 50) { ui.month = addMonths(ui.month, dx < 0 ? 1 : -1); draw(); }
    };
  };

  const changed = () => { draw(); renderEditor(); };
  root.onclick = (e) => {
    const inPop = pop.contains(e.target), b = e.target.closest('button');
    if (ui.open && !inPop && b?.dataset.act !== ui.open) { // a tap outside the open picker closes it, then still does its thing
      ui.open = null;
      draw();
      if (!b || e.target.classList.contains('scrim')) return;
    }
    if (e.target.classList.contains('scrim')) return closeDialog();
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'ok') return closeDialog();
    if (b.dataset.space) ed.space = b.dataset.space;
    else if (b.dataset.day) { ed.date = b.dataset.day; ui.open = null; }
    else if (act === 'prev' || act === 'next') ui.month = addMonths(ui.month, act === 'next' ? 1 : -1);
    else if (act === 'cal') { ui.open = ui.open === 'cal' ? null : 'cal'; ui.month = ed.date.slice(0, 7); }
    else if (act === 'time') {
      if (!ed.time) ed.time = `${String((new Date().getHours() + 1) % 24).padStart(2, '0')}:00`; // next full hour
      ui.open = ui.open === 'time' ? null : 'time';
    } else if (act === 'notime') { ed.time = null; if (ui.open === 'time') ui.open = null; }
    else {
      const k = b.parentElement.dataset.k;
      if (!k) return;
      ed[k] = k === 'priority' ? Number(b.dataset.v) : b.dataset.v;
      if (k === 'date') ui.open = ui.open === 'cal' ? null : ui.open;
    }
    changed();
  };
  root.onchange = null;
  draw();
}

function setStatus(html) {
  const el = $('#ed-status');
  el.hidden = !html;
  el.innerHTML = html || '';
}

/* dictation: the phone's speech recognition; keyboard mic is the fallback */
let sr = null;
function stopDictation() {
  sr?.stop();
}
$('#ed-dictate').onclick = () => toggleDictation();
function toggleDictation() {
  if (sr) return stopDictation();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast(t('noDictation')); edText.focus(); return; }
  const rec = new SR();
  rec.lang = S.dict;
  rec.continuous = true;
  rec.interimResults = true;
  const base = edText.value.trimEnd();
  let finals = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finals += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    edText.value = [base, finals.trim()].filter(Boolean).join(base.endsWith('\n') ? '' : ' ');
    setStatus(`<span class="pulse"></span>${esc(interim || t('listening'))}`);
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(t('micDenied')); };
  rec.onend = () => { sr = null; $('#ed-dictate').classList.remove('on'); setStatus(null); };
  try { rec.start(); } catch { toast(t('noDictation')); return; }
  sr = rec;
  $('#ed-dictate').classList.add('on');
  setStatus(`<span class="pulse"></span>${esc(t('listening'))}`);
}

/* voice notes
   Safety: the screen is kept on while recording, the note (with the audio so far) is saved every few
   seconds, and if Android hides the app anyway (power button, another app) the recording stops and is
   saved right there: Android pauses a web app's microphone in the background, so going on would only
   fake a timer. */
let recording = null;
let wake = null;
const keepAwake = async (on) => {
  try {
    if (on) wake = await navigator.wakeLock?.request('screen');
    else { await wake?.release(); wake = null; }
  } catch {} // no wake lock: recording still works, the screen may just dim
};
const AUTOSAVE_MS = 5000;
// The open note as it should be stored right now, including the part of a recording made so far.
async function persistDraft() {
  if (!ed) return;
  const r = recording, target = ed;
  const audio = [...target.audio];
  const part = r?.mr && await r.snapshot();
  if (ed !== target || r?.finalized) return; // finished meanwhile: the final save covers it
  if (part) audio.push(part);
  if (!edText.value.trim() && !audio.length && !target.checklist?.length) return;
  target.order ??= placeOrder(sectionOf(target), target.priority || 0);
  try { await save({ ...target, text: edText.value, audio }); } catch {}
}
const liveEl = $('#ed-live');
liveEl.querySelector('.bars').innerHTML = '<i></i>'.repeat(PEAKS);
async function startRecording() {
  if (recording || !ed) return;
  if (!window.MediaRecorder) return toast(t('noRecorder'));
  stopDictation();
  stopPlayer();
  // Claimed before the mic opens, so a second tap stops this one instead of starting another recorder.
  const rec = recording = { starting: true };
  $('#ed-record').classList.add('on');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    if (recording === rec) { recording = null; $('#ed-record').classList.remove('on'); }
    return toast(t('micDenied'));
  }
  if (recording !== rec) { stream.getTracks().forEach((tr) => tr.stop()); return; } // stopped while the mic was opening
  const mr = new MediaRecorder(stream);
  const chunks = [], levels = [];
  const started = Date.now();
  const target = ed;
  const id = uuid(); // the same id in every autosave and the final save: one voice note, never duplicates
  const secsNow = () => ((rec.endedAt || Date.now()) - started) / 1000;
  const asAudio = async () => {
    if (!chunks.length) return null;
    const blob = new Blob(chunks, { type: mr.mimeType || 'audio/mp4' });
    const a = { id, mime: blob.type, data: await blob.arrayBuffer(), duration: Math.round(secsNow()) };
    const peaks = peaksOf(levels, PEAKS);
    if (peaks) a.peaks = peaks;
    return a;
  };
  let ac, an, buf; // live level meter; recording works without it
  try {
    ac = new AudioContext();
    an = ac.createAnalyser();
    an.fftSize = 1024;
    buf = new Float32Array(an.fftSize);
    ac.createMediaStreamSource(stream).connect(an);
    ac.resume();
  } catch { an = null; }
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.done = new Promise((resolve) => (mr.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    ac?.close();
    // Under a second is an accidental tap: don't keep an empty voice note.
    const a = secsNow() >= 1 && await asAudio();
    rec.finalized = true;
    if (a) target.audio.push(a);
    if (ed === target) renderAudio();
    resolve();
  }));
  const live = liveEl.querySelectorAll('.bars i');
  const tick = () => {
    if (an) {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      levels.push(Math.min(1, Math.sqrt(sum / buf.length) * 5));
    }
    const recent = levels.slice(-live.length), pad = live.length - recent.length; // newest on the right
    live.forEach((b, i) => (b.style.height = barH(recent[i - pad] ?? 0)));
    $('#ed-live-time').textContent = fmtDur(Math.floor(secsNow()));
  };
  Object.assign(rec, { starting: false, mr, snapshot: asAudio, timer: setInterval(tick, 80), autosave: setInterval(persistDraft, AUTOSAVE_MS) });
  tick();
  liveEl.hidden = false;
  mr.start(1000); // a chunk every second, so the autosave always has the audio so far
  keepAwake(true);
}
async function stopRecording() {
  if (!recording) return;
  const r = recording;
  recording = null;
  r.endedAt = Date.now(); // the length is what was recorded, even if the stop event comes late
  clearInterval(r.timer);
  clearInterval(r.autosave);
  keepAwake(false);
  $('#ed-record').classList.remove('on');
  liveEl.hidden = true;
  if (r.starting) return; // the mic never opened; startRecording releases it
  r.mr.stop();
  await r.done;
  await persistDraft(); // the finished voice note is stored at once, not only when the note is closed
}
$('#ed-record').onclick = () => (recording ? stopRecording() : startRecording());

// Player: play/pause keeps the position; drag along the waveform to scrub.
let player = null;
const paint = (el, f) => el.querySelectorAll('.bars i').forEach((b, i, all) => b.classList.toggle('past', (i + 0.5) / all.length < f));
function stopPlayer() {
  if (!player) return;
  const { audio, el, a } = player;
  player = null;
  audio.pause();
  URL.revokeObjectURL(audio.src);
  el.querySelector('.play').innerHTML = I.play;
  el.querySelector('.dur').textContent = fmtDur(a.duration);
  paint(el, 0);
}
function startPlayer(a, el) {
  stopPlayer();
  const audio = new Audio(URL.createObjectURL(new Blob([a.data], { type: a.mime })));
  const p = player = { audio, el, a, dur: () => (isFinite(audio.duration) && audio.duration) || a.duration };
  audio.ontimeupdate = () => {
    if (p.scrubbing) return;
    paint(el, audio.currentTime / p.dur());
    el.querySelector('.dur').textContent = fmtDur(Math.floor(audio.currentTime));
  };
  audio.onplay = () => (el.querySelector('.play').innerHTML = I.pause);
  audio.onpause = () => (el.querySelector('.play').innerHTML = I.play);
  audio.onended = stopPlayer;
  return p;
}
const play = (p) => p.audio.play().catch((err) => err.name !== 'AbortError' && player === p && stopPlayer()); // unplayable: reset
edAudio.addEventListener('click', async (e) => {
  const el = e.target.closest('.voice');
  if (!el) return;
  const a = ed.audio.find((x) => x.id === el.dataset.id);
  if (e.target.closest('.x')) {
    if (await sheet({ title: t('deleteVoice'), options: [{ label: t('delete'), kind: 'danger', value: true }] })) {
      ed.audio = ed.audio.filter((x) => x !== a);
      renderAudio();
    }
    return;
  }
  if (!e.target.closest('.play')) return;
  if (player?.el !== el) return play(startPlayer(a, el));
  if (player.audio.paused) play(player); else player.audio.pause();
});
edAudio.addEventListener('pointerdown', (e) => {
  const bar = e.target.closest('.bars');
  if (!bar || e.button !== 0) return;
  const el = bar.closest('.voice');
  const p = player?.el === el ? player : startPlayer(ed.audio.find((x) => x.id === el.dataset.id), el);
  p.scrubbing = true;
  p.audio.pause();
  let f = 0;
  const seek = (ev) => {
    const r = bar.getBoundingClientRect();
    f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    paint(el, f);
    el.querySelector('.dur').textContent = fmtDur(Math.floor(f * p.dur()));
  };
  seek(e);
  try { bar.setPointerCapture(e.pointerId); } catch {}
  bar.onpointermove = seek;
  bar.onpointerup = bar.onpointercancel = (ev) => {
    bar.onpointermove = bar.onpointerup = bar.onpointercancel = null;
    p.scrubbing = false;
    if (player !== p) return;
    p.audio.currentTime = f * p.dur();
    if (ev.type === 'pointerup') play(p); // carry on from where the finger let go
  };
});

/* ---------- settings ---------- */
$('#st-back').onclick = () => history.back();
$('#settings').addEventListener('click', async (e) => {
  const b = e.target.closest('.seg[data-key] button');
  if (!b) return;
  const key = b.parentElement.dataset.key;
  S[key] = key === 'keep' ? Number(b.dataset.v) : b.dataset.v;
  saveSettings();
  applyStatic();
  if (key === 'keep') await purge();
  updateSettingsInfo();
});
$('#st-export').onclick = exportBackup;
$('#st-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) await importBackup(file);
});

async function updateSettingsInfo() {
  const last = Number(localStorage.lastBackup || 0);
  $('#st-last').textContent = t('lastBackup', { d: last ? new Date(last).toLocaleDateString(locale()) : t('never') });
  $('#st-count').textContent = t('stored', { n: items.length });
  const persisted = await navigator.storage?.persisted?.();
  $('#st-storage').textContent = t(persisted ? 'protected' : 'notProtected');
}

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

async function exportBackup() {
  const data = { app: 'reminders', version: 1, exportedAt: new Date().toISOString(), spaces: S.spaces,
    items: items.map((r) => ({ ...r, audio: r.audio.map((a) => ({ ...a, data: toB64(a.data) })) })) };
  const file = new File([JSON.stringify(data)], `reminders-backup-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (err) { if (err.name === 'AbortError') return; throw err; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  localStorage.lastBackup = Date.now();
  updateSettingsInfo();
  render();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validItem = (r) => r && typeof r.id === 'string' && typeof r.text === 'string' && DATE_RE.test(r.date) && (!r.audio || Array.isArray(r.audio));
async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast(t('badFile')); }
  if (data?.app !== 'reminders' || !Array.isArray(data.items)) return toast(t('badFile'));
  let list;
  try {
    list = data.items.filter(validItem).map((r) => ({
      id: r.id, text: r.text, date: r.date, time: /^\d{2}:\d{2}$/.test(r.time) ? r.time : null,
      repeat: ['daily', 'weekly', 'monthly'].includes(r.repeat) ? r.repeat : 'none',
      priority: [1, 2, 3].includes(r.priority) ? r.priority : 0,
      ...(Number.isFinite(r.order) && { order: r.order }), // older backups have none: load() adds it
      createdAt: Number(r.createdAt) || Date.now(), doneAt: Number(r.doneAt) || null,
      ...(typeof r.space === 'string' && { space: r.space }), // missing or unknown: shows in the first workspace
      ...(Array.isArray(r.checklist) && { checklist: r.checklist.filter((c) => typeof c?.text === 'string')
        .map((c) => ({ id: String(c.id || uuid()), text: c.text, done: !!c.done })).sort((a, b) => a.done - b.done) }),
      audio: (r.audio || []).map((a) => ({ id: String(a.id), mime: String(a.mime), duration: Number(a.duration) || 0, data: fromB64(a.data),
        ...(Array.isArray(a.peaks) && { peaks: a.peaks.slice(0, 40).map((v) => Math.min(1, Math.max(0, Number(v) || 0))) }) })),
    }));
  } catch { return toast(t('badFile')); }
  const ok = await sheet({ title: t('import'), message: t('importConfirm', { n: list.length }), options: [{ label: t('importBtn'), value: true }] });
  if (!ok) return;
  await db.putMany(list);
  for (const s of Array.isArray(data.spaces) ? data.spaces : []) { // workspaces this phone doesn't have yet
    if (typeof s?.id !== 'string' || S.spaces.some((x) => x.id === s.id)) continue;
    S.spaces.push({ id: s.id, name: typeof s.name === 'string' ? s.name.slice(0, 24) : null, color: COLORS.includes(s.color) ? s.color : COLORS[0] });
  }
  saveSettings();
  await load();
  render();
  updateSettingsInfo();
  toast(t('imported', { n: list.length }));
}

/* ---------- sheet & toast ---------- */
// Centred dialog over a dimmed screen (no animation). The status bar dims along with it.
function openDialog(html, cls = '') {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="scrim"></div><div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  syncBars();
  return root.lastElementChild;
}
function closeDialog() {
  const root = $('#sheet-root');
  if (!root.firstChild) return;
  root.innerHTML = '';
  root.onclick = root.onchange = null;
  syncBars();
}

function sheet({ title, message, options }) {
  return new Promise((resolve) => {
    const root = $('#sheet-root');
    openDialog(`${title ? `<h2>${esc(title)}</h2>` : ''}${message ? `<p>${esc(message)}</p>` : ''}
${options.map((o, i) => `<button class="opt ${o.kind || ''}" data-i="${i}"><b>${o.icon || ''}${esc(o.label)}</b>${o.hint ? `<span>${esc(o.hint)}</span>` : ''}</button>`).join('')}
<button class="opt cancel" data-i="-1">${esc(t('cancel'))}</button>`);
    const done = (v) => { closeDialog(); resolve(v); };
    root.onclick = (e) => {
      if (e.target.classList.contains('scrim')) return done(null);
      const b = e.target.closest('button[data-i]');
      if (b) done(b.dataset.i === '-1' ? null : options[b.dataset.i].value);
    };
    root.onchange = null;
  });
}

let toastTimer;
function toast(text, action, onAction) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  el.hidden = false;
  el.querySelector('button')?.addEventListener('click', () => { el.hidden = true; onAction(); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}

/* ---------- start ---------- */
let stoppedHidden = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // The phone may close a backgrounded app: store the open note now, then end a recording cleanly.
    persistDraft();
    if (recording) { stoppedHidden = true; stopRecording(); }
    return;
  }
  applyStatic();
  render();
  if (stoppedHidden && ed) toast(t('recStoppedHidden'));
  stoppedHidden = false;
});

// Keyboard. Android (VirtualKeyboard API, set up in index.html): the keyboard overlays the app and
// screens shrink by env(keyboard-inset-height). iOS: follow the visual viewport instead.
const vk = navigator.virtualKeyboard;
const vv = window.visualViewport;
const setKb = (on) => document.documentElement.classList.toggle('kb', on);
if (vk) {
  vk.addEventListener('geometrychange', () => setKb(vk.boundingRect.height > 0));
} else if (vv) {
  let fullH = 0;
  const fitViewport = () => {
    fullH = Math.max(fullH, vv.height);
    const root = document.documentElement.style;
    root.setProperty('--vvh', `${vv.height}px`);
    root.setProperty('--vvt', `${vv.offsetTop}px`);
    setKb(vv.height < fullH - 120);
  };
  vv.addEventListener('resize', fitViewport);
  vv.addEventListener('scroll', fitViewport);
  fitViewport();
}

// iOS-style hints that a list goes on: a soft fade at whichever edge has more, and a hairline
// under the screen's header once its content has scrolled.
function scrollCues(el) {
  const update = () => {
    const up = el.scrollTop > 2;
    el.classList.toggle('more-up', up);
    el.classList.toggle('more-down', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    el.parentElement.classList.toggle('scrolled', up);
  };
  el.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(el);
}
document.querySelectorAll('.scroller').forEach(scrollCues);

document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = I[el.dataset.icon]));
applyStatic();
await load();
await purge();
render();
navigator.storage?.persist?.();
// Not on localhost: a cache-first worker would serve stale files while developing.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  const updating = !!navigator.serviceWorker.controller;
  const reg = navigator.serviceWorker.register('sw.js');
  // Android resumes the app without reloading it, so check for a new version each time it comes back.
  document.addEventListener('visibilitychange', () => !document.hidden && reg.then((r) => r.update()).catch(() => {}));
  // A new version took over: reload to use it, unless a note is open.
  navigator.serviceWorker.addEventListener('controllerchange', () => updating && !ed && location.reload());
}

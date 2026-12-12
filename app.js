import { isoDate, parseIso, addDays, nextMonday, nextOccurrence, groupUpcoming, expiredDone } from './logic.js';
import * as db from './db.js';
import { strings } from './i18n.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uuid = () => crypto.randomUUID();
const svg = (d, sw = 2) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>', 2.4),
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
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  play: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>',
};

/* ---------- settings & i18n ---------- */
const defaults = { theme: 'system', lang: 'en', dict: navigator.language?.startsWith('uk') ? 'uk-UA' : 'en-US', keep: 30 };
let S = { ...defaults, ...JSON.parse(localStorage.getItem('settings') || '{}') };
const saveSettings = () => localStorage.setItem('settings', JSON.stringify(S));
const t = (k, v = {}) => (strings[S.lang][k] ?? strings.en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]);
const locale = () => (S.lang === 'uk' ? 'uk-UA' : 'en-GB');
const fmt = (iso, opts) => new Intl.DateTimeFormat(locale(), opts).format(parseIso(iso));
const today = () => isoDate(new Date());
const nowHM = () => new Date().toTimeString().slice(0, 5);
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
  document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
  document.querySelectorAll('[data-days]').forEach((el) => (el.textContent = t('days', { n: el.dataset.days })));
  document.querySelectorAll('.seg[data-key] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(S[b.parentElement.dataset.key]))));
  $('#today-label').textContent = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date());
}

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
async function purge() {
  for (const r of expiredDone(items, S.keep, Date.now())) await remove(r.id);
}

/* ---------- list ---------- */
let tab = 'up';
const listEl = $('#items');
const searchEl = $('#search');

function rowHtml(r) {
  const td = today();
  const when = `${esc(dayLabel(r.date))}${r.time ? `, ${r.time}` : ''}`;
  const meta = [];
  if (r.doneAt || r.date < td) meta.push(`<span class="${r.doneAt ? '' : 'late'}">${when}</span>`);
  else if (r.time) meta.push(`<span class="${r.date === td && r.time < nowHM() ? 'late' : ''}">${I.clock}${r.time}</span>`);
  else meta.push(`<span>${esc(t('anyTime'))}</span>`);
  if (r.audio.length) meta.push(`<span class="vn">${I.wave}${fmtDur(r.audio.reduce((s, a) => s + a.duration, 0))}</span>`);
  if (r.repeat !== 'none') meta.push(`<span>${I.repeat}${esc(t(r.repeat))}</span>`);
  const action = t(r.doneAt ? 'restore' : 'done');
  return `<div class="row-wrap${r.doneAt ? ' done' : ''}" data-id="${esc(r.id)}">
<div class="swipe-bg" aria-hidden="true"><span class="act-del">${I.trash}${esc(t('delete'))}</span><span class="act-done">${I.check}${esc(action)}</span></div>
<div class="row"><button class="check${r.doneAt ? ' on' : ''}" aria-label="${esc(t(r.doneAt ? 'restore' : 'markDone'))}"><span>${r.doneAt ? I.check : ''}</span></button>
<div class="body"><p class="title">${esc(r.text.trim() || t('voiceNote'))}</p><p class="meta">${meta.join('')}</p></div></div></div>`;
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

function render() {
  const q = searchEl.value.trim().toLowerCase();
  const match = (r) => !q || r.text.toLowerCase().includes(q);
  const up = items.filter((r) => !r.doneAt);
  const done = items.filter((r) => r.doneAt);
  $('#tab-up').textContent = `${t('upcoming')} · ${up.length}`;
  $('#tab-done').textContent = `${t('done')} · ${done.length}`;
  $('#tab-up').setAttribute('aria-pressed', String(tab === 'up'));
  $('#tab-done').setAttribute('aria-pressed', String(tab === 'done'));
  let html = '';
  if (tab === 'up') {
    html = groupUpcoming(up.filter(match), today()).map((g) => section(groupTitle(g.key), g.key === 'overdue' ? 'overdue' : '', g.items)).join('');
  } else {
    const list = done.filter(match).sort((a, b) => b.doneAt - a.doneAt);
    if (list.length) html = `<p class="hint">${esc(S.keep ? t('keptFor', { n: S.keep }) : t('keptForever'))}</p>${section(null, '', list)}`;
  }
  listEl.innerHTML = (q ? '' : backupNudge()) + (html || `<p class="empty">${esc(t(q ? 'noMatches' : tab === 'up' ? 'emptyUp' : 'emptyDone'))}</p>`);
}

async function toggleDone(id) {
  const r = items.find((x) => x.id === id);
  if (!r) return;
  if (r.doneAt) {
    await save({ ...r, doneAt: null });
    return render();
  }
  const prev = structuredClone(r);
  const nd = nextOccurrence(r.date, r.repeat, today());
  const next = nd && { ...prev, id: uuid(), date: nd, createdAt: Date.now() };
  if (next) await save(next);
  await save({ ...r, doneAt: Date.now(), repeat: 'none' }); // the repeat lives on in `next`
  render();
  toast(t(next ? 'doneNext' : 'markedDone'), t('undo'), async () => {
    if (next) await remove(next.id);
    await save(prev);
    render();
  });
}

async function confirmDelete(id) {
  const ok = await sheet({ title: t('deleteTitle'), message: t('deleteMsg'), options: [{ label: t('delete'), kind: 'danger', value: true }] });
  if (ok) { await remove(id); render(); }
}

// Swipe: left = done/restore, right = delete (with confirmation).
const THRESH = 80;
let drag = null;
let suppressClick = false;
listEl.addEventListener('pointerdown', (e) => {
  const wrap = e.target.closest('.row-wrap');
  if (wrap && e.button === 0) drag = { wrap, row: wrap.querySelector('.row'), x: e.clientX, y: e.clientY, dx: 0, locked: false };
});
listEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.locked) {
    if (Math.hypot(dx, dy) < 10) return;
    if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // vertical: let the list scroll
    drag.locked = true;
    drag.wrap.setPointerCapture(e.pointerId);
    drag.row.style.transition = 'none';
  }
  drag.dx = dx;
  drag.row.style.transform = `translateX(${dx}px)`;
  drag.wrap.dataset.dir = dx < 0 ? 'left' : 'right';
  const armed = Math.abs(dx) > THRESH;
  if (armed !== drag.wrap.classList.contains('armed')) { drag.wrap.classList.toggle('armed', armed); navigator.vibrate?.(8); }
});
const endDrag = () => {
  if (!drag) return;
  const { wrap, row, dx, locked } = drag;
  drag = null;
  if (!locked) return;
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 60);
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
listEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-act=backup]')) return exportBackup();
  const wrap = e.target.closest('.row-wrap');
  if (!wrap || suppressClick) return;
  if (e.target.closest('.check')) toggleDone(wrap.dataset.id);
  else openEditor(items.find((r) => r.id === wrap.dataset.id));
});

$('#tab-up').onclick = () => { tab = 'up'; render(); };
$('#tab-done').onclick = () => { tab = 'done'; render(); };
$('#btn-search').onclick = () => {
  searchEl.hidden = !searchEl.hidden;
  if (searchEl.hidden) searchEl.value = ''; else searchEl.focus();
  render();
};
searchEl.addEventListener('input', render);
$('#btn-new').onclick = () => openEditor(null);
$('#btn-quick-voice').onclick = () => { openEditor(null); startRecording(); };
$('#btn-settings').onclick = () => { updateSettingsInfo(); openScreen('settings'); };

/* ---------- navigation (Android back button / gesture closes screens) ---------- */
const screens = { editor: $('#editor'), settings: $('#settings') };
function openScreen(name) {
  screens[name].hidden = false;
  history.pushState({ screen: name }, '');
}
addEventListener('popstate', async () => {
  $('#sheet-root').innerHTML = '';
  if (!screens.editor.hidden && !(await closeEditor())) return;
  screens.settings.hidden = true;
  render();
});

/* ---------- editor ---------- */
let ed = null;
const edText = $('#ed-text');

function openEditor(r) {
  ed = r ? structuredClone(r) : { id: uuid(), text: '', date: today(), time: null, repeat: 'none', audio: [], createdAt: Date.now(), doneAt: null };
  edText.value = ed.text;
  setStatus(null);
  renderEditor();
  renderAudio();
  openScreen('editor');
}

function renderEditor() {
  $('#ed-date-label').textContent = dayLabel(ed.date);
  $('#ed-date').classList.toggle('late', !ed.doneAt && ed.date < today());
  $('#ed-time-label').textContent = ed.time || t('addTime');
  $('#ed-time-chip').classList.toggle('on', !!ed.time);
  $('#ed-time').value = ed.time || '';
  $('#ed-time-clear').hidden = !ed.time;
  $('#ed-repeat-label').textContent = ed.repeat === 'none' ? '' : t(ed.repeat);
  $('#ed-repeat').classList.toggle('on', ed.repeat !== 'none');
}

const bars = (id) => Array.from({ length: 32 }, (_, i) => `<i style="height:${6 + ((id.charCodeAt(i % id.length) * (i + 7)) % 20)}px"></i>`).join('');
function renderAudio() {
  stopPlayer();
  $('#ed-audio').innerHTML = ed.audio.map((a) => `<div class="voice" data-id="${esc(a.id)}">
<button class="play" aria-label="${esc(t('play'))}">${I.play}</button><div class="bars" aria-hidden="true">${bars(a.id)}</div>
<span class="dur">${fmtDur(a.duration)}</span><button class="x" aria-label="${esc(t('deleteVoice'))}">${I.x}</button></div>`).join('');
}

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
    if (ed.text.trim() || ed.audio.length) await save(ed);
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
$('#ed-time').addEventListener('change', (e) => { ed.time = e.target.value || null; renderEditor(); });
$('#ed-time').addEventListener('click', (e) => { try { e.target.showPicker(); } catch {} }); // desktop: open the picker
$('#ed-time-clear').onclick = () => { ed.time = null; renderEditor(); };
$('#ed-date').onclick = pickDate;
$('#ed-date2').onclick = pickDate;
$('#ed-repeat').onclick = async () => {
  const v = await sheet({ options: ['none', 'daily', 'weekly', 'monthly'].map((k) => ({ label: t(k), value: k, hint: ed.repeat === k ? '✓' : '' })) });
  if (v) { ed.repeat = v; renderEditor(); }
};

async function pickDate() {
  const td = today();
  const opt = (label, value) => ({ label, value, hint: fmt(value, { weekday: 'short', day: 'numeric', month: 'short' }) });
  const v = await sheet({
    options: [opt(t('today'), td), opt(t('tomorrow'), addDays(td, 1)), opt(t('nextMonday'), nextMonday(td)), opt(t('inWeek'), addDays(td, 7)),
      { label: t('pickDate'), input: 'date', value: ed.date }],
  });
  if (v) { ed.date = v; renderEditor(); }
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
$('#ed-dictate').onclick = () => {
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
};

/* voice notes */
let recording = null;
async function startRecording() {
  if (recording || !ed) return;
  if (!window.MediaRecorder) return toast(t('noRecorder'));
  stopDictation();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast(t('micDenied')); }
  const mr = new MediaRecorder(stream);
  const chunks = [];
  const started = Date.now();
  const target = ed;
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => (mr.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    const blob = new Blob(chunks, { type: mr.mimeType || 'audio/mp4' });
    if (blob.size) target.audio.push({ id: uuid(), mime: blob.type, data: await blob.arrayBuffer(), duration: Math.max(1, Math.round((Date.now() - started) / 1000)) });
    if (ed === target) renderAudio();
    resolve();
  }));
  const tick = () => setStatus(`<span class="pulse"></span>${esc(t('recording'))} ${fmtDur(Math.round((Date.now() - started) / 1000))}`);
  tick();
  recording = { mr, done, timer: setInterval(tick, 500) };
  mr.start();
  $('#ed-record').classList.add('on');
}
async function stopRecording() {
  if (!recording) return;
  const r = recording;
  recording = null;
  clearInterval(r.timer);
  $('#ed-record').classList.remove('on');
  setStatus(null);
  r.mr.stop();
  await r.done;
}
$('#ed-record').onclick = () => (recording ? stopRecording() : startRecording());

let player = null;
function stopPlayer() {
  if (!player) return;
  player.audio.pause();
  URL.revokeObjectURL(player.audio.src);
  player.el.querySelector('.play').innerHTML = I.play;
  player.el.querySelectorAll('.bars i').forEach((b) => b.classList.remove('past'));
  player = null;
}
$('#ed-audio').addEventListener('click', async (e) => {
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
  const same = player?.el === el;
  stopPlayer();
  if (same) return;
  const audio = new Audio(URL.createObjectURL(new Blob([a.data], { type: a.mime })));
  player = { audio, el };
  el.querySelector('.play').innerHTML = I.pause;
  const bs = el.querySelectorAll('.bars i');
  audio.ontimeupdate = () => {
    const p = audio.currentTime / (isFinite(audio.duration) ? audio.duration : a.duration);
    bs.forEach((b, i) => b.classList.toggle('past', i / bs.length < p));
  };
  audio.onended = stopPlayer;
  audio.play();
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
  const data = { app: 'reminders', version: 1, exportedAt: new Date().toISOString(),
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
      createdAt: Number(r.createdAt) || Date.now(), doneAt: Number(r.doneAt) || null,
      audio: (r.audio || []).map((a) => ({ id: String(a.id), mime: String(a.mime), duration: Number(a.duration) || 0, data: fromB64(a.data) })),
    }));
  } catch { return toast(t('badFile')); }
  const ok = await sheet({ title: t('import'), message: t('importConfirm', { n: list.length }), options: [{ label: t('importBtn'), value: true }] });
  if (!ok) return;
  await db.putMany(list);
  items = await db.all();
  render();
  updateSettingsInfo();
  toast(t('imported', { n: list.length }));
}

/* ---------- sheet & toast ---------- */
function sheet({ title, message, options }) {
  return new Promise((resolve) => {
    const root = $('#sheet-root');
    root.innerHTML = `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true">
${title ? `<h2>${esc(title)}</h2>` : ''}${message ? `<p>${esc(message)}</p>` : ''}
${options.map((o, i) => (o.input
    ? `<label class="opt">${esc(o.label)}<input type="${o.input}" value="${esc(o.value || '')}" aria-label="${esc(o.label)}"></label>`
    : `<button class="opt ${o.kind || ''}" data-i="${i}">${esc(o.label)}${o.hint ? `<span>${esc(o.hint)}</span>` : ''}</button>`)).join('')}
<button class="opt cancel" data-i="-1">${esc(t('cancel'))}</button></div>`;
    const done = (v) => { root.innerHTML = ''; root.onclick = root.onchange = null; resolve(v); };
    root.onclick = (e) => {
      if (e.target.classList.contains('scrim')) return done(null);
      if (e.target.matches('input')) { try { e.target.showPicker(); } catch {} return; }
      const b = e.target.closest('button[data-i]');
      if (b) done(b.dataset.i === '-1' ? null : options[b.dataset.i].value);
    };
    root.onchange = (e) => e.target.value && done(e.target.value);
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
document.addEventListener('visibilitychange', () => {
  // iOS may kill a backgrounded app: keep the open draft.
  if (document.hidden && ed && (edText.value.trim() || ed.audio.length)) save({ ...ed, text: edText.value });
  if (!document.hidden) { applyStatic(); render(); }
});

document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = I[el.dataset.icon]));
applyStatic();
items = await db.all();
await purge();
render();
navigator.storage?.persist?.();
// Not on localhost: a cache-first worker would serve stale files while developing.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');

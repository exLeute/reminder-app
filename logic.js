// Pure date/list logic, no DOM — tested by test/logic.test.mjs.
const pad = (n) => String(n).padStart(2, '0');

export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };

// Months as 'YYYY-MM'.
export const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); return isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7); };
// Monday-first calendar page: null for each blank before the 1st, then every day's ISO date.
export function monthGrid(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${ym}-${pad(i + 1)}`)];
}

export function nextMonday(iso) {
  const d = parseIso(iso);
  return addDays(iso, ((8 - d.getDay()) % 7) || 7);
}

// Next date of a repeating reminder, skipping past ones so an overdue daily doesn't spawn into the past.
export function nextOccurrence(iso, repeat, notBefore = '') {
  let next = step(iso, repeat);
  while (next && next < notBefore) next = step(next, repeat);
  return next;
}

// shortcut: monthly from the 31st clamps once and then stays on the 28th/30th; keep the original day if that matters.
function step(iso, repeat) {
  if (repeat === 'daily') return addDays(iso, 1);
  if (repeat === 'weekly') return addDays(iso, 7);
  if (repeat === 'monthly') {
    const d = parseIso(iso);
    const last = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate(); // clamp 31 Jan -> 28/29 Feb
    return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), last)));
  }
  return null;
}

// Starting order for reminders saved before manual ordering: by day, higher priority first, then time.
export const sortKey = (r) => `${r.date}|${3 - (r.priority || 0)}|${r.time || '99:99'}|${r.createdAt}`;

// Manual order is a number per reminder; a moved one takes a value between its new neighbours.
// shortcut: ~50 moves into the exact same gap exhaust float precision (ties fall back to sortKey); renumber if that ever shows.
export function between(prev, next) {
  if (prev == null && next == null) return 0;
  if (prev == null) return next - 1;
  if (next == null) return prev + 1;
  return (prev + next) / 2;
}

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || sortKey(a).localeCompare(sortKey(b));

// Order for a reminder that just got priority p: top of its priority band in `section` (the other reminders shown with it).
export function placeOrder(section, p) {
  const sorted = [...section].sort(byOrder);
  const i = sorted.findIndex((r) => (r.priority || 0) <= p);
  const at = i < 0 ? sorted.length : i;
  return between(sorted[at - 1]?.order, sorted[at]?.order);
}

// Gives reminders without an order one after all existing ones, keeping their old sorting. Returns the changed ones.
export function addMissingOrders(list) {
  const missing = list.filter((r) => typeof r.order !== 'number').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  let last = Math.max(0, ...list.filter((r) => typeof r.order === 'number').map((r) => r.order));
  for (const r of missing) r.order = ++last;
  return missing;
}

export function bucket(r, today) {
  if (r.date < today) return 'overdue';
  if (r.date === today) return 'today';
  if (r.date === addDays(today, 1)) return 'tomorrow';
  return r.date;
}

// -> [{ key: 'overdue'|'today'|'tomorrow'|'YYYY-MM-DD', items: [...] }] in display order
export function groupUpcoming(list, today) {
  const groups = new Map();
  // Sections by date (overdue, today, tomorrow, later days); manual order only inside a section.
  const rank = (r) => { const k = bucket(r, today); return { overdue: '0', today: '1', tomorrow: '2' }[k] ?? `3${k}`; };
  for (const r of [...list].sort((a, b) => rank(a).localeCompare(rank(b)) || byOrder(a, b))) {
    const k = bucket(r, today);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups].map(([key, items]) => ({ key, items }));
}

// Live mic levels (0-1, one per tick) -> n bar heights for the waveform, scaled so the loudest is 1.
export function peaksOf(levels, n = 40) {
  if (!levels.length) return null;
  const out = Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * levels.length) / n);
    return Math.max(0, ...levels.slice(a, Math.max(a + 1, Math.floor(((i + 1) * levels.length) / n))));
  });
  const max = Math.max(...out) || 1;
  return out.map((v) => Math.round((v / max) * 100) / 100);
}

export const expiredDone = (list, keepDays, now) =>
  keepDays > 0 ? list.filter((r) => r.doneAt && now - r.doneAt > keepDays * 864e5) : [];

// Workspaces. Reminders from before workspaces have no `space`: they belong to 'work'.
// One whose workspace is gone (deleted, or a backup from another phone) shows in the first workspace.
export const spaceOf = (r, spaces) => {
  const id = r.space ?? 'work';
  return spaces.some((s) => s.id === id) ? id : spaces[0].id;
};

// Checklists: ticked items sink below the open ones; unticking puts it back at the end of the open ones.
export function tick(list, id) {
  const it = list.find((c) => c.id === id);
  if (!it) return list;
  const rest = list.filter((c) => c !== it), moved = { ...it, done: !it.done };
  const at = moved.done ? rest.length : rest.findIndex((c) => c.done) === -1 ? rest.length : rest.findIndex((c) => c.done);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}
export const progress = (list = []) => [list.filter((c) => c.done).length, list.length];

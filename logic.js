// Pure date/list logic, no DOM — tested by test/logic.test.mjs.
const pad = (n) => String(n).padStart(2, '0');

export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };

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

// Timed reminders first within a day, untimed ("any time") after them.
export const sortKey = (r) => `${r.date}T${r.time || '99:99'}|${r.createdAt}`;

export function bucket(r, today) {
  if (r.date < today) return 'overdue';
  if (r.date === today) return 'today';
  if (r.date === addDays(today, 1)) return 'tomorrow';
  return r.date;
}

// -> [{ key: 'overdue'|'today'|'tomorrow'|'YYYY-MM-DD', items: [...] }] in display order
export function groupUpcoming(list, today) {
  const groups = new Map();
  for (const r of [...list].sort((a, b) => sortKey(a).localeCompare(sortKey(b)))) {
    const k = bucket(r, today);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups].map(([key, items]) => ({ key, items }));
}

export const expiredDone = (list, keepDays, now) =>
  keepDays > 0 ? list.filter((r) => r.doneAt && now - r.doneAt > keepDays * 864e5) : [];

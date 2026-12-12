// Run: node test/logic.test.mjs
import assert from 'node:assert/strict';
import { addDays, nextMonday, nextOccurrence, groupUpcoming, expiredDone } from '../logic.js';

assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(nextMonday('2026-12-12'), '2026-12-14'); // Sat -> Mon
assert.equal(nextMonday('2026-12-14'), '2026-12-21'); // Mon -> next Mon
assert.equal(nextOccurrence('2026-01-31', 'monthly'), '2026-02-28');
assert.equal(nextOccurrence('2026-12-15', 'monthly'), '2027-01-15');
assert.equal(nextOccurrence('2026-12-12', 'weekly'), '2026-12-19');
assert.equal(nextOccurrence('2026-12-12', 'none'), null);
assert.equal(nextOccurrence('2026-12-01', 'daily', '2026-12-12'), '2026-12-12'); // overdue daily lands on today
assert.equal(nextOccurrence('2026-11-30', 'weekly', '2026-12-12'), '2026-12-14');

const r = (id, date, time = null) => ({ id, date, time, createdAt: id });
const g = groupUpcoming([r(1, '2026-12-20'), r(2, '2026-12-12'), r(3, '2026-12-12', '09:00'), r(4, '2026-12-10'), r(5, '2026-12-13')], '2026-12-12');
assert.deepEqual(g.map((x) => x.key), ['overdue', 'today', 'tomorrow', '2026-12-20']);
assert.deepEqual(g[1].items.map((x) => x.id), [3, 2]); // timed before "any time"
const p = (id, priority) => ({ ...r(id, '2026-12-12'), priority });
assert.deepEqual(groupUpcoming([p(1, 0), p(2, 3), p(3, 1)], '2026-12-12')[0].items.map((x) => x.id), [2, 3, 1]); // high first

const now = Date.UTC(2026, 11, 12);
const done = [{ doneAt: now - 31 * 864e5 }, { doneAt: now - 5 * 864e5 }, { doneAt: null }];
assert.equal(expiredDone(done, 30, now).length, 1);
assert.equal(expiredDone(done, 0, now).length, 0); // 0 = keep forever
console.log('logic: all passed');

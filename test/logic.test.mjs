// Run: node test/logic.test.mjs
import assert from 'node:assert/strict';
import { addDays, nextMonday, nextOccurrence, groupUpcoming, expiredDone, between, placeOrder, addMissingOrders, peaksOf, addMonths, monthGrid, spaceOf, tick, progress } from '../logic.js';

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
assert.deepEqual(g[1].items.map((x) => x.id), [3, 2]); // no order yet: timed before "any time"

// Old data (no order): keeps its sorting, high priority first within a day, and existing orders stay untouched.
const p = (id, priority, order) => ({ ...r(id, '2026-12-12'), priority, ...(order != null && { order }) });
const old = [p(1, 0), p(2, 3), p(3, 1), p(4, 0, 7)];
assert.deepEqual(addMissingOrders(old).map((x) => x.id), [2, 3, 1]);
assert.deepEqual(old.map((x) => x.order), [10, 8, 9, 7]);
assert.deepEqual(addMissingOrders(old), []); // second run changes nothing

// Manual order wins over priority and time.
assert.deepEqual(groupUpcoming([p(1, 3, 5), p(2, 0, 1), p(3, 1, 3)], '2026-12-12')[0].items.map((x) => x.id), [2, 3, 1]);
// ...but days stay in date order even when a later day holds the lowest order value.
const o = (id, date, order) => ({ ...r(id, date), order });
assert.deepEqual(groupUpcoming([o(1, '2026-12-13', -9), o(2, '2026-12-12', -5), o(3, '2026-12-01', 4), o(4, '2026-11-30', 2), o(5, '2026-12-20', -20)], '2026-12-12')
  .map((x) => [x.key, x.items.map((i) => i.id)]), [['overdue', [4, 3]], ['today', [2]], ['tomorrow', [1]], ['2026-12-20', [5]]]);

assert.equal(between(null, null), 0);
assert.equal(between(null, 4), 3);
assert.equal(between(4, null), 5);
assert.equal(between(1, 2), 1.5);

// Setting a priority puts the reminder at the top of its band: high > medium > low > none.
const sec = [p(1, 3, 1), p(2, 3, 2), p(3, 2, 3), p(4, 0, 4), p(5, 0, 5)];
assert.equal(placeOrder(sec, 3), 0);    // above everything
assert.equal(placeOrder(sec, 2), 2.5);  // below the highs, above the existing medium
assert.equal(placeOrder(sec, 1), 3.5);  // below medium, above the regular ones
assert.equal(placeOrder(sec, 0), 3.5);  // top of the regular ones
assert.equal(placeOrder([p(1, 3, 1)], 0), 2); // nothing lower: at the end
assert.equal(placeOrder([], 2), 0);
// A high one dragged to the bottom stays there; a new medium still goes above the first regular one.
assert.equal(placeOrder([p(1, 0, 1), p(2, 3, 2)], 2), 0);

assert.equal(peaksOf([]), null);
assert.deepEqual(peaksOf([0.1, 0.2, 0.4, 0.2], 2), [0.5, 1]);       // max per chunk, loudest = 1
assert.equal(peaksOf([0.3], 40).length, 40);                        // shorter than the bar count still fills it
assert.deepEqual(peaksOf([0, 0, 0], 3), [0, 0, 0]);                 // silence doesn't divide by zero

assert.equal(addMonths('2026-12', 1), '2027-01');
assert.equal(addMonths('2026-01', -1), '2025-12');
const dec = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
assert.deepEqual(dec.slice(0, 2), [null, '2026-12-01']);
assert.equal(dec.length, 1 + 31);
assert.equal(monthGrid('2027-02').filter(Boolean).length, 28);
assert.equal(monthGrid('2026-06')[0], '2026-06-01'); // starts on a Monday: no blanks

const sp = [{ id: 'work' }, { id: 'home' }];
assert.equal(spaceOf({}, sp), 'work');                       // old reminder
assert.equal(spaceOf({ space: 'home' }, sp), 'home');
assert.equal(spaceOf({ space: 'gone' }, sp), 'work');         // deleted workspace
assert.equal(spaceOf({}, [{ id: 'home' }]), 'home');          // 'work' itself deleted
const ck = [{ id: 'a', done: false }, { id: 'b', done: false }, { id: 'c', done: true }];
assert.deepEqual(tick(ck, 'a').map((c) => c.id + +c.done), ['b0', 'c1', 'a1']);
assert.deepEqual(tick(ck, 'c').map((c) => c.id + +c.done), ['a0', 'b0', 'c0']);
assert.deepEqual(tick(tick(ck, 'a'), 'a').map((c) => c.id), ['b', 'a', 'c']);
assert.equal(ck[0].done, false); // not mutated
assert.deepEqual(progress(ck), [1, 3]);
assert.deepEqual(progress(undefined), [0, 0]);

const now = Date.UTC(2026, 11, 12);
const done = [{ doneAt: now - 31 * 864e5 }, { doneAt: now - 5 * 864e5 }, { doneAt: null }];
assert.equal(expiredDone(done, 30, now).length, 1);
assert.equal(expiredDone(done, 0, now).length, 0); // 0 = keep forever
console.log('logic: all passed');

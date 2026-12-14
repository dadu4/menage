import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../public/schedule.js';

const base = { title: 'X', type: 'recurring', startDate: '2026-12-14', assignee: 'david', alternate: false };

test('hebdomadaire lundi et jeudi avec alternance', () => {
  const t = { ...base, alternate: true, recurrence: { kind: 'weeks', every: 1, days: [1, 4] } };
  t.nextDue = S.firstOccurrence(t);
  const o = S.occurrences(t, '2026-12-14', '2026-12-24');
  assert.deepEqual(o.map((x) => `${x.date}:${x.assignee}`),
    ['2026-12-14:david', '2026-12-17:sandrine', '2026-12-21:david', '2026-12-24:sandrine']);
});

test('toutes les 2 semaines', () => {
  const t = { ...base, recurrence: { kind: 'weeks', every: 2, days: [3] } };
  t.nextDue = S.firstOccurrence(t);
  assert.deepEqual(S.occurrences(t, '2026-12-14', '2027-01-14').map((x) => x.date), ['2026-12-16', '2026-12-30', '2027-01-13']);
});

test('mensuel le 31 se cale sur la fin du mois', () => {
  const t = { ...base, startDate: '2026-12-01', recurrence: { kind: 'months', every: 1, day: 31 } };
  t.nextDue = S.firstOccurrence(t);
  assert.deepEqual(S.occurrences(t, '2026-12-01', '2027-03-31').map((x) => x.date), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
});

test('tâche en retard reste due puis repart après la date du jour', () => {
  const t = { ...base, alternate: true, recurrence: { kind: 'days', every: 3 }, nextDue: '2026-12-08' };
  assert.equal(S.dueFor([t], 'david', '2026-12-14').length, 1);
  const c = S.completeTask(t, '2026-12-14', 'david');
  assert.equal(c.nextDue, '2026-12-17');
  assert.equal(c.assignee, 'sandrine');
  assert.deepEqual(S.undoTask(c).nextDue, '2026-12-08');
});

test('tâche ponctuelle terminée', () => {
  const t = { ...base, type: 'once', nextDue: '2026-12-10' };
  const c = S.completeTask(t, '2026-12-14', 'sandrine');
  assert.equal(c.done, true);
  assert.equal(S.dueFor([c], null, '2026-12-14').length, 0);
});

test('"les deux" concerne chaque personne', () => {
  const t = { ...base, assignee: 'both', recurrence: { kind: 'days', every: 1 }, nextDue: '2026-12-14' };
  assert.equal(S.dueFor([t], 'sandrine', '2026-12-14').length, 1);
});

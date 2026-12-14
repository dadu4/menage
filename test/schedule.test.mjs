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

test('« 14 jours après la dernière fois » repart de la date de réalisation', () => {
  const t = { ...base, recurrence: { kind: 'after', every: 2, unit: 'weeks' } };
  t.nextDue = S.firstOccurrence(t);
  assert.equal(t.nextDue, '2026-12-14');
  const c = S.completeTask(t, '2026-12-18', 'david'); // fait avec 4 jours de retard
  assert.equal(c.nextDue, '2027-01-01');
  assert.deepEqual(S.occurrences(c, '2026-12-18', '2027-01-31').map((o) => o.date), ['2027-01-01', '2027-01-15', '2027-01-29']);
  assert.equal(S.describeRecurrence(t), '2 semaines après la dernière fois');
});

test('reporter puis faire reprend le calendrier normal', () => {
  const t = { ...base, recurrence: { kind: 'weeks', every: 1, days: [1] }, nextDue: '2026-12-14' };
  const p = S.postponeTask(t, '2026-12-16');
  assert.equal(S.dueFor([p], 'david', '2026-12-14').length, 0);
  assert.equal(S.completeTask(p, '2026-12-16', 'david').nextDue, '2026-12-21');
});

test('je la prends, puis l\'alternance repart vers l\'autre', () => {
  const t = { ...base, alternate: true, assignee: 'sandrine', recurrence: { kind: 'days', every: 7 }, nextDue: '2026-12-14' };
  const taken = S.takeTask(t, 'david');
  assert.equal(S.completeTask(taken, '2026-12-14', 'david').assignee, 'sandrine');
});

test('je la prends sur une tâche fixe : seulement cette fois', () => {
  const t = { ...base, assignee: 'sandrine', recurrence: { kind: 'days', every: 1 }, nextDue: '2026-12-14' };
  const taken = S.takeTask(t, 'david');
  assert.equal(S.dueFor([taken], 'david', '2026-12-14').length, 1);
  assert.equal(S.dueFor([taken], 'sandrine', '2026-12-14').length, 0);
  const o = S.occurrences(taken, '2026-12-14', '2026-12-15');
  assert.deepEqual(o.map((x) => x.assignee), ['david', 'sandrine']);
  assert.equal(S.currentAssignee(S.postponeTask(taken, '2026-12-15')), 'david');
  const done = S.completeTask(taken, '2026-12-14', 'david');
  assert.equal(S.currentAssignee(done), 'sandrine');
  assert.equal(S.currentAssignee(S.undoTask(done)), 'david');
});

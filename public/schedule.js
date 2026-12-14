// Logique de planification partagée entre l'application et le script de notifications.
// Les dates sont des chaînes "AAAA-MM-JJ" ; les calculs se font en UTC pour éviter les soucis d'heure d'été.

export const PEOPLE = [
  { id: 'david', name: 'David' },
  { id: 'sandrine', name: 'Sandrine' },
];
export const TIMEZONE = 'Europe/Zurich';

export const personName = (id) =>
  id === 'both' ? 'Les deux' : (PEOPLE.find((p) => p.id === id) || { name: '?' }).name;
export const otherPerson = (id) => (id === PEOPLE[0].id ? PEOPLE[1].id : PEOPLE[0].id);

const toUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (t) => new Date(t).toISOString().slice(0, 10);

export function todayStr(date = new Date(), tz = TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function nowTime(date = new Date(), tz = TIMEZONE) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}
export const addDays = (s, n) => fromUTC(toUTC(s) + n * 86400000);
export const diffDays = (a, b) => Math.round((toUTC(a) - toUTC(b)) / 86400000);
// 1 = lundi … 7 = dimanche
export const weekday = (s) => ((new Date(toUTC(s)).getUTCDay() + 6) % 7) + 1;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

// La date s correspond-elle à la récurrence de la tâche ?
export function matches(task, s) {
  const r = task.recurrence;
  const start = task.startDate;
  if (s < start) return false;
  if (r.kind === 'days') return diffDays(s, start) % r.every === 0;
  if (r.kind === 'weeks') {
    const monday = (x) => addDays(x, 1 - weekday(x));
    const weeks = diffDays(monday(s), monday(start)) / 7;
    return weeks % r.every === 0 && r.days.includes(weekday(s));
  }
  if (r.kind === 'months') {
    const [y, m, d] = s.split('-').map(Number);
    const [ys, ms] = start.split('-').map(Number);
    const months = (y - ys) * 12 + (m - ms);
    const target = Math.min(r.day, daysInMonth(y, m - 1));
    return months % r.every === 0 && d === target;
  }
  return false;
}

// Première occurrence strictement après la date "after".
export function nextOccurrence(task, after) {
  let s = addDays(after < task.startDate ? addDays(task.startDate, -1) : after, 1);
  for (let i = 0; i < 2000; i++, s = addDays(s, 1)) if (matches(task, s)) return s;
  return null;
}

// Première occurrence à partir de la date de début (incluse).
export function firstOccurrence(task) {
  return task.type === 'once' ? task.startDate : nextOccurrence(task, addDays(task.startDate, -1));
}

// Liste des occurrences d'une tâche entre from et to (inclus), avec la personne assignée.
// L'échéance en cours (nextDue) est toujours incluse si elle tombe avant "to", même si elle est en retard.
export function occurrences(task, from, to) {
  if (task.done || !task.nextDue) return [];
  const out = [];
  let date = task.nextDue;
  let who = task.assignee;
  let first = true;
  while (date && date <= to) {
    if (first || date >= from) out.push({ task, date, assignee: who, current: first });
    if (task.type === 'once') break;
    date = nextOccurrence(task, date);
    if (task.alternate) who = otherPerson(who);
    first = false;
  }
  return out;
}

// Calcule le nouvel état d'une tâche après l'avoir marquée comme faite.
export function completeTask(task, today, by) {
  const undo = { nextDue: task.nextDue, assignee: task.assignee, done: !!task.done, lastDone: task.lastDone || null };
  const lastDone = { date: today, by, title: task.title, undo };
  if (task.type === 'once') return { ...task, done: true, lastDone };
  const base = task.nextDue > today ? task.nextDue : today;
  return {
    ...task,
    nextDue: nextOccurrence(task, base),
    assignee: task.alternate ? otherPerson(task.assignee) : task.assignee,
    lastDone,
  };
}

export function undoTask(task) {
  const u = task.lastDone && task.lastDone.undo;
  if (!u) return task;
  return { ...task, nextDue: u.nextDue, assignee: u.assignee, done: u.done, lastDone: u.lastDone };
}

// Tâches à faire aujourd'hui ou en retard pour une personne ("both" concerne tout le monde).
export function dueFor(tasks, personId, today) {
  return tasks
    .filter((t) => !t.done && t.nextDue && t.nextDue <= today)
    .filter((t) => !personId || t.assignee === personId || t.assignee === 'both');
}

const WEEKDAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
const WEEKDAYS_LONG = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const weekdayName = (n, long = false) => (long ? WEEKDAYS_LONG : WEEKDAYS)[n - 1];

export function describeRecurrence(task) {
  if (task.type === 'once') return 'Ponctuelle';
  const r = task.recurrence;
  if (r.kind === 'days') return r.every === 1 ? 'Tous les jours' : `Tous les ${r.every} jours`;
  if (r.kind === 'weeks') {
    const days = [...r.days].sort().map((d) => weekdayName(d)).join(', ');
    return (r.every === 1 ? 'Chaque semaine' : `Toutes les ${r.every} semaines`) + ` (${days})`;
  }
  if (r.kind === 'months') {
    return (r.every === 1 ? 'Chaque mois' : `Tous les ${r.every} mois`) + ` (le ${r.day})`;
  }
  return '';
}

export function formatDate(s, today) {
  const d = diffDays(s, today);
  if (d === 0) return "Aujourd'hui";
  if (d === 1) return 'Demain';
  if (d === -1) return 'Hier';
  const [, m, day] = s.split('-').map(Number);
  const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  return `${weekdayName(weekday(s), true)} ${day} ${months[m - 1]}`;
}

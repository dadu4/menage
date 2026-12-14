import {
  PEOPLE, personName, todayStr, addDays, diffDays, weekday, weekdayName, occurrences, completeTask, undoTask,
  firstOccurrence, nextOccurrence, describeRecurrence, formatDate,
} from './schedule.js';
import { getStore, isDemo } from './store.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLAN_DAYS = 14;

const state = {
  tab: 'today',
  filter: localStorage.getItem('menage-filter') || 'all',
  me: localStorage.getItem('menage-me') || '',
  tasks: [],
};
let store;
let swReg;
let installPrompt;

// ---------- Démarrage ----------
async function start() {
  if ('serviceWorker' in navigator) {
    swReg = await navigator.serviceWorker.register('sw.js').catch(() => null);
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (state.tab === 'settings') render(); });

  try {
    store = await getStore();
    await store.init(showLogin);
  } catch (e) {
    $('#view').innerHTML = `<p class="empty">Impossible de se connecter : ${esc(e.message)}</p>`;
    return;
  }
  if (isDemo) {
    const b = $('#banner');
    b.hidden = false;
    b.textContent = 'Mode démo : les tâches restent sur cet appareil. Le partage et les notifications arrivent une fois Supabase configuré.';
  }
  $('#tabs').hidden = false;
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) { state.tab = b.dataset.tab; render(); window.scrollTo(0, 0); }
  });
  $('#add').addEventListener('click', () => openEditor());
  $('#me').addEventListener('click', () => { state.tab = 'settings'; render(); });

  store.onTasks((tasks) => {
    state.tasks = tasks.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    render();
  }, (err) => toast('Erreur de synchronisation : ' + err.message));

  if (!state.me) askWhoAmI();
  // Recalcule l'affichage au changement de jour ou au retour dans l'appli.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  if (isDemo && !localStorage.getItem('menage-demo')) seedExamples();
}

function showLogin({ sendCode, verifyCode }) {
  let email = localStorage.getItem('menage-email') || '';
  const step1 = () => {
    $('#view').innerHTML = `<form class="login" id="loginForm">
      <p>Entrez votre adresse e-mail : vous recevrez un code (ou un lien) pour vous connecter.</p>
      <input type="email" id="email" required autocomplete="email" placeholder="prenom@exemple.ch" value="${esc(email)}">
      <button class="btn">Recevoir le code</button></form>`;
    $('#loginForm').onsubmit = async (e) => {
      e.preventDefault();
      email = $('#email').value.trim();
      localStorage.setItem('menage-email', email);
      try { await sendCode(email); step2(); } catch (err) { toast(err.message); }
    };
  };
  const step2 = () => {
    $('#view').innerHTML = `<form class="login" id="codeForm">
      <p>Un e-mail a été envoyé à <strong>${esc(email)}</strong>.<br>Cliquez sur le lien qu'il contient, ou tapez le code ici :</p>
      <input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Code reçu" style="text-align:center;font-size:1.3rem;letter-spacing:.2em">
      <button class="btn">Se connecter</button>
      <button type="button" class="link" id="back">Changer d'adresse</button></form>`;
    $('#back').onclick = step1;
    $('#codeForm').onsubmit = async (e) => {
      e.preventDefault();
      try { await verifyCode(email, $('#code').value.trim()); } catch (err) { toast('Code invalide ou expiré : ' + err.message); }
    };
  };
  step1();
}

function askWhoAmI() {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form class="edit" method="dialog"><h3>Qui utilise cet appareil ?</h3>
    <p style="margin:0;color:var(--muted)">Cela sert à afficher « mon planning » et à envoyer les bonnes notifications.</p>
    <div class="actions">${PEOPLE.map((p) => `<button class="btn" value="${p.id}" style="flex:1">${esc(p.name)}</button>`).join('')}</div></form>`;
  dlg.onclose = () => { if (dlg.returnValue) setMe(dlg.returnValue); dlg.onclose = null; };
  dlg.showModal();
}

function setMe(id) {
  state.me = id;
  localStorage.setItem('menage-me', id);
  render();
}

// ---------- Rendu ----------
function render() {
  const today = todayStr();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  const me = $('#me');
  me.hidden = !state.me;
  me.textContent = state.me ? personName(state.me) : '';
  $('#add').hidden = !(state.tab === 'tasks' || state.tab === 'today' || state.tab === 'plan');
  const view = $('#view');
  if (state.tab === 'today') view.innerHTML = renderToday(today);
  else if (state.tab === 'plan') view.innerHTML = renderPlan(today);
  else if (state.tab === 'tasks') view.innerHTML = renderTasks(today);
  else view.innerHTML = renderSettings();
  bindView();
}

function filterChips() {
  const opts = [['all', 'Commun'], ...PEOPLE.map((p) => [p.id, p.name])];
  return `<div class="chips">${opts.map(([id, label]) =>
    `<button class="chip ${state.filter === id ? 'on' : ''}" data-filter="${id}">${esc(label)}</button>`).join('')}</div>`;
}

const visible = (assignee) => state.filter === 'all' || assignee === state.filter || assignee === 'both';
const whoBadge = (id) => `<span class="who ${id}">${esc(personName(id))}</span>`;

function itemRow({ task, date, assignee, current }, today, opts = {}) {
  const late = date < today;
  let sub = opts.sub ?? '';
  if (late) {
    const n = diffDays(today, date);
    sub = `En retard de ${n} jour${n > 1 ? 's' : ''} (prévue ${formatDate(date, today).toLowerCase()})`;
  }
  const check = current
    ? `<button class="check" data-done="${task.id}" aria-label="Marquer comme fait"></button>`
    : `<span class="check ghost" title="Occurrence future"></span>`;
  return `<div class="item">${check}
    <div class="main clickable" data-edit="${task.id}"><div class="title">${esc(task.title)}</div>
    ${sub ? `<div class="sub ${late ? 'late' : ''}">${esc(sub)}</div>` : ''}</div>
    ${whoBadge(assignee)}</div>`;
}

function renderToday(today) {
  const occ = state.tasks.flatMap((t) => occurrences(t, today, today)).filter((o) => o.date <= today && visible(o.assignee));
  const late = occ.filter((o) => o.date < today).sort((a, b) => a.date.localeCompare(b.date));
  const now = occ.filter((o) => o.date === today);
  const done = state.tasks.filter((t) => t.lastDone && t.lastDone.date === today && visible(t.lastDone.by));
  let html = filterChips();
  if (late.length) html += `<h2 class="late">En retard</h2><div class="list">${late.map((o) => itemRow(o, today)).join('')}</div>`;
  html += `<h2>Aujourd'hui · ${esc(formatDate(today, addDays(today, 7)))}</h2>`;
  html += now.length
    ? `<div class="list">${now.map((o) => itemRow(o, today, { sub: describeRecurrence(o.task) })).join('')}</div>`
    : `<div class="list"><p class="empty">${late.length ? 'Rien d\'autre de prévu aujourd\'hui.' : 'Rien à faire aujourd\'hui 🎉'}</p></div>`;
  if (done.length) {
    html += `<h2>Fait aujourd'hui</h2><div class="list">${done.map((t) => `<div class="item done">
      <span class="check on">✓</span><div class="main"><div class="title">${esc(t.title)}</div>
      <div class="sub">par ${esc(personName(t.lastDone.by))}</div></div>
      <button class="link" data-undo="${t.id}">Annuler</button></div>`).join('')}</div>`;
  }
  const next = state.tasks.flatMap((t) => occurrences(t, addDays(today, 1), addDays(today, 1)))
    .filter((o) => o.date > today && visible(o.assignee));
  if (next.length) html += `<h2>Demain</h2><div class="list">${next.map((o) => itemRow({ ...o, current: false }, today)).join('')}</div>`;
  return html;
}

function renderPlan(today) {
  const end = addDays(today, PLAN_DAYS - 1);
  const occ = state.tasks.flatMap((t) => occurrences(t, today, end)).filter((o) => visible(o.assignee));
  let html = filterChips();
  const late = occ.filter((o) => o.date < today);
  if (late.length) html += `<h2 class="late">En retard</h2><div class="list">${late.map((o) => itemRow(o, today)).join('')}</div>`;
  for (let i = 0; i < PLAN_DAYS; i++) {
    const d = addDays(today, i);
    const day = occ.filter((o) => o.date === d);
    html += `<h2>${esc(formatDate(d, today))}</h2>`;
    html += day.length
      ? `<div class="list">${day.map((o) => itemRow(o, today, { sub: describeRecurrence(o.task) })).join('')}</div>`
      : `<div class="list"><p class="empty small">Rien de prévu</p></div>`;
  }
  return html;
}

function renderTasks(today) {
  if (!state.tasks.length) return `<p class="empty">Aucune tâche. Appuyez sur + pour en ajouter une.</p>`;
  const active = state.tasks.filter((t) => !t.done);
  const finished = state.tasks.filter((t) => t.done);
  const row = (t) => {
    const who = t.alternate ? `Alternance, prochaine fois : ${personName(t.assignee)}` : personName(t.assignee);
    const next = t.done ? 'Terminée' : t.nextDue ? `Prochaine : ${formatDate(t.nextDue, today).toLowerCase()}` : '';
    return `<div class="item clickable" data-edit="${t.id}"><div class="main"><div class="title">${esc(t.title)}</div>
      <div class="sub ${!t.done && t.nextDue < today ? 'late' : ''}">${esc(describeRecurrence(t))} · ${esc(who)} · ${esc(next)}</div></div>
      ${whoBadge(t.assignee)}</div>`;
  };
  let html = `<h2>Toutes les tâches</h2><div class="list">${active.map(row).join('')}</div>`;
  if (finished.length) {
    html += `<h2>Tâches ponctuelles terminées</h2><div class="list">${finished.map(row).join('')}</div>
      <p style="text-align:center"><button class="link" id="purge">Supprimer les tâches terminées</button></p>`;
  }
  return html;
}

function renderSettings() {
  return `<div class="card"><strong>Qui utilise cet appareil ?</strong>
      <div class="seg">${PEOPLE.map((p) => `<button data-me="${p.id}" class="${state.me === p.id ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div></div>
    <div class="card"><strong>Notification quotidienne</strong>
      <p>Chaque jour à l'heure choisie, vous recevez la liste de vos tâches du jour et en retard.</p>
      <label class="field">Heure de la notification de ${esc(personName(state.me) || '…')}
        <input type="time" id="notifTime" step="300" ${state.me ? '' : 'disabled'}></label>
      <label class="row"><input type="checkbox" id="notifOn" ${state.me ? '' : 'disabled'}> Recevoir la notification</label>
      <button class="btn" id="enableNotif" ${state.me ? '' : 'disabled'}>Activer les notifications sur cet appareil</button>
      <p id="notifStatus"></p></div>
    ${installPrompt ? `<div class="card"><strong>Installer l'application</strong><p>Ajoute Ménage à l'écran d'accueil comme une vraie appli.</p>
      <button class="btn" id="install">Installer</button></div>` : ''}
    ${isDemo ? '' : `<div class="card"><button class="btn ghost" id="logout">Se déconnecter</button></div>`}`;
}

// ---------- Interactions ----------
function bindView() {
  const view = $('#view');
  view.onclick = async (e) => {
    const t = e.target.closest('[data-filter],[data-done],[data-undo],[data-edit],[data-me],#purge,#install,#logout,#enableNotif');
    if (!t) return;
    if (t.dataset.filter) { state.filter = t.dataset.filter; localStorage.setItem('menage-filter', state.filter); render(); }
    else if (t.dataset.done) markDone(t.dataset.done);
    else if (t.dataset.undo) undo(t.dataset.undo);
    else if (t.dataset.edit) openEditor(state.tasks.find((x) => x.id === t.dataset.edit));
    else if (t.dataset.me) setMe(t.dataset.me);
    else if (t.id === 'purge') { for (const x of state.tasks.filter((x) => x.done)) await store.deleteTask(x.id); }
    else if (t.id === 'install') { installPrompt.prompt(); installPrompt = null; }
    else if (t.id === 'logout') { await store.signOut(); location.reload(); }
    else if (t.id === 'enableNotif') enableNotifications();
  };
  if (state.tab === 'settings' && state.me) loadNotifSettings();
}

async function loadNotifSettings() {
  const p = await store.getPerson(state.me);
  const time = $('#notifTime'); const on = $('#notifOn');
  if (!time) return;
  time.value = p.notifyTime || '08:00';
  on.checked = p.notifyEnabled !== false;
  const status = $('#notifStatus');
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  status.textContent = perm === 'granted' ? 'Les notifications sont autorisées sur cet appareil.'
    : perm === 'denied' ? 'Les notifications sont bloquées pour ce site dans le navigateur.' : '';
  const save = async () => {
    await store.savePerson(state.me, { name: personName(state.me), notifyTime: time.value || '08:00', notifyEnabled: on.checked });
    toast('Réglage enregistré');
  };
  time.onchange = save; on.onchange = save;
}

async function enableNotifications() {
  try {
    await store.enableNotifications(state.me, swReg);
    await store.savePerson(state.me, { name: personName(state.me), notifyTime: $('#notifTime').value || '08:00', notifyEnabled: true });
    toast('Notifications activées sur cet appareil');
    render();
  } catch (e) { toast(e.message); }
}

async function markDone(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  const by = task.assignee === 'both' ? (state.me || 'both') : (state.me || task.assignee);
  await store.saveTask(completeTask(task, todayStr(), by));
  toast(`« ${task.title} » fait`, () => undo(id));
}

async function undo(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (task) await store.saveTask(undoTask(task));
}

let toastTimer;
function toast(msg, onUndo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${onUndo ? '<button>Annuler</button>' : ''}`;
  el.hidden = false;
  if (onUndo) el.querySelector('button').onclick = () => { el.hidden = true; onUndo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------- Éditeur de tâche ----------
function openEditor(task) {
  const today = todayStr();
  const isNew = !task;
  const t = task ? structuredClone(task) : {
    id: crypto.randomUUID(), title: '', type: 'recurring', startDate: today,
    recurrence: { kind: 'weeks', every: 1, days: [weekday(today)] },
    assignee: state.me || PEOPLE[0].id, alternate: false,
  };
  const r = { days: { kind: 'days', every: 1 }, weeks: { kind: 'weeks', every: 1, days: [weekday(t.startDate)] }, months: { kind: 'months', every: 1, day: Number(t.startDate.slice(8)) } };
  if (t.recurrence) r[t.recurrence.kind] = structuredClone(t.recurrence);
  let kind = t.recurrence ? t.recurrence.kind : 'weeks';
  const dlg = $('#dlg');

  const draw = () => {
    const rec = t.type === 'recurring';
    dlg.innerHTML = `<form class="edit" method="dialog">
      <h3>${isNew ? 'Nouvelle tâche' : 'Modifier la tâche'}</h3>
      <label class="field">Nom<input id="f-title" required maxlength="80" placeholder="Ex. Laver la douche" value="${esc(t.title)}"></label>
      <div class="seg" id="f-type"><button type="button" data-v="once" class="${!rec ? 'on' : ''}">Ponctuelle</button>
        <button type="button" data-v="recurring" class="${rec ? 'on' : ''}">Récurrente</button></div>
      ${rec ? `
        <div class="seg" id="f-kind">${[['days', 'Jours'], ['weeks', 'Semaines'], ['months', 'Mois']].map(([k, l]) =>
          `<button type="button" data-v="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${kind === 'days' ? `<div class="row">Tous les <input type="number" id="f-every" min="1" max="365" value="${r.days.every}"> jour(s)</div>` : ''}
        ${kind === 'weeks' ? `<div class="row">Toutes les <input type="number" id="f-every" min="1" max="52" value="${r.weeks.every}"> semaine(s), le :</div>
          <div class="days" id="f-days">${[1, 2, 3, 4, 5, 6, 7].map((d) =>
            `<button type="button" data-d="${d}" class="${r.weeks.days.includes(d) ? 'on' : ''}">${weekdayName(d).slice(0, 2)}</button>`).join('')}</div>` : ''}
        ${kind === 'months' ? `<div class="row">Tous les <input type="number" id="f-every" min="1" max="24" value="${r.months.every}"> mois, le
          <input type="number" id="f-day" min="1" max="31" value="${r.months.day}"></div>` : ''}
        <label class="field">À partir du<input type="date" id="f-date" value="${t.startDate}"></label>`
      : `<label class="field">Date<input type="date" id="f-date" value="${t.startDate}"></label>`}
      <label class="field">Qui s'en occupe ?
        <select id="f-who">${[...PEOPLE.map((p) => [p.id, p.name]), ['both', 'Les deux ensemble']].map(([id, n]) =>
          `<option value="${id}" ${t.assignee === id ? 'selected' : ''}>${esc(n)}${rec && t.alternate && id !== 'both' ? ' (en premier)' : ''}</option>`).join('')}</select></label>
      ${rec ? `<label class="row"><input type="checkbox" id="f-alt" ${t.alternate ? 'checked' : ''}> Alterner entre ${PEOPLE.map((p) => esc(p.name)).join(' et ')} à chaque fois</label>` : ''}
      <div class="actions">
        ${isNew ? '<span></span>' : '<button type="button" class="btn danger" id="f-del">Supprimer</button>'}
        <div class="row"><button type="button" class="btn ghost" id="f-cancel">Annuler</button><button class="btn" id="f-save">Enregistrer</button></div>
      </div></form>`;
    bindEditor();
  };

  const collect = () => {
    t.title = $('#f-title').value.trim();
    t.startDate = $('#f-date').value || today;
    t.assignee = $('#f-who').value;
    if (t.type === 'recurring') {
      t.alternate = $('#f-alt').checked && t.assignee !== 'both';
      const every = Math.max(1, parseInt($('#f-every').value, 10) || 1);
      r[kind].every = every;
      if (kind === 'months') r.months.day = Math.min(31, Math.max(1, parseInt($('#f-day').value, 10) || 1));
    } else t.alternate = false;
  };

  const bindEditor = () => {
    const form = dlg.querySelector('form');
    form.querySelector('#f-type').onclick = (e) => { const b = e.target.closest('button'); if (b) { collect(); t.type = b.dataset.v; draw(); } };
    const k = form.querySelector('#f-kind');
    if (k) k.onclick = (e) => { const b = e.target.closest('button'); if (b) { collect(); kind = b.dataset.v; draw(); } };
    const days = form.querySelector('#f-days');
    if (days) days.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = Number(b.dataset.d);
      r.weeks.days = r.weeks.days.includes(d) ? r.weeks.days.filter((x) => x !== d) : [...r.weeks.days, d].sort();
      b.classList.toggle('on');
    };
    form.querySelector('#f-cancel').onclick = () => dlg.close();
    const del = form.querySelector('#f-del');
    if (del) del.onclick = async () => {
      if (del.dataset.sure) { await store.deleteTask(t.id); dlg.close(); toast('Tâche supprimée'); }
      else { del.dataset.sure = '1'; del.textContent = 'Confirmer la suppression'; }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      collect();
      if (!t.title) { $('#f-title').focus(); return; }
      if (t.type === 'recurring' && kind === 'weeks' && !r.weeks.days.length) { toast('Choisissez au moins un jour.'); return; }
      await saveEdited(task, t, kind, r);
      dlg.close();
    };
  };

  draw();
  dlg.showModal();
  if (isNew) setTimeout(() => $('#f-title').focus(), 50);
}

async function saveEdited(original, t, kind, r) {
  const today = todayStr();
  if (t.type === 'recurring') t.recurrence = r[kind]; else delete t.recurrence;
  const scheduleChanged = !original || original.type !== t.type || original.startDate !== t.startDate
    || JSON.stringify(original.recurrence) !== JSON.stringify(t.recurrence);
  if (scheduleChanged) {
    t.done = false;
    if (t.type === 'once') t.nextDue = t.startDate;
    else {
      // Prochaine occurrence à partir d'aujourd'hui (ou de la date de début si elle est future).
      t.nextDue = t.startDate >= today ? firstOccurrence(t) : nextOccurrence(t, addDays(today, -1));
    }
  }
  t.updatedAt = new Date().toISOString();
  await store.saveTask(t);
  toast(original ? 'Tâche modifiée' : 'Tâche ajoutée');
}

// Exemples pour le mode démo.
async function seedExamples() {
  const today = todayStr();
  const mk = (title, recurrence, assignee, alternate) => {
    const t = { id: crypto.randomUUID(), title, type: 'recurring', startDate: today, recurrence, assignee, alternate };
    t.nextDue = firstOccurrence(t);
    return t;
  };
  const examples = [
    mk('Lessive', { kind: 'weeks', every: 1, days: [1, 4] }, 'david', true),
    mk('Laver les toilettes', { kind: 'weeks', every: 1, days: [6] }, 'sandrine', true),
    mk('Laver la douche', { kind: 'weeks', every: 2, days: [6] }, 'david', false),
    mk('Poussière', { kind: 'months', every: 1, day: 1 }, 'both', false),
  ];
  for (const t of examples) await store.saveTask(t);
}

start();

import {
  PEOPLE, personName, todayStr, addDays, diffDays, weekday, weekdayName, occurrences, completeTask, undoTask,
  firstOccurrence, nextOccurrence, describeRecurrence, formatDate, postponeTask, takeTask, afterDays, currentAssignee,
} from './schedule.js';
import { getStore, isDemo, shareLink } from './store.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLAN_DAYS = 14;
const UPCOMING_DAYS = 7;

const state = {
  tab: 'today',
  filter: localStorage.getItem('menage-filter') || 'all',
  me: localStorage.getItem('menage-me') || '',
  tasks: [],
  shopping: [],
  staples: [],
};
let store;
let swReg;
let installPrompt;

// ---------- Démarrage ----------
async function start() {
  if ('serviceWorker' in navigator) {
    swReg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => null);
    // Nouvelle version publiée : le nouveau service worker prend la main, on recharge l'appli une fois.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloading) { reloading = true; location.reload(); }
    });
    // Vérifie s'il existe une nouvelle version à chaque retour dans l'appli.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && swReg) swReg.update().catch(() => {}); });
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (state.tab === 'settings') render(); });

  try {
    store = await getStore();
    await store.init(showLogin);
  } catch (e) {
    $('#view').innerHTML = `<p class="empty">Impossible de joindre les données : ${esc(e.message)}</p>`;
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

  store.onTasks((items) => {
    // La liste de courses est rangée avec les tâches (kind = "shopping").
    state.shopping = items.filter((x) => x.kind === 'shopping').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    // Liste des articles habituels (une seule ligne, id "staples").
    const st = items.find((x) => x.kind === 'staples');
    state.staples = st ? st.items : DEFAULT_STAPLES;
    state.tasks = items.filter((x) => !x.kind).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    render();
  }, (err) => toast('Erreur de synchronisation : ' + err.message));

  if (!state.me) askWhoAmI();
  // Recalcule l'affichage au changement de jour ou au retour dans l'appli.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  if (isDemo && !localStorage.getItem('menage-demo')) seedExamples();
}

function showLogin(tryCode) {
  $('#view').innerHTML = `<form class="login" id="codeForm">
    <p>Entrez le code du foyer pour accéder aux tâches.<br><small>Il suffit de le faire une fois sur cet appareil.</small></p>
    <input id="code" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Code du foyer" style="text-align:center;font-size:1.2rem">
    <button class="btn">Ouvrir</button></form>`;
  $('#codeForm').onsubmit = async (e) => {
    e.preventDefault();
    try { if (!(await tryCode($('#code').value))) toast('Code incorrect'); }
    catch (err) { toast(err.message); }
  };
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
  const n = state.shopping.filter((x) => !x.done && x.list !== 'later').length;
  $('#tabs [data-tab=shop] b').textContent = n ? n : '';
  const view = $('#view');
  if (state.tab === 'today') view.innerHTML = renderToday(today);
  else if (state.tab === 'plan') view.innerHTML = renderPlan(today);
  else if (state.tab === 'tasks') view.innerHTML = renderTasks(today);
  else if (state.tab === 'shop') view.innerHTML = renderShopping();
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
  const tap = current ? `data-act="${task.id}"` : `data-edit="${task.id}"`;
  return `<div class="item ${opts.cls || ''}">${check}
    <div class="main clickable" ${tap}><div class="title">${esc(task.title)}</div>
    ${sub ? `<div class="sub ${late ? 'late' : ''}">${esc(sub)}</div>` : ''}</div>
    ${whoBadge(assignee)}</div>`;
}

function renderToday(today) {
  const occ = state.tasks.flatMap((t) => occurrences(t, today, today)).filter((o) => o.date <= today && visible(o.assignee));
  const late = occ.filter((o) => o.date < today).sort((a, b) => a.date.localeCompare(b.date));
  const now = occ.filter((o) => o.date === today);
  const done = state.tasks.filter((t) => t.lastDone && t.lastDone.date === today && visible(t.lastDone.by));
  const todo = late.length + now.length;
  let html = filterChips();
  html += `<section class="hero"><div class="hero-head"><h3>Aujourd'hui</h3>
    <span>${esc(formatDate(today, addDays(today, 7)))} · ${todo ? `${todo} à faire` : 'tout est fait'}</span></div>`;
  if (late.length) html += `<div class="list">${late.map((o) => itemRow(o, today)).join('')}</div>`;
  if (now.length) html += `<div class="list">${now.map((o) => itemRow(o, today, { sub: describeRecurrence(o.task) })).join('')}</div>`;
  if (!todo) html += `<div class="list"><p class="empty">Rien à faire aujourd'hui 🎉</p></div>`;
  if (done.length) {
    html += `<div class="list">${done.map((t) => `<div class="item done">
      <span class="check on">✓</span><div class="main"><div class="title">${esc(t.title)}</div>
      <div class="sub">fait par ${esc(personName(t.lastDone.by))}</div></div>
      <button class="link" data-undo="${t.id}">Annuler</button></div>`).join('')}</div>`;
  }
  html += `<p class="hint">Touchez une tâche pour la reporter ou la prendre.</p></section>`;

  const end = addDays(today, UPCOMING_DAYS);
  const next = state.tasks.flatMap((t) => occurrences(t, addDays(today, 1), end))
    .filter((o) => o.date > today && visible(o.assignee));
  html += `<h2>Prochaines tâches</h2>`;
  if (!next.length) html += `<div class="list"><p class="empty small">Rien de prévu cette semaine</p></div>`;
  for (let i = 1; i <= UPCOMING_DAYS; i++) {
    const d = addDays(today, i);
    const day = next.filter((o) => o.date === d);
    if (!day.length) continue;
    html += `<h4 class="day">${esc(formatDate(d, today))}</h4><div class="list soft">${day.map((o) => itemRow(o, today, { cls: 'compact' })).join('')}</div>`;
  }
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

// Deux listes : « À acheter » (urgent) et « Pas urgent » (on prend quand on passe au magasin).
const isLater = (x) => x.list === 'later';
const DEFAULT_STAPLES = ['Fruits', 'Légumes', 'Pain', 'Fromage', 'Lait', 'Œufs', 'Beurre', 'Yaourts', 'Viande', 'Pâtes / riz', 'Café', 'Papier toilette'];
const norm = (x) => x.trim().toLowerCase();

function openStaples() {
  const dlg = $('#dlg');
  const inList = new Set(state.shopping.filter((x) => !x.done).map((x) => norm(x.name)));
  const picked = new Set();
  let editing = false;
  const draw = () => {
    dlg.innerHTML = `<form class="edit" method="dialog" id="stForm">
      <h3>Articles habituels</h3>
      <p class="sub" style="margin:0;color:var(--muted)">${editing ? 'Ajoutez ou retirez des articles de cette liste.' : 'Cochez ce qu\'il faut acheter cette fois.'}</p>
      <div class="staples">${state.staples.map((name, i) => {
        const already = inList.has(norm(name));
        return editing
          ? `<div class="staple"><span>${esc(name)}</span><button type="button" class="link" data-rm="${i}" aria-label="Retirer">✕</button></div>`
          : `<button type="button" class="staple ${picked.has(name) ? 'on' : ''}" data-pick="${i}" ${already ? 'disabled' : ''}>
              ${esc(name)}${already ? '<small>déjà dans la liste</small>' : ''}</button>`;
      }).join('')}</div>
      ${editing ? `<div class="row"><input id="stNew" maxlength="40" placeholder="Nouvel article habituel" style="flex:1"><button type="button" class="btn ghost" id="stAdd">Ajouter</button></div>` : ''}
      <div class="actions">
        <button type="button" class="link" id="stEdit">${editing ? '← Retour' : 'Modifier la liste'}</button>
        <div class="row"><button type="button" class="btn ghost" id="stClose">Fermer</button>
        ${editing ? '' : `<button class="btn" id="stOk" ${picked.size ? '' : 'disabled'}>Ajouter ${picked.size || ''}</button>`}</div>
      </div></form>`;
    const f = dlg.querySelector('form');
    f.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pick) { const n = state.staples[b.dataset.pick]; picked.has(n) ? picked.delete(n) : picked.add(n); draw(); }
      else if (b.dataset.rm) { await saveStaples(state.staples.filter((_, i) => i !== Number(b.dataset.rm))); draw(); }
      else if (b.id === 'stAdd') {
        const n = $('#stNew').value.trim();
        if (n && !state.staples.some((x) => norm(x) === norm(n))) await saveStaples([...state.staples, n]);
        draw(); $('#stNew').focus();
      }
      else if (b.id === 'stEdit') { editing = !editing; draw(); }
      else if (b.id === 'stClose') dlg.close();
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (editing) { $('#stAdd').click(); return; }
      for (const name of picked) {
        await store.saveTask({ id: crypto.randomUUID(), kind: 'shopping', name, list: 'now', addedBy: state.me || '', done: false, createdAt: new Date().toISOString() });
      }
      dlg.close();
      toast(`${picked.size} article${picked.size > 1 ? 's' : ''} ajouté${picked.size > 1 ? 's' : ''}`);
    };
  };
  draw();
  dlg.showModal();
}

async function saveStaples(items) {
  state.staples = items;
  await store.saveTask({ id: 'staples', kind: 'staples', items });
}

function renderShopping() {
  const now = state.shopping.filter((x) => !x.done && !isLater(x));
  const later = state.shopping.filter((x) => !x.done && isLater(x));
  const bought = state.shopping.filter((x) => x.done);
  const row = (x) => `<div class="item ${x.done ? 'done' : ''}">
    <button class="check ${x.done ? 'on' : ''}" data-buy="${x.id}" aria-label="Acheté">${x.done ? '✓' : ''}</button>
    <div class="main"><div class="title">${esc(x.name)}</div>${x.addedBy ? `<div class="sub">ajouté par ${esc(personName(x.addedBy))}</div>` : ''}</div>
    ${x.done ? '' : `<button class="move" data-move="${x.id}">${isLater(x) ? '↑ Urgent' : '↓ Plus tard'}</button>`}
    <button class="link" data-unshop="${x.id}" aria-label="Supprimer">✕</button></div>`;
  return `<form class="shop-add" id="shopForm"><input id="shopName" maxlength="60" placeholder="Ex. produit WC, éponges…" autocomplete="off">
      <button class="btn">Ajouter</button>
      <div class="seg" id="shopList"><button type="button" data-v="now" class="${state.shopList !== 'later' ? 'on' : ''}">À acheter</button>
        <button type="button" data-v="later" class="${state.shopList === 'later' ? 'on' : ''}">Pas urgent</button></div></form>
    <button class="btn ghost wide" id="staplesBtn">Ajouter des articles habituels</button>
    <h2>À acheter</h2>
    <div class="list">${now.length ? now.map(row).join('') : '<p class="empty small">Rien d\'urgent</p>'}</div>
    <h2>Pas urgent <small>· à prendre au prochain passage</small></h2>
    <div class="list">${later.length ? later.map(row).join('') : '<p class="empty small">Rien pour l\'instant</p>'}</div>
    ${bought.length ? `<h2>Acheté</h2><div class="list">${bought.map(row).join('')}</div>
      <p style="text-align:center"><button class="link" id="clearShop">Vider les articles achetés</button></p>` : ''}`;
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
    ${isDemo ? '' : `<div class="card"><strong>Ajouter un autre appareil</strong>
      <p>Ouvrez ce lien sur l'autre téléphone ou ordinateur : il contient le code du foyer. Ne le partagez qu'entre vous.</p>
      <input readonly id="shareLink" value="${esc(shareLink())}">
      <button class="btn ghost" id="copyLink">Copier le lien</button></div>
      <div class="card"><button class="btn ghost" id="logout">Oublier le code sur cet appareil</button></div>`}`;
}

// ---------- Interactions ----------
function bindView() {
  const view = $('#view');
  view.onclick = async (e) => {
    const t = e.target.closest('[data-filter],[data-done],[data-undo],[data-edit],[data-act],[data-buy],[data-unshop],[data-move],#clearShop,#staplesBtn,[data-me],#purge,#install,#logout,#enableNotif,#copyLink');
    if (!t) return;
    if (t.dataset.filter) { state.filter = t.dataset.filter; localStorage.setItem('menage-filter', state.filter); render(); }
    else if (t.dataset.done) markDone(t.dataset.done);
    else if (t.dataset.undo) undo(t.dataset.undo);
    else if (t.dataset.edit) openEditor(state.tasks.find((x) => x.id === t.dataset.edit));
    else if (t.dataset.act) openActions(t.dataset.act);
    else if (t.dataset.buy) {
      const x = state.shopping.find((i) => i.id === t.dataset.buy);
      if (x) await store.saveTask({ ...x, done: !x.done });
    }
    else if (t.dataset.unshop) await store.deleteTask(t.dataset.unshop);
    else if (t.dataset.move) {
      const x = state.shopping.find((i) => i.id === t.dataset.move);
      if (x) await store.saveTask({ ...x, list: isLater(x) ? 'now' : 'later' });
    }
    else if (t.id === 'staplesBtn') openStaples();
    else if (t.id === 'clearShop') { for (const x of state.shopping.filter((i) => i.done)) await store.deleteTask(x.id); }
    else if (t.dataset.me) setMe(t.dataset.me);
    else if (t.id === 'purge') { for (const x of state.tasks.filter((x) => x.done)) await store.deleteTask(x.id); }
    else if (t.id === 'install') { installPrompt.prompt(); installPrompt = null; }
    else if (t.id === 'logout') { await store.signOut(); location.reload(); }
    else if (t.id === 'enableNotif') enableNotifications();
    else if (t.id === 'copyLink') {
      try { await navigator.clipboard.writeText(shareLink()); toast('Lien copié'); }
      catch (_) { $('#shareLink').select(); toast('Sélectionnez et copiez le lien'); }
    }
  };
  if (state.tab === 'settings' && state.me) loadNotifSettings();
  const shop = $('#shopForm');
  const shopList = $('#shopList');
  if (shopList) shopList.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.shopList = b.dataset.v;
    shopList.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('#shopName').focus();
  };
  if (shop) shop.onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#shopName').value.trim();
    if (!name) return;
    await store.saveTask({ id: crypto.randomUUID(), kind: 'shopping', name, list: state.shopList === 'later' ? 'later' : 'now', addedBy: state.me || '', done: false, createdAt: new Date().toISOString() });
    $('#shopName') && $('#shopName').focus();
  };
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

function openActions(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  const today = todayStr();
  const from = task.nextDue > today ? task.nextDue : today;
  const who = currentAssignee(task);
  const canTake = state.me && who !== state.me && who !== 'both';
  const dlg = $('#dlg');
  dlg.innerHTML = `<form class="edit" method="dialog">
    <h3>${esc(task.title)}</h3>
    <p class="sub" style="margin:0;color:var(--muted)">${esc(personName(who))} · prévue ${esc(formatDate(task.nextDue, today).toLowerCase())}</p>
    <button class="btn" value="done">✓ C'est fait</button>
    ${canTake ? `<button class="btn ghost" value="take">🙋 Je la prends</button>` : ''}
    <strong style="margin-top:4px">Reporter à…</strong>
    <div class="postpone">
      <button class="btn ghost" value="p1">${today === from ? 'Demain' : '+1 jour'}</button>
      <button class="btn ghost" value="p2">Dans 2 jours</button>
      <button class="btn ghost" value="p7">Dans 1 semaine</button>
    </div>
    <div class="row"><input type="date" id="a-date" min="${addDays(today, 1)}" value="${addDays(from, 1)}" style="flex:1">
      <button class="btn ghost" value="pd">Reporter</button></div>
    <div class="actions"><button class="link" value="edit">Modifier la tâche</button><button class="btn ghost" value="">Fermer</button></div>
  </form>`;
  dlg.onclose = async () => {
    dlg.onclose = null;
    const v = dlg.returnValue;
    if (v === 'done') return markDone(id);
    if (v === 'edit') return openEditor(task);
    if (v === 'take') {
      await store.saveTask(takeTask(task, state.me));
      return toast(`Vous prenez « ${task.title} »`, () => store.saveTask(task));
    }
    if (v && v.startsWith('p')) {
      const date = v === 'pd' ? dlg.querySelector('#a-date').value : addDays(from, Number(v.slice(1)));
      if (!date) return;
      await store.saveTask(postponeTask(task, date));
      toast(`Reportée à ${formatDate(date, today).toLowerCase()}`, () => store.saveTask(task));
    }
  };
  dlg.returnValue = '';
  dlg.showModal();
}

async function markDone(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  const by = state.me || currentAssignee(task);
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
  const r = { after: { kind: 'after', every: 2, unit: 'weeks' }, days: { kind: 'days', every: 1 }, weeks: { kind: 'weeks', every: 1, days: [weekday(t.startDate)] }, months: { kind: 'months', every: 1, day: Number(t.startDate.slice(8)) } };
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
        <div class="seg" id="f-kind">${[['days', 'Jours'], ['weeks', 'Semaines'], ['months', 'Mois'], ['after', 'Après fait']].map(([k, l]) =>
          `<button type="button" data-v="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${kind === 'days' ? `<div class="row">Tous les <input type="number" id="f-every" min="1" max="365" value="${r.days.every}"> jour(s)</div>` : ''}
        ${kind === 'weeks' ? `<div class="row">Toutes les <input type="number" id="f-every" min="1" max="52" value="${r.weeks.every}"> semaine(s), le :</div>
          <div class="days" id="f-days">${[1, 2, 3, 4, 5, 6, 7].map((d) =>
            `<button type="button" data-d="${d}" class="${r.weeks.days.includes(d) ? 'on' : ''}">${weekdayName(d).slice(0, 2)}</button>`).join('')}</div>` : ''}
        ${kind === 'after' ? `<div class="row"><input type="number" id="f-every" min="1" max="365" value="${r.after.every}">
          <select id="f-unit" style="width:auto"><option value="days" ${r.after.unit === 'days' ? 'selected' : ''}>jour(s)</option>
          <option value="weeks" ${r.after.unit === 'weeks' ? 'selected' : ''}>semaine(s)</option></select> après la dernière fois</div>
          <p class="sub" style="margin:0;color:var(--muted)">La prochaine date se calcule à partir du jour où la tâche est faite.</p>` : ''}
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
      if (kind === 'after') r.after.unit = $('#f-unit').value;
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
    else if (kind === 'after') {
      // Si elle a déjà été faite, on compte depuis ce jour-là ; sinon elle est due à la date de début.
      const last = original && original.lastDone && original.lastDone.date;
      t.nextDue = last ? addDays(last, afterDays(t.recurrence)) : (t.startDate >= today ? t.startDate : today);
    } else {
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
    mk('Laver la douche', { kind: 'after', every: 2, unit: 'weeks' }, 'david', false),
    mk('Poussière', { kind: 'months', every: 1, day: 1 }, 'both', false),
  ];
  for (const t of examples) await store.saveTask(t);
}

start();

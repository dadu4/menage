// Envoie la notification quotidienne à chaque personne dont l'heure est passée (lancé par GitHub Actions).
import { createClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import { PEOPLE, todayStr, nowTime, dueFor } from '../public/schedule.js';

const { SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY || !VAPID_PRIVATE_KEY) {
  console.log('Secrets pas encore configurés : rien à faire (voir README).');
  process.exit(0);
}
webpush.setVapidDetails('https://github.com/dadu4/menage', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const today = todayStr();
const now = nowTime();
const tasks = check(await sb.from('menage_tasks').select('data')).map((r) => r.data);
const people = Object.fromEntries(check(await sb.from('menage_people').select('id, data')).map((r) => [r.id, r.data]));
const subs = check(await sb.from('menage_push').select('endpoint, person, subscription'));
const force = process.env.FORCE === 'true';

for (const person of PEOPLE) {
  const p = people[person.id] || {};
  const mine = subs.filter((s) => s.person === person.id);
  if (!mine.length || p.notifyEnabled === false || !p.notifyTime) continue;
  if (!force && (now < p.notifyTime || p.lastNotified === today)) continue;

  const due = dueFor(tasks, person.id, today);
  check(await sb.from('menage_people').upsert({ id: person.id, data: { ...p, lastNotified: today } }));
  if (!due.length && !force) { console.log(`${person.name} : rien à faire aujourd'hui`); continue; }

  const payload = JSON.stringify({
    title: due.length ? `${person.name}, ${due.length} tâche${due.length > 1 ? 's' : ''} aujourd'hui` : `${person.name}, rien à faire aujourd'hui`,
    body: due.map((t) => (t.nextDue < today ? `${t.title} (en retard)` : t.title)).join(', ') || 'Profitez-en !',
  });
  let ok = 0;
  for (const s of mine) {
    try {
      await webpush.sendNotification(s.subscription, payload, { TTL: 43200, urgency: 'high' });
      ok++;
    } catch (err) {
      // Appareil qui n'existe plus (appli désinstallée, notifications coupées…) : on l'oublie.
      if (err.statusCode === 404 || err.statusCode === 410) await sb.from('menage_push').delete().eq('endpoint', s.endpoint);
      else console.error(`${person.name} : échec d'envoi (${err.statusCode || err.message})`);
    }
  }
  console.log(`${person.name} : ${ok}/${mine.length} appareil(s) notifié(s)`);
}

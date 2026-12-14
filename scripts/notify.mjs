// Envoie la notification quotidienne à chaque personne dont l'heure est passée (lancé par GitHub Actions).
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { PEOPLE, todayStr, nowTime, dueFor } from '../public/schedule.js';

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.log('Secret FIREBASE_SERVICE_ACCOUNT absent : rien à faire.');
  process.exit(0);
}
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();
const messaging = getMessaging();

const today = todayStr();
const now = nowTime();
const tasks = (await db.collection('tasks').get()).docs.map((d) => d.data());

for (const person of PEOPLE) {
  const ref = db.collection('people').doc(person.id);
  const p = (await ref.get()).data() || {};
  const tokens = p.tokens || [];
  if (!tokens.length || p.notifyEnabled === false || !p.notifyTime) continue;
  if (now < p.notifyTime || p.lastNotified === today) continue;

  const due = dueFor(tasks, person.id, today);
  await ref.set({ lastNotified: today }, { merge: true });
  if (!due.length) { console.log(`${person.name} : rien à faire aujourd'hui`); continue; }

  const title = `${person.name}, ${due.length} tâche${due.length > 1 ? 's' : ''} aujourd'hui`;
  const body = due.map((t) => (t.nextDue < today ? `${t.title} (en retard)` : t.title)).join(', ');
  const res = await messaging.sendEachForMulticast({ tokens, data: { title, body }, webpush: { headers: { Urgency: 'high', TTL: '43200' } } });

  // Retire les appareils qui ne sont plus valides (appli désinstallée, notifications coupées…).
  const dead = res.responses.map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code || '') ? tokens[i] : null)).filter(Boolean);
  if (dead.length) await ref.update({ tokens: FieldValue.arrayRemove(...dead) });
  console.log(`${person.name} : ${res.successCount} envoyée(s), ${res.failureCount} échec(s)`);
}

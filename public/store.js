// Stockage des données : Supabase (partagé entre les appareils) ou, sans configuration, le navigateur (mode démo).
const cfg = window.APP_CONFIG || {};
export const isDemo = !cfg.supabaseUrl || !cfg.supabaseKey;

let api;

function makeLocalStore() {
  const KEY = 'menage-demo';
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{"tasks":{},"people":{}}');
  const save = (db) => { localStorage.setItem(KEY, JSON.stringify(db)); listeners.forEach((f) => f()); };
  const listeners = new Set();
  return {
    async init() { return { email: 'demo' }; },
    onTasks(cb) {
      const f = () => cb(Object.values(load().tasks));
      listeners.add(f); f();
      return () => listeners.delete(f);
    },
    async saveTask(t) { const db = load(); db.tasks[t.id] = t; save(db); },
    async deleteTask(id) { const db = load(); delete db.tasks[id]; save(db); },
    async getPerson(id) { return load().people[id] || {}; },
    async savePerson(id, data) { const db = load(); db.people[id] = { ...(db.people[id] || {}), ...data }; save(db); },
    async enableNotifications() { throw new Error('Les notifications nécessitent la configuration Supabase (voir le guide).'); },
    async signOut() {},
  };
}

const b64ToBytes = (s) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function makeSupabaseStore() {
  // Bibliothèque Supabase 2.120.0 copiée dans le dépôt (fonctionne aussi hors ligne).
  await new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = 'vendor/supabase.js'; el.onload = res; el.onerror = () => rej(new Error('Bibliothèque Supabase introuvable'));
    document.head.append(el);
  });
  const { createClient } = window.supabase;
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, detectSessionInUrl: true } });
  const CACHE = 'menage-cache-tasks';

  return {
    // onNeedLogin reçoit { sendCode(email), verifyCode(email, code) } et attend la connexion.
    async init(onNeedLogin) {
      const { data } = await sb.auth.getSession();
      if (data.session) return data.session.user;
      const signedIn = new Promise((res) => {
        const { data: sub } = sb.auth.onAuthStateChange((_e, session) => { if (session) { sub.subscription.unsubscribe(); res(session.user); } });
      });
      onNeedLogin({
        sendCode: async (email) => check(await sb.auth.signInWithOtp({
          email, options: { emailRedirectTo: location.origin + location.pathname },
        })),
        verifyCode: async (email, token) => check(await sb.auth.verifyOtp({ email, token, type: 'email' })),
      });
      return signedIn;
    },
    onTasks(cb, onError) {
      try { cb(JSON.parse(localStorage.getItem(CACHE) || '[]')); } catch (_) { /* cache illisible */ }
      const refresh = async () => {
        const { data, error } = await sb.from('menage_tasks').select('data');
        if (error) { onError && onError(error); return; }
        const tasks = data.map((r) => r.data);
        localStorage.setItem(CACHE, JSON.stringify(tasks));
        cb(tasks);
      };
      refresh();
      const channel = sb.channel('menage-tasks')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'menage_tasks' }, refresh)
        .subscribe();
      // Au retour dans l'appli, on resynchronise (la connexion temps réel peut avoir été coupée).
      document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
      window.addEventListener('online', refresh);
      this.refresh = refresh;
      return () => sb.removeChannel(channel);
    },
    async saveTask(t) {
      check(await sb.from('menage_tasks').upsert({ id: t.id, data: t, updated_at: new Date().toISOString() }));
      this.refresh && this.refresh();
    },
    async deleteTask(id) {
      check(await sb.from('menage_tasks').delete().eq('id', id));
      this.refresh && this.refresh();
    },
    async getPerson(id) {
      const row = check(await sb.from('menage_people').select('data').eq('id', id).maybeSingle());
      return row ? row.data : {};
    },
    async savePerson(id, data) {
      const current = await this.getPerson(id);
      check(await sb.from('menage_people').upsert({ id, data: { ...current, ...data } }));
    },
    async enableNotifications(personId, registration) {
      if (!registration || !('PushManager' in window)) throw new Error('Ce navigateur ne gère pas les notifications push.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notifications refusées. Autorisez-les dans les réglages du navigateur.');
      const sub = (await registration.pushManager.getSubscription())
        || (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.vapidPublicKey) }));
      const json = sub.toJSON();
      check(await sb.from('menage_push').upsert({ endpoint: json.endpoint, person: personId, subscription: json }));
    },
    async signOut() { await sb.auth.signOut(); localStorage.removeItem(CACHE); },
  };
}

export async function getStore() {
  if (!api) api = isDemo ? makeLocalStore() : await makeSupabaseStore();
  return api;
}

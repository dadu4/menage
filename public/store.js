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

// Code secret du foyer : donné une fois (lien ?code=… ou saisie), puis gardé sur l'appareil.
const CODE_KEY = 'menage-code';
export const getCode = () => localStorage.getItem(CODE_KEY) || '';
export const shareLink = () => `${location.origin}${location.pathname}?code=${encodeURIComponent(getCode())}`;

async function makeSupabaseStore() {
  // Bibliothèque Supabase 2.120.0 copiée dans le dépôt (fonctionne aussi hors ligne).
  await new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = 'vendor/supabase.js'; el.onload = res; el.onerror = () => rej(new Error('Bibliothèque Supabase introuvable'));
    document.head.append(el);
  });
  const fromUrl = new URLSearchParams(location.search).get('code');
  if (fromUrl) {
    localStorage.setItem(CODE_KEY, fromUrl.trim());
    history.replaceState(null, '', location.pathname);
  }
  let sb;
  const connect = () => {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-menage-code': getCode() } },
    });
  };
  const codeOk = async () => {
    if (!getCode()) return false;
    connect();
    const { data, error } = await sb.rpc('menage_check');
    if (error) throw new Error(error.message);
    return data === true;
  };
  const CACHE = 'menage-cache-tasks';

  return {
    // onNeedCode(tryCode) affiche la saisie du code ; tryCode(code) renvoie vrai si le code est bon.
    async init(onNeedCode) {
      try { if (await codeOk()) return true; }
      catch (e) { if (getCode() && localStorage.getItem(CACHE)) return true; throw e; } // hors ligne : on continue avec le cache
      return new Promise((resolve) => onNeedCode(async (code) => {
        localStorage.setItem(CODE_KEY, code.trim());
        if (await codeOk()) { resolve(true); return true; }
        localStorage.removeItem(CODE_KEY);
        return false;
      }));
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
      // Resynchronise au retour dans l'appli et toutes les 20 s quand elle est ouverte.
      document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
      window.addEventListener('online', refresh);
      const timer = setInterval(() => { if (!document.hidden) refresh(); }, 20000);
      this.refresh = refresh;
      return () => clearInterval(timer);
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
    async signOut() { localStorage.removeItem(CODE_KEY); localStorage.removeItem(CACHE); },
  };
}

export async function getStore() {
  if (!api) api = isDemo ? makeLocalStore() : await makeSupabaseStore();
  return api;
}

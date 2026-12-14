// Stockage des données : Firebase (partagé entre les appareils) ou, sans configuration, le navigateur (mode démo).
const FB = 'https://www.gstatic.com/firebasejs/13.5.0/';
const cfg = window.FIREBASE_CONFIG || {};
export const isDemo = !cfg.apiKey;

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
    async enableNotifications() { throw new Error('Les notifications nécessitent la configuration Firebase (voir le guide).'); },
    async signOut() {},
  };
}

async function makeFirebaseStore() {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(FB + 'firebase-app.js'),
    import(FB + 'firebase-auth.js'),
    import(FB + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(cfg);
  const a = auth.getAuth(app);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache() });

  return {
    async init(onNeedLogin) {
      await auth.getRedirectResult(a).catch(() => {});
      const user = await new Promise((res) => { const off = auth.onAuthStateChanged(a, (u) => { off(); res(u); }); });
      if (user) return user;
      await onNeedLogin(async () => {
        const provider = new auth.GoogleAuthProvider();
        try { await auth.signInWithPopup(a, provider); }
        catch (e) { await auth.signInWithRedirect(a, provider); }
      });
      return new Promise((res) => { const off = auth.onAuthStateChanged(a, (u) => { if (u) { off(); res(u); } }); });
    },
    onTasks(cb, onError) {
      return fs.onSnapshot(fs.collection(db, 'tasks'),
        (snap) => cb(snap.docs.map((d) => d.data())),
        (err) => onError && onError(err));
    },
    async saveTask(t) { await fs.setDoc(fs.doc(db, 'tasks', t.id), JSON.parse(JSON.stringify(t))); },
    async deleteTask(id) { await fs.deleteDoc(fs.doc(db, 'tasks', id)); },
    async getPerson(id) { const s = await fs.getDoc(fs.doc(db, 'people', id)); return s.exists() ? s.data() : {}; },
    async savePerson(id, data) { await fs.setDoc(fs.doc(db, 'people', id), data, { merge: true }); },
    async enableNotifications(personId, registration) {
      const m = await import(FB + 'firebase-messaging.js');
      if (!(await m.isSupported())) throw new Error("Ce navigateur ne gère pas les notifications push.");
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notifications refusées. Autorisez-les dans les réglages du navigateur.');
      const token = await m.getToken(m.getMessaging(app), { vapidKey: cfg.vapidKey, serviceWorkerRegistration: registration });
      await fs.setDoc(fs.doc(db, 'people', personId), { tokens: fs.arrayUnion(token) }, { merge: true });
      return token;
    },
    async signOut() { await auth.signOut(a); },
  };
}

export async function getStore() {
  if (!api) api = isDemo ? makeLocalStore() : await makeFirebaseStore();
  return api;
}

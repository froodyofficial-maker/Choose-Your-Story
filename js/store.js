// Data layer. Same API whether we're talking to Firebase (shared with everyone)
// or to IndexedDB (demo mode, this browser only).
//
// Data model
//   stories/{storyId}                 → story info (title, author, start page, published…)
//   stories/{storyId}/pages/{pageId}  → one sheet of paper (drawing, images, text boxes, choices)
//
// Pictures and drawings are stored inline as compressed data URLs so the whole
// thing runs on Firebase's free Spark plan (no Cloud Storage needed).

import { firebaseConfig } from './firebase-config.js';
import { uid as rid } from './util.js';

const FIREBASE_VERSION = '12.19.0';
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

export function isFirebaseConfigured() {
  const k = firebaseConfig && firebaseConfig.apiKey;
  return !!k && !/^YOUR_/i.test(k);
}

let storePromise;
export function getStore() {
  if (!storePromise) {
    storePromise = isFirebaseConfigured() ? firebaseStore() : localStore();
    storePromise.catch(() => { storePromise = null; }); // allow retry after an error
  }
  return storePromise;
}

const byUpdated = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);

/* ───────────────────────────── Firebase ───────────────────────────── */

async function firebaseStore() {
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-firestore.js`),
    import(`${CDN}/firebase-auth.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const db = fs.getFirestore(app);
  const auth = au.getAuth(app);

  // Everyone gets a silent anonymous account, so the rules can tell who owns which story.
  const user = await new Promise((resolve, reject) => {
    const stop = au.onAuthStateChanged(auth, (u) => {
      if (u) { stop(); resolve(u); }
      else au.signInAnonymously(auth).catch((e) => { stop(); reject(e); });
    }, reject);
  });

  const storyRef = (id) => fs.doc(db, 'stories', id);
  const pagesCol = (id) => fs.collection(db, 'stories', id, 'pages');

  async function list(field, value) {
    const base = fs.collection(db, 'stories');
    const toList = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    try {
      return toList(await fs.getDocs(fs.query(base, fs.where(field, '==', value), fs.orderBy('updatedAt', 'desc'), fs.limit(200))));
    } catch (e) {
      if (e.code !== 'failed-precondition') throw e;
      console.warn('Firestore index missing — sorting in the browser instead. Run `firebase deploy --only firestore` to add it.', e);
      return toList(await fs.getDocs(fs.query(base, fs.where(field, '==', value), fs.limit(200)))).sort(byUpdated);
    }
  }

  return {
    mode: 'firebase',
    uid: user.uid,
    listPublished: () => list('published', true),
    listMine: () => list('ownerUid', user.uid),

    async getStory(id) {
      let snap;
      try { snap = await fs.getDoc(storyRef(id)); }
      catch (e) { if (e.code === 'permission-denied') return null; throw e; }
      if (!snap.exists()) return null;
      const ps = await fs.getDocs(pagesCol(id));
      const pages = {};
      ps.forEach((d) => { pages[d.id] = { ...d.data(), id: d.id }; });
      return { meta: { ...snap.data(), id }, pages };
    },

    // `pages` = only the pages that changed. `removed` = page ids to delete.
    async saveStory(meta, pages, removed = []) {
      const { id, ...data } = meta;
      await fs.setDoc(storyRef(id), data); // story doc first: page rules check its owner
      await Promise.all([
        ...Object.values(pages).map(({ id: pid, ...pd }) => fs.setDoc(fs.doc(db, 'stories', id, 'pages', pid), pd)),
        ...removed.map((pid) => fs.deleteDoc(fs.doc(db, 'stories', id, 'pages', pid))),
      ]);
    },

    async deleteStory(id) {
      const ps = await fs.getDocs(pagesCol(id));
      await Promise.all(ps.docs.map((d) => fs.deleteDoc(d.ref)));
      await fs.deleteDoc(storyRef(id));
    },
  };
}

/* ──────────────────────── Demo mode (IndexedDB) ──────────────────────── */

function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('choose-your-story', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('stories', { keyPath: 'id' });
      db.createObjectStore('pages', { keyPath: 'key' }).createIndex('story', 'storyId');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function run(db, names, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(names, mode);
    const req = fn(t);
    t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    t.onerror = t.onabort = () => reject(t.error || new Error('Browser storage error'));
  });
}

async function localStore() {
  const db = await openDB();
  let uid = localStorage.getItem('cys.uid');
  if (!uid) { uid = `local-${rid()}`; localStorage.setItem('cys.uid', uid); }
  const all = () => run(db, ['stories'], 'readonly', (t) => t.objectStore('stories').getAll());

  return {
    mode: 'local',
    uid,
    async listPublished() { return (await all()).filter((s) => s.published).sort(byUpdated); },
    async listMine() { return (await all()).filter((s) => s.ownerUid === uid).sort(byUpdated); },

    async getStory(id) {
      const meta = await run(db, ['stories'], 'readonly', (t) => t.objectStore('stories').get(id));
      if (!meta) return null;
      const rows = await run(db, ['pages'], 'readonly', (t) => t.objectStore('pages').index('story').getAll(id));
      const pages = {};
      for (const { key, storyId, ...p } of rows) pages[p.id] = p;
      return { meta, pages };
    },

    async saveStory(meta, pages, removed = []) {
      await run(db, ['stories', 'pages'], 'readwrite', (t) => {
        t.objectStore('stories').put(meta);
        const ps = t.objectStore('pages');
        for (const p of Object.values(pages)) ps.put({ ...p, key: `${meta.id}/${p.id}`, storyId: meta.id });
        for (const pid of removed) ps.delete(`${meta.id}/${pid}`);
      });
    },

    async deleteStory(id) {
      const keys = await run(db, ['pages'], 'readonly', (t) => t.objectStore('pages').index('story').getAllKeys(id));
      await run(db, ['stories', 'pages'], 'readwrite', (t) => {
        for (const k of keys) t.objectStore('pages').delete(k);
        t.objectStore('stories').delete(id);
      });
    },
  };
}

/** Turn Firebase errors into something a human can act on. */
export function explainError(e) {
  const code = (e && e.code) || '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation')
    return 'Anonymous sign-in is turned off. In the Firebase console go to Authentication → Sign-in method and enable "Anonymous".';
  if (code === 'auth/unauthorized-domain' || code === 'auth/requests-from-referer-are-blocked')
    return 'This website address is not allowed. In the Firebase console go to Authentication → Settings → Authorized domains and add it.';
  if (code === 'auth/invalid-api-key' || code === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.')
    return 'The apiKey in js/firebase-config.js is wrong — copy the config from the Firebase console again.';
  if (code === 'permission-denied')
    return 'Firestore refused the request. Make sure you published the rules from firestore.rules.';
  if (code === 'unavailable') return 'Could not reach Firebase — check your internet connection.';
  if (/Failed to fetch dynamically imported module|importing a module script failed/i.test(String(e && e.message)))
    return 'Could not download the Firebase library — check your internet connection.';
  return (e && e.message) || String(e);
}

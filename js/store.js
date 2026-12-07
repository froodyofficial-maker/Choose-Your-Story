// Data layer. Same API whether we're talking to Firebase (shared with everyone)
// or to IndexedDB (demo mode, this browser only).
//
// Data model
//   stories/{storyId}                 → story info (title, author, start page, published…)
//   stories/{storyId}/pages/{pageId}  → one sheet of paper (drawing, images, text boxes, choices)
//   stories/{storyId}/challenges/{uid}→ one reader's bet on that story
//   users/{uid}                       → coins + stats for the leaderboard
//   franchises/{id}                   → a named series of stories
//
// Bets: the author says "beat my story in N tries → C coins". A reader who
// accepts puts C coins in the pot and the author's C coins go in too. Win within
// N tries and the reader takes the pot (+C); run out of tries and the author does.
//
// Pictures and drawings are stored inline as compressed data URLs so the whole
// thing runs on Firebase's free Spark plan (no Cloud Storage needed).

import * as cfg from './firebase-config.js';

const { firebaseConfig } = cfg;
import { uid as rid, START_COINS, BET_EXPIRY_DAYS, coins } from './util.js';
import { normalizeUser, normalizeFranchise } from './sanitize.js';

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
const byCoins = (a, b) => b.coins - a.coins || b.won - a.won || a.lost - b.lost;
const BET_MS = BET_EXPIRY_DAYS * 86400000;

export class BetError extends Error {
  constructor(msg) { super(msg); this.code = 'bet'; }
}

/** Tell the header (and anyone else listening) that someone's coins changed. */
const coinsChanged = () => window.dispatchEvent(new Event('cys:coins'));

function defaultName(uid) {
  const n = (localStorage.getItem('cys.author') || '').trim();
  return (n || `Player ${uid.slice(-4).toUpperCase()}`).slice(0, 40);
}
const newUser = (name) => ({
  name: name.slice(0, 40), coins: START_COINS, won: 0, lost: 0, beaten: 0, defended: 0,
  createdAt: Date.now(), updatedAt: Date.now(),
});
const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : 0);
function normalizeChallenge(c) {
  if (!c) return null;
  return {
    readerUid: String(c.readerUid || ''), authorUid: String(c.authorUid || ''), storyId: String(c.storyId || ''),
    stake: Number(c.stake) || 0, maxTries: Number(c.maxTries) || 1, triesUsed: Number(c.triesUsed) || 0,
    status: ['playing', 'won', 'lost'].includes(c.status) ? c.status : 'lost',
    createdAt: toMs(c.createdAt), updatedAt: Number(c.updatedAt) || 0,
  };
}
function checkCanBet(meta, reader, author, existing, readerUid) {
  if (!meta.bet || !meta.published) throw new BetError('This story has no bet to take.');
  if (meta.ownerUid === readerUid) throw new BetError("You can't bet on your own story.");
  const S = meta.bet.coins;
  if (existing) throw new BetError('You already took this bet.');
  if (!author || author.coins < S) throw new BetError(`${meta.authorName || 'The author'} doesn't have ${coins(S)} left to cover this bet right now.`);
  if (reader.coins < S) throw new BetError(`You need ${coins(S)} for this bet, but you only have ${reader.coins}.`);
}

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
  if (cfg.useEmulators) { // local testing with `firebase emulators:start`
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    au.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }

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

  const userRef = (u) => fs.doc(db, 'users', u);
  const chRef = (sid, r = user.uid) => fs.doc(db, 'stories', sid, 'challenges', r);
  const franRef = (id) => fs.doc(db, 'franchises', id);
  const toUser = (snap) => (snap.exists() ? normalizeUser({ ...snap.data(), uid: snap.id }) : null);
  const docs = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));

  async function getUser(u) { return toUser(await fs.getDoc(userRef(u))); }
  async function ensureMe(name) {
    const cur = await getUser(user.uid);
    if (cur) return cur;
    const d = newUser(name || defaultName(user.uid));
    await fs.setDoc(userRef(user.uid), d);
    coinsChanged();
    return normalizeUser({ ...d, uid: user.uid });
  }
  async function getChallenge(sid, reader = user.uid) {
    const snap = await fs.getDoc(chRef(sid, reader));
    return snap.exists() ? normalizeChallenge(snap.data()) : null;
  }
  async function settle(sid, result, reader = user.uid) {
    let pot = 0;
    await fs.runTransaction(db, async (t) => {
      const ref = chRef(sid, reader);
      const snap = await t.get(ref);
      if (!snap.exists()) throw new BetError('That bet could not be found.');
      const c = snap.data();
      if (c.status !== 'playing') return; // already settled
      const [rd, au] = await Promise.all([t.get(userRef(c.readerUid)), t.get(userRef(c.authorUid))]);
      const r = rd.data(), a = au.data(), now = Date.now();
      const op = { kind: result, story: sid, reader: c.readerUid };
      t.update(ref, { status: result, updatedAt: now });
      if (result === 'won') {
        t.update(userRef(c.readerUid), { coins: r.coins + 2 * c.stake, won: r.won + 1, updatedAt: now, op });
        t.update(userRef(c.authorUid), { beaten: a.beaten + 1, updatedAt: now, op });
      } else {
        t.update(userRef(c.readerUid), { lost: r.lost + 1, updatedAt: now, op });
        t.update(userRef(c.authorUid), { coins: a.coins + 2 * c.stake, defended: a.defended + 1, updatedAt: now, op });
      }
      pot = 2 * c.stake;
    });
    coinsChanged();
    return pot;
  }

  return {
    mode: 'firebase',
    uid: user.uid,

    /* ── players & coins ── */
    getUser,
    ensureMe,
    async me() { return (await getUser(user.uid)) || normalizeUser({ ...newUser(defaultName(user.uid)), uid: user.uid, virtual: true }); },
    async setMyName(name) {
      name = name.trim().slice(0, 40);
      if (!name) return;
      const cur = await ensureMe(name);
      if (cur.name !== name) await fs.updateDoc(userRef(user.uid), { name, updatedAt: Date.now() });
      coinsChanged();
    },
    async leaderboard() {
      const snap = await fs.getDocs(fs.query(fs.collection(db, 'users'), fs.orderBy('coins', 'desc'), fs.limit(100)));
      return snap.docs.map((d) => normalizeUser({ ...d.data(), uid: d.id })).sort(byCoins);
    },

    /* ── bets ── */
    getChallenge,
    async acceptChallenge(meta) {
      const S = meta.bet.coins;
      await ensureMe();
      await fs.runTransaction(db, async (t) => {
        const [ch, rd, au] = await Promise.all([t.get(chRef(meta.id)), t.get(userRef(user.uid)), t.get(userRef(meta.ownerUid))]);
        checkCanBet(meta, rd.data(), au.exists() ? au.data() : null, ch.exists(), user.uid);
        const now = Date.now();
        const op = { kind: 'lock', story: meta.id, reader: user.uid };
        t.set(chRef(meta.id), {
          readerUid: user.uid, authorUid: meta.ownerUid, storyId: meta.id, stake: S, maxTries: meta.bet.tries,
          triesUsed: 1, status: 'playing', createdAt: fs.serverTimestamp(), updatedAt: now,
        });
        t.update(userRef(user.uid), { coins: rd.data().coins - S, updatedAt: now, op });
        t.update(userRef(meta.ownerUid), { coins: au.data().coins - S, updatedAt: now, op });
      });
      coinsChanged();
      return getChallenge(meta.id);
    },
    async startTry(sid) {
      const c = await getChallenge(sid);
      if (!c || c.status !== 'playing' || c.triesUsed >= c.maxTries) throw new BetError('No tries left on this bet.');
      await fs.updateDoc(chRef(sid), { triesUsed: c.triesUsed + 1, updatedAt: Date.now() });
      return { ...c, triesUsed: c.triesUsed + 1 };
    },
    settle: (sid, result) => settle(sid, result),
    // Readers who walk away from a bet would lock the pot forever, so after a few days the author can take it.
    async claimExpired() {
      let snap;
      try {
        snap = await fs.getDocs(fs.query(fs.collectionGroup(db, 'challenges'),
          fs.where('authorUid', '==', user.uid), fs.where('status', '==', 'playing'), fs.limit(50)));
      } catch (e) {
        console.warn('Could not check for expired bets (deploy firestore.indexes.json?)', e);
        return 0;
      }
      let total = 0;
      for (const d of snap.docs) {
        const c = normalizeChallenge(d.data());
        if (Date.now() - c.createdAt < BET_MS + 5 * 60000) continue; // small margin for clock differences
        try { total += await settle(c.storyId, 'lost', c.readerUid); } catch (e) { console.warn('Could not claim bet', e); }
      }
      return total;
    },

    /* ── franchises ── */
    async listFranchises() {
      return docs(await fs.getDocs(fs.query(fs.collection(db, 'franchises'), fs.orderBy('updatedAt', 'desc'), fs.limit(200))))
        .map((f) => normalizeFranchise(f));
    },
    async listMyFranchises() {
      return docs(await fs.getDocs(fs.query(fs.collection(db, 'franchises'), fs.where('ownerUid', '==', user.uid), fs.limit(200))))
        .map((f) => normalizeFranchise(f)).sort(byUpdated);
    },
    async getFranchise(id) {
      const snap = await fs.getDoc(franRef(id));
      return snap.exists() ? normalizeFranchise({ ...snap.data(), id }) : null;
    },
    async saveFranchise(f) {
      const { id, ...data } = f;
      await fs.setDoc(franRef(id), data);
    },
    deleteFranchise: (id) => fs.deleteDoc(franRef(id)),
    async listFranchiseStories(fid) {
      return docs(await fs.getDocs(fs.query(fs.collection(db, 'stories'),
        fs.where('franchiseId', '==', fid), fs.where('published', '==', true), fs.limit(200)))).sort(byUpdated);
    },

    /* ── stories ── */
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
    const r = indexedDB.open('choose-your-story', 2);
    r.onupgradeneeded = (e) => {
      const db = r.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('stories', { keyPath: 'id' });
        db.createObjectStore('pages', { keyPath: 'key' }).createIndex('story', 'storyId');
      }
      if (e.oldVersion < 2) {
        db.createObjectStore('users', { keyPath: 'uid' });
        db.createObjectStore('challenges', { keyPath: 'key' });
        db.createObjectStore('franchises', { keyPath: 'id' });
      }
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
  const getOne = (name, key) => run(db, [name], 'readonly', (t) => t.objectStore(name).get(key));
  const getAllOf = (name) => run(db, [name], 'readonly', (t) => t.objectStore(name).getAll());
  const putMany = (rows) => run(db, [...new Set(rows.map(([n]) => n))], 'readwrite', (t) => {
    for (const [n, v] of rows) t.objectStore(n).put(v);
  });

  async function getUser(u) { const r = await getOne('users', u); return r ? normalizeUser(r) : null; }
  async function ensureMe(name) {
    const cur = await getUser(uid);
    if (cur) return cur;
    const d = { ...newUser(name || defaultName(uid)), uid };
    await putMany([['users', d]]);
    coinsChanged();
    return normalizeUser(d);
  }
  const chKey = (sid, r = uid) => `${sid}/${r}`;
  async function getChallenge(sid, reader = uid) { return normalizeChallenge(await getOne('challenges', chKey(sid, reader))); }

  return {
    mode: 'local',
    uid,

    /* ── players & coins ── */
    getUser,
    ensureMe,
    async me() { return (await getUser(uid)) || normalizeUser({ ...newUser(defaultName(uid)), uid, virtual: true }); },
    async setMyName(name) {
      name = name.trim().slice(0, 40);
      if (!name) return;
      const cur = await ensureMe(name);
      await putMany([['users', { ...(await getOne('users', uid)), name, updatedAt: Date.now() }]]);
      if (cur.name !== name) coinsChanged();
    },
    async leaderboard() { return (await getAllOf('users')).map((u) => normalizeUser(u)).sort(byCoins).slice(0, 100); },

    /* ── bets ── */
    getChallenge,
    async acceptChallenge(meta) {
      const S = meta.bet.coins;
      await ensureMe();
      const [ch, rd, au] = await Promise.all([getOne('challenges', chKey(meta.id)), getOne('users', uid), getOne('users', meta.ownerUid)]);
      checkCanBet(meta, rd, au, !!ch, uid);
      const now = Date.now();
      await putMany([
        ['challenges', { key: chKey(meta.id), readerUid: uid, authorUid: meta.ownerUid, storyId: meta.id, stake: S, maxTries: meta.bet.tries, triesUsed: 1, status: 'playing', createdAt: now, updatedAt: now }],
        ['users', { ...rd, coins: rd.coins - S, updatedAt: now }],
        ['users', { ...au, coins: au.coins - S, updatedAt: now }],
      ]);
      coinsChanged();
      return getChallenge(meta.id);
    },
    async startTry(sid) {
      const raw = await getOne('challenges', chKey(sid));
      if (!raw || raw.status !== 'playing' || raw.triesUsed >= raw.maxTries) throw new BetError('No tries left on this bet.');
      const next = { ...raw, triesUsed: raw.triesUsed + 1, updatedAt: Date.now() };
      await putMany([['challenges', next]]);
      return normalizeChallenge(next);
    },
    async settle(sid, result) {
      const c = await getOne('challenges', chKey(sid));
      if (!c) throw new BetError('That bet could not be found.');
      if (c.status !== 'playing') return 0;
      const [r, a] = await Promise.all([getOne('users', c.readerUid), getOne('users', c.authorUid)]);
      const now = Date.now();
      await putMany([
        ['challenges', { ...c, status: result, updatedAt: now }],
        ...(result === 'won'
          ? [['users', { ...r, coins: r.coins + 2 * c.stake, won: r.won + 1, updatedAt: now }], ['users', { ...a, beaten: a.beaten + 1, updatedAt: now }]]
          : [['users', { ...r, lost: r.lost + 1, updatedAt: now }], ['users', { ...a, coins: a.coins + 2 * c.stake, defended: a.defended + 1, updatedAt: now }]]),
      ]);
      coinsChanged();
      return 2 * c.stake;
    },
    async claimExpired() { return 0; }, // in demo mode you're the only reader, so nobody else's bets can expire

    /* ── franchises ── */
    async listFranchises() { return (await getAllOf('franchises')).map((f) => normalizeFranchise(f)).sort(byUpdated); },
    async listMyFranchises() { return (await getAllOf('franchises')).filter((f) => f.ownerUid === uid).map((f) => normalizeFranchise(f)).sort(byUpdated); },
    async getFranchise(id) { const f = await getOne('franchises', id); return f ? normalizeFranchise(f) : null; },
    saveFranchise: (f) => putMany([['franchises', f]]),
    deleteFranchise: (id) => run(db, ['franchises'], 'readwrite', (t) => t.objectStore('franchises').delete(id)),
    async listFranchiseStories(fid) { return (await all()).filter((s) => s.published && s.franchiseId === fid).sort(byUpdated); },

    /** Demo mode only: put example data straight into the browser database. */
    seed: (rows) => putMany(rows),

    /* ── stories ── */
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
  if (code === 'bet') return e.message;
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

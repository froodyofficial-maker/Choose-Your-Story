// Router, story library, franchises and the leaderboard.
import { h, $, $$, toast, confirmDialog, formDialog, hashStr, uid as rid, coins, START_COINS } from './util.js';
import { getStore, explainError, isFirebaseConfigured } from './store.js';
import { normalizeMeta } from './sanitize.js';
import { mountReader } from './reader.js';
import { mountEditor } from './editor.js';
import { seedSampleIfNeeded } from './sample.js';

const app = $('#app');
let current = null; // { cleanup?, canLeave? }
let lastHash = location.hash || '#/';

/* ───────────── header ───────────── */
const modePill = $('#mode-pill');
const coinPill = $('#coin-pill');

async function refreshCoins() {
  try {
    const me = await (await getStore()).me();
    const b = coinPill.querySelector('b');
    if (b.textContent !== String(me.coins) && b.dataset.loaded) {
      coinPill.classList.remove('bump');
      void coinPill.offsetWidth;
      coinPill.classList.add('bump');
    }
    b.textContent = me.coins;
    b.dataset.loaded = '1';
    coinPill.title = `${me.name}: ${coins(me.coins)}`;
  } catch (e) { console.warn('Could not load coins', e); }
}
window.addEventListener('cys:coins', refreshCoins);

getStore().then(async (s) => {
  modePill.textContent = s.mode === 'firebase' ? 'Live' : 'Demo mode';
  modePill.classList.add(s.mode === 'firebase' ? 'ok' : 'demo');
  modePill.title = s.mode === 'firebase'
    ? 'Connected to Firebase — published stories are visible to everyone'
    : 'Stories are saved in this browser only. Connect Firebase to share them (see FIREBASE_SETUP.md).';
  refreshCoins();
  // Readers who never finish a bet would lock the pot forever; after a few days it goes to the author.
  const claimed = await s.claimExpired().catch(() => 0);
  if (claimed) { toast(`Some readers never finished your bets — you collected ${coins(claimed)} 🪙`, 'ok', 6000); refreshCoins(); }
}).catch(() => {
  modePill.textContent = 'Offline';
  modePill.classList.add('err');
});

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ───────────── story cards ───────────── */
function storyCard(s, mine) {
  const m = normalizeMeta(s, s.id);
  const tilt = ((hashStr(m.id) % 9) - 4) * 0.45;
  const card = h('article', { class: 'story-card', style: { '--tilt': `${tilt}deg` } },
    m.franchiseId ? h('a', { class: 'card-franchise', href: `#/franchise/${encodeURIComponent(m.franchiseId)}`, title: 'Part of a franchise' }, `📚 ${m.franchiseName || 'Franchise'}`) : null,
    h('a', { class: 'card-link', href: `#/read/${encodeURIComponent(m.id)}` },
      m.coverThumb ? h('div', { class: 'card-cover' }, h('img', { src: m.coverThumb, alt: '', loading: 'lazy' })) : null,
      h('h3', {}, m.title),
      h('p', { class: 'by' }, `by ${m.authorName || 'Anonymous'}`),
      m.description ? h('p', { class: 'desc' }, m.description) : null,
      m.bet ? h('p', { class: 'card-bet', title: `Beat it in ${plural(m.bet.tries, 'try', 'tries')} to win ${coins(m.bet.coins)} from the author` },
        `🎲 Bet: ${plural(m.bet.tries, 'try', 'tries')} = ${m.bet.coins} 🪙`) : null,
      h('p', { class: 'stats' },
        `${plural(m.pageCount, 'page')} · ${plural(m.endingCount, 'ending')}`,
        m.winCount ? h('span', { class: 'stat-win', title: 'Winning endings' }, ` · 🏆 ${m.winCount}`) : null,
        m.loseCount ? h('span', { class: 'stat-lose', title: 'Losing endings' }, ` · 💀 ${m.loseCount}`) : null)),
  );
  if (mine) {
    card.append(h('div', { class: 'card-actions' },
      h('span', { class: `pill ${m.published ? 'ok' : ''}` }, m.published ? 'Published' : 'Draft'),
      h('a', { class: 'btn small', href: `#/edit/${encodeURIComponent(m.id)}` }, 'Edit'),
      h('button', {
        class: 'btn danger-ghost small',
        onclick: async () => {
          if (!(await confirmDialog(`Delete "${m.title}" forever?`, { okText: 'Delete forever', danger: true }))) return;
          try {
            await (await getStore()).deleteStory(m.id);
            card.remove();
            toast('Story deleted');
          } catch (e) { toast(explainError(e), 'error', 7000); }
        },
      }, 'Delete')));
  }
  return card;
}

const emptyBox = (text, link) => h('div', { class: 'empty small' }, h('p', {}, text), link || null);

/* ───────────── library ───────────── */
async function mountLibrary(root) {
  const grid = h('div', { class: 'grid' }, h('p', { class: 'loading' }, 'Unfolding stories…'));
  const mineGrid = h('div', { class: 'grid' });
  const mineSection = h('section', { class: 'mine hidden' }, h('h2', {}, 'My stories'), mineGrid);
  const franStrip = h('div', { class: 'fran-strip' });
  const franSection = h('section', { class: 'fran-section hidden' },
    h('div', { class: 'section-head' }, h('h2', {}, 'Franchises'), h('a', { class: 'btn ghost small', href: '#/franchises' }, 'See all →')),
    franStrip);
  const search = h('input', { class: 'input search', type: 'search', placeholder: 'Search stories, authors, franchises…', 'aria-label': 'Search stories' });
  const betOnly = h('input', { type: 'checkbox' });
  const banner = isFirebaseConfigured() ? null : h('div', { class: 'banner' },
    h('strong', {}, 'Demo mode. '),
    'Stories you make are saved in this browser only. Connect Firebase (see FIREBASE_SETUP.md in the project) so anyone can publish and read them.');

  root.append(h('div', { class: 'library' },
    h('section', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('h1', {}, 'Choose ', h('span', { class: 'hl' }, 'your'), ' story'),
        h('p', {}, 'Remember folding a sheet of paper, writing a story on it, and letting a friend pick which flap to open next? Same idea — but the paper never tears. Read stories, or make your own with pens, pictures and text.'),
        h('p', { class: 'hero-coins' }, `Everyone starts with ${START_COINS} 🪙. Authors bet you can't beat their story — prove them wrong and take their coins.`),
        h('div', { class: 'hero-actions' },
          h('a', { class: 'btn primary big', href: '#/new' }, '✏️ Make a story'),
          h('a', { class: 'btn ghost big', href: '#stories', onclick: (e) => { e.preventDefault(); $('#stories').scrollIntoView({ behavior: 'smooth' }); } }, 'Read stories ↓'))),
      h('div', { class: 'hero-art', 'aria-hidden': 'true' },
        h('div', { class: 'note n1' }, 'open me →'),
        h('div', { class: 'note n2' }, 'go left?'),
        h('div', { class: 'note n3' }, 'or right…')),
    ),
    banner,
    mineSection,
    franSection,
    h('section', { id: 'stories' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Stories'),
        h('div', { class: 'filters' }, h('label', { class: 'check' }, betOnly, ' 🎲 Has a bet'), search)),
      grid),
  ));

  const store = await getStore();
  await seedSampleIfNeeded(store).catch((e) => console.warn('Could not add the example story', e));
  const [pub, mine, frans] = await Promise.all([store.listPublished(), store.listMine(), store.listFranchises().catch(() => [])]);

  if (mine.length) {
    mineSection.classList.remove('hidden');
    mineGrid.replaceChildren(...mine.map((s) => storyCard(s, true)));
  }
  if (frans.length) {
    franSection.classList.remove('hidden');
    franStrip.replaceChildren(...frans.slice(0, 8).map((f) => franchiseCard(f, pub.filter((s) => s.franchiseId === f.id).length, true)));
  }
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const list = pub.filter((s) => (!q || `${s.title} ${s.authorName} ${s.description} ${s.franchiseName || ''}`.toLowerCase().includes(q))
      && (!betOnly.checked || s.bet));
    grid.replaceChildren(...(list.length
      ? list.map((s) => storyCard(s, false))
      : [emptyBox(q || betOnly.checked ? 'No stories match that.' : 'No stories yet — be the first!',
          q || betOnly.checked ? null : h('a', { class: 'btn primary', href: '#/new' }, 'Make a story'))]));
  };
  search.addEventListener('input', render);
  betOnly.addEventListener('change', render);
  render();
  return {};
}

/* ───────────── reader route ───────────── */
async function mountReadRoute(root, id) {
  root.append(h('p', { class: 'loading' }, 'Unfolding…'));
  const store = await getStore();
  const data = await store.getStory(id);
  root.replaceChildren();
  if (!data) {
    root.append(h('div', { class: 'empty' }, h('h2', {}, 'Story not found'), h('p', {}, 'It may have been unpublished or deleted.'), h('a', { class: 'btn primary', href: '#/' }, 'Back to stories')));
    return {};
  }
  document.title = `${data.meta.title || 'Story'} · Choose Your Story`;
  const stop = mountReader(root, data, { store });
  return { cleanup: stop };
}

/* ───────────── franchises ───────────── */
function franchiseCard(f, count, compact = false) {
  const tilt = ((hashStr(f.id) % 7) - 3) * 0.5;
  return h('a', { class: `fran-card${compact ? ' compact' : ''}`, href: `#/franchise/${encodeURIComponent(f.id)}`, style: { '--tilt': `${tilt}deg` } },
    h('span', { class: 'fran-icon', 'aria-hidden': 'true' }, '📚'),
    h('span', { class: 'fran-body' },
      h('strong', {}, f.name),
      h('span', { class: 'by' }, `by ${f.ownerName || 'Anonymous'}${count != null ? ` · ${plural(count, 'story', 'stories')}` : ''}`),
      !compact && f.description ? h('span', { class: 'desc' }, f.description) : null));
}

async function franchiseForm(store, f) {
  const out = await formDialog({
    title: f ? 'Edit franchise' : 'Start a franchise',
    text: f ? null : 'A franchise is a series of stories that belong together — a world, a hero, a saga. You can file your stories under it when you make them.',
    fields: [
      { name: 'name', label: 'Name', value: f ? f.name : '', max: 80, required: true, placeholder: 'e.g. The Paper Woods saga' },
      { name: 'description', label: 'What is it about?', type: 'textarea', value: f ? f.description : '', max: 400 },
    ],
    okText: f ? 'Save' : 'Create franchise',
  });
  if (!out || !out.name) return null;
  const now = Date.now();
  const me = await store.me();
  const doc = {
    id: f ? f.id : rid(),
    name: out.name.slice(0, 80),
    description: out.description.slice(0, 400),
    ownerUid: store.uid,
    ownerName: (localStorage.getItem('cys.author') || me.name || '').slice(0, 60),
    createdAt: f ? f.createdAt || now : now,
    updatedAt: now,
  };
  await store.saveFranchise(doc);
  if (f && f.name !== doc.name) await relinkMyStories(store, f.id, { franchiseName: doc.name });
  return doc;
}

// Stories keep a copy of their franchise's name, so update them when it changes.
async function relinkMyStories(store, fid, patch) {
  const mine = (await store.listMine()).filter((s) => s.franchiseId === fid);
  for (const s of mine) await store.saveStory({ ...s, ...patch }, {}, []);
}

export async function createFranchise() {
  const store = await getStore();
  try {
    const f = await franchiseForm(store, null);
    if (f) toast(`"${f.name}" created 📚`, 'ok');
    return f;
  } catch (e) { toast(explainError(e), 'error', 7000); return null; }
}

async function mountFranchises(root) {
  const grid = h('div', { class: 'fran-grid' }, h('p', { class: 'loading' }, 'Loading…'));
  root.append(h('div', { class: 'page-wrap' },
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', {}, 'Franchises'),
        h('p', { class: 'lead' }, 'Series of stories that belong together. Start one, then pick it in the story maker to publish stories under it.')),
      h('button', { class: 'btn primary', onclick: async () => { const f = await createFranchise(); if (f) location.hash = `#/franchise/${f.id}`; } }, '+ Start a franchise')),
    grid));
  const store = await getStore();
  await seedSampleIfNeeded(store).catch(() => {});
  const [frans, pub] = await Promise.all([store.listFranchises(), store.listPublished()]);
  grid.replaceChildren(...(frans.length
    ? frans.map((f) => franchiseCard(f, pub.filter((s) => s.franchiseId === f.id).length))
    : [emptyBox('No franchises yet. Start the first one!')]));
  return {};
}

async function mountFranchise(root, id) {
  const store = await getStore();
  const f = await store.getFranchise(id);
  if (!f) {
    root.append(h('div', { class: 'empty' }, h('h2', {}, 'Franchise not found'), h('a', { class: 'btn primary', href: '#/franchises' }, 'All franchises')));
    return {};
  }
  document.title = `${f.name} · Choose Your Story`;
  const mine = f.ownerUid === store.uid;
  const [pub, myStories] = await Promise.all([store.listFranchiseStories(id), mine ? store.listMine() : []]);
  const drafts = myStories.filter((s) => s.franchiseId === id && !s.published);

  const editBtn = mine ? h('button', {
    class: 'btn ghost small',
    onclick: async () => {
      try { if (await franchiseForm(store, f)) { toast('Saved ✓', 'ok'); route(); } } catch (e) { toast(explainError(e), 'error', 7000); }
    },
  }, 'Edit') : null;
  const delBtn = mine ? h('button', {
    class: 'btn danger-ghost small',
    onclick: async () => {
      if (!(await confirmDialog(`Delete the franchise "${f.name}"? Its stories are kept — they just won't be part of a franchise any more.`, { okText: 'Delete franchise', danger: true }))) return;
      try {
        await relinkMyStories(store, id, { franchiseId: null, franchiseName: '' });
        await store.deleteFranchise(id);
        toast('Franchise deleted');
        location.hash = '#/franchises';
      } catch (e) { toast(explainError(e), 'error', 7000); }
    },
  }, 'Delete') : null;

  root.append(h('div', { class: 'page-wrap' },
    h('a', { class: 'btn ghost small', href: '#/franchises' }, '← All franchises'),
    h('div', { class: 'fran-hero' },
      h('div', { class: 'fran-hero-icon', 'aria-hidden': 'true' }, '📚'),
      h('div', {},
        h('h1', {}, f.name),
        h('p', { class: 'by' }, `A franchise by ${f.ownerName || 'Anonymous'} · ${plural(pub.length, 'story', 'stories')}`),
        f.description ? h('p', { class: 'lead' }, f.description) : null,
        mine ? h('div', { class: 'hero-actions' },
          h('a', { class: 'btn primary', href: `#/new?franchise=${encodeURIComponent(id)}` }, '+ New story in this franchise'),
          editBtn, delBtn) : null)),
    drafts.length ? h('section', {}, h('h2', {}, 'Your drafts in this franchise'), h('div', { class: 'grid' }, drafts.map((s) => storyCard(s, true)))) : null,
    h('section', {},
      h('h2', {}, 'Stories'),
      h('div', { class: 'grid' }, pub.length
        ? pub.map((s) => storyCard(s, mine))
        : emptyBox(mine ? 'No published stories yet. Make one and choose this franchise in the story maker.' : 'No published stories yet.'))),
  ));
  return {};
}

/* ───────────── leaderboard ───────────── */
async function mountLeaderboard(root) {
  const store = await getStore();
  const wrap = h('div', { class: 'page-wrap' }, h('p', { class: 'loading' }, 'Counting coins…'));
  root.append(wrap);

  async function render() {
    const [rows, me] = await Promise.all([store.leaderboard(), store.me()]);
    const myRank = rows.findIndex((r) => r.uid === store.uid);
    const medal = (i) => ['🥇', '🥈', '🥉'][i] || `${i + 1}`;
    const rate = (u) => (u.won + u.lost ? `${Math.round((u.won / (u.won + u.lost)) * 100)}%` : '—');

    wrap.replaceChildren(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Leaderboard'),
          h('p', { class: 'lead' }, `Everybody starts with ${START_COINS} 🪙. Readers win coins by beating an author's bet; authors win coins when readers can't beat their story.`)),
      ),
      h('div', { class: 'me-card' },
        h('div', { class: 'me-coins' }, h('span', { class: 'big' }, `🪙 ${me.coins}`), h('span', {}, 'your coins')),
        h('div', { class: 'me-info' },
          h('strong', {}, me.name),
          h('span', {}, myRank >= 0 ? `Rank #${myRank + 1} of ${rows.length}` : 'Take a bet or publish a story with a bet to join the board.'),
          h('span', { class: 'me-stats' }, `${me.won} won · ${me.lost} lost · ${me.beaten} times beaten · ${me.defended} bets defended`)),
        h('button', {
          class: 'btn ghost small',
          onclick: async () => {
            const out = await formDialog({ title: 'Your name on the leaderboard', fields: [{ name: 'name', label: 'Name', value: me.virtual ? (localStorage.getItem('cys.author') || '') : me.name, max: 40, required: true }] });
            if (!out || !out.name) return;
            try {
              await store.setMyName(out.name);
              localStorage.setItem('cys.author', out.name);
              toast('Name saved ✓', 'ok');
              render();
            } catch (e) { toast(explainError(e), 'error', 7000); }
          },
        }, me.virtual ? 'Join the leaderboard' : 'Change name')),
      rows.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'board' },
          h('thead', {}, h('tr', {},
            h('th', { class: 'rank' }, '#'), h('th', {}, 'Player'), h('th', { class: 'num' }, '🪙 Coins'),
            h('th', { class: 'num', title: 'Bets won as a reader' }, 'Won'), h('th', { class: 'num', title: 'Bets lost as a reader' }, 'Lost'),
            h('th', { class: 'num', title: 'Bets won as a reader, out of all finished bets' }, 'Win rate'),
            h('th', { class: 'num', title: 'Times a reader beat one of your stories' }, 'Beaten'),
            h('th', { class: 'num', title: 'Times a reader failed to beat one of your stories' }, 'Defended'))),
          h('tbody', {}, rows.map((u, i) => h('tr', { class: `${u.uid === store.uid ? 'me' : ''} ${i < 3 ? `top top${i + 1}` : ''}` },
            h('td', { class: 'rank' }, medal(i)),
            h('td', { class: 'player' }, u.name, u.uid === store.uid ? h('span', { class: 'you' }, 'you') : null),
            h('td', { class: 'num coins' }, String(u.coins)),
            h('td', { class: 'num' }, String(u.won)),
            h('td', { class: 'num' }, String(u.lost)),
            h('td', { class: 'num' }, rate(u)),
            h('td', { class: 'num' }, String(u.beaten)),
            h('td', { class: 'num' }, String(u.defended)))))))
        : emptyBox('Nobody on the board yet. Take a bet on a story to be the first!', h('a', { class: 'btn primary', href: '#/' }, 'Find a story')),
      h('details', { class: 'how-bets' },
        h('summary', {}, 'How do bets work?'),
        h('ul', {},
          h('li', {}, 'An author can put a bet on their story, like "2 tries = 10 coins": they bet nobody can reach a 🏆 winning ending in 2 tries.'),
          h('li', {}, 'A reader who takes the bet puts in 10 coins and the author puts in 10. Reach a winning ending within 2 tries and the reader takes all 20 (+10). Run out of tries and the author takes them.'),
          h('li', {}, 'Starting over uses a try, and you can\'t go back a page while a bet is on.'),
          h('li', {}, 'Each reader can take each story\'s bet once. If a reader walks away from a bet for 3 days, the author collects it.'))),
    );
  }
  await seedSampleIfNeeded(store).catch(() => {});
  await render();
  const onCoins = () => render().catch(() => {});
  window.addEventListener('cys:coins', onCoins);
  return { cleanup: () => window.removeEventListener('cys:coins', onCoins) };
}

/* ───────────── router ───────────── */
const routes = [
  [/^#?\/?$/, (root) => mountLibrary(root)],
  [/^#\/read\/([\w-]+)$/, (root, id) => mountReadRoute(root, id)],
  [/^#\/new(?:\?franchise=([\w-]+))?$/, (root, fid) => mountEditor(root, null, { franchiseId: fid })],
  [/^#\/edit\/([\w-]+)$/, (root, id) => mountEditor(root, id)],
  [/^#\/franchises$/, (root) => mountFranchises(root)],
  [/^#\/franchise\/([\w-]+)$/, (root, id) => mountFranchise(root, id)],
  [/^#\/leaderboard$/, (root) => mountLeaderboard(root)],
];

async function route() {
  if (current && current.cleanup) current.cleanup();
  current = null;
  app.replaceChildren();
  window.scrollTo(0, 0);
  document.title = 'Choose Your Story';
  const hash = location.hash || '#/';
  lastHash = hash;
  const section = (hash.split('/')[1] || 'home').replace(/\?.*/, '') || 'home';
  document.body.dataset.route = section;
  for (const a of $$('[data-nav]')) {
    const on = a.dataset.nav === section || (a.dataset.nav === 'franchises' && section === 'franchise') || (a.dataset.nav === 'home' && section === 'read');
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  for (const [re, mount] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    try {
      current = (await mount(app, ...m.slice(1).map((x) => (x == null ? x : decodeURIComponent(x))))) || {};
    } catch (e) {
      console.error(e);
      app.replaceChildren(h('div', { class: 'empty' },
        h('h2', {}, 'Something went wrong'),
        h('p', {}, explainError(e)),
        h('div', { class: 'end-actions' },
          h('button', { class: 'btn primary', onclick: () => route() }, 'Try again'),
          h('a', { class: 'btn ghost', href: '#/' }, 'Home'))));
    }
    return;
  }
  app.append(h('div', { class: 'empty' }, h('h2', {}, 'Page not found'), h('a', { class: 'btn primary', href: '#/' }, 'Home')));
}

window.addEventListener('hashchange', async (e) => {
  if (current && current.canLeave && !(await current.canLeave())) {
    history.replaceState(null, '', e.oldURL || lastHash);
    return;
  }
  route();
});

route();

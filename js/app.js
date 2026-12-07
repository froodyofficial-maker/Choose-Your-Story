// Router + story library.
import { h, $, toast, confirmDialog, hashStr } from './util.js';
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
getStore().then((s) => {
  modePill.textContent = s.mode === 'firebase' ? 'Live' : 'Demo mode';
  modePill.classList.add(s.mode === 'firebase' ? 'ok' : 'demo');
  modePill.title = s.mode === 'firebase'
    ? 'Connected to Firebase — published stories are visible to everyone'
    : 'Stories are saved in this browser only. Connect Firebase to share them (see FIREBASE_SETUP.md).';
}).catch(() => {
  modePill.textContent = 'Offline';
  modePill.classList.add('err');
});

/* ───────────── library ───────────── */
function storyCard(s, mine) {
  const m = normalizeMeta(s, s.id);
  const tilt = ((hashStr(m.id) % 9) - 4) * 0.45;
  const card = h('article', { class: 'story-card', style: { '--tilt': `${tilt}deg` } },
    h('a', { class: 'card-link', href: `#/read/${encodeURIComponent(m.id)}` },
      m.coverThumb ? h('div', { class: 'card-cover' }, h('img', { src: m.coverThumb, alt: '', loading: 'lazy' })) : null,
      h('h3', {}, m.title),
      h('p', { class: 'by' }, `by ${m.authorName || 'Anonymous'}`),
      m.description ? h('p', { class: 'desc' }, m.description) : null,
      h('p', { class: 'stats' },
        `${m.pageCount} page${m.pageCount === 1 ? '' : 's'} · ${m.endingCount} ending${m.endingCount === 1 ? '' : 's'}`,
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

async function mountLibrary(root) {
  const grid = h('div', { class: 'grid' }, h('p', { class: 'loading' }, 'Unfolding stories…'));
  const mineGrid = h('div', { class: 'grid' });
  const mineSection = h('section', { class: 'mine hidden' }, h('h2', {}, 'My stories'), mineGrid);
  const search = h('input', { class: 'input search', type: 'search', placeholder: 'Search stories, authors…', 'aria-label': 'Search stories' });
  const banner = isFirebaseConfigured() ? null : h('div', { class: 'banner' },
    h('strong', {}, 'Demo mode. '),
    'Stories you make are saved in this browser only. Connect Firebase (see FIREBASE_SETUP.md in the project) so anyone can publish and read them.');

  root.append(h('div', { class: 'library' },
    h('section', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('h1', {}, 'Choose ', h('span', { class: 'hl' }, 'your'), ' story'),
        h('p', {}, 'Remember folding a sheet of paper, writing a story on it, and letting a friend pick which flap to open next? Same idea — but the paper never tears. Read stories, or make your own with pens, pictures and text.'),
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
    h('section', { id: 'stories' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Stories'), search),
      grid),
  ));

  const store = await getStore();
  await seedSampleIfNeeded(store).catch((e) => console.warn('Could not add the example story', e));
  const [pub, mine] = await Promise.all([store.listPublished(), store.listMine()]);

  if (mine.length) {
    mineSection.classList.remove('hidden');
    mineGrid.replaceChildren(...mine.map((s) => storyCard(s, true)));
  }
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const list = pub.filter((s) => !q || `${s.title} ${s.authorName} ${s.description}`.toLowerCase().includes(q));
    grid.replaceChildren(...(list.length
      ? list.map((s) => storyCard(s, false))
      : [h('div', { class: 'empty small' },
          h('p', {}, q ? 'No stories match that search.' : 'No stories yet — be the first!'),
          q ? null : h('a', { class: 'btn primary', href: '#/new' }, 'Make a story'))]));
  };
  search.addEventListener('input', render);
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
  const stop = mountReader(root, data);
  return { cleanup: stop };
}

/* ───────────── router ───────────── */
const routes = [
  [/^#?\/?$/, (root) => mountLibrary(root)],
  [/^#\/read\/([\w-]+)$/, (root, id) => mountReadRoute(root, id)],
  [/^#\/new$/, (root) => mountEditor(root, null)],
  [/^#\/edit\/([\w-]+)$/, (root, id) => mountEditor(root, id)],
];

async function route() {
  if (current && current.cleanup) current.cleanup();
  current = null;
  app.replaceChildren();
  window.scrollTo(0, 0);
  document.title = 'Choose Your Story';
  const hash = location.hash || '#/';
  lastHash = hash;
  document.body.dataset.route = hash.split('/')[1] || 'home';
  for (const [re, mount] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    try {
      current = (await mount(app, ...m.slice(1).map(decodeURIComponent))) || {};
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

// A small example story so demo mode isn't empty. Doodles are drawn in code
// with slightly wobbly lines so they look hand-made.
import { h, PAGE_W as W, PAGE_H as H } from './util.js';

function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function doodle(seed, draw) {
  const c = h('canvas', { width: W, height: H });
  const ctx = c.getContext('2d');
  const r = rng(seed);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const wob = (pts, { color = '#1f2430', width = 3, close = false, fill = null } = {}) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const jx = x + (r() - 0.5) * 2.4, jy = y + (r() - 0.5) * 2.4;
      i ? ctx.lineTo(jx, jy) : ctx.moveTo(jx, jy);
    });
    if (close) ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  };
  const circle = (cx, cy, rad, opts) => {
    const pts = [];
    for (let a = 0; a <= Math.PI * 2 + 0.3; a += 0.25) pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    wob(pts, opts);
  };
  const wave = (x0, x1, y, amp = 8, len = 40, opts) => {
    const pts = [];
    for (let x = x0; x <= x1; x += 6) pts.push([x, y + Math.sin((x / len) * Math.PI * 2) * amp]);
    wob(pts, opts);
  };
  draw({ ctx, wob, circle, wave, r });
  return c.toDataURL('image/png');
}

const pencil = (wob, x, y, hgt, color) => {
  wob([[x, y], [x + 34, y], [x + 34, y - hgt], [x, y - hgt]], { close: true, fill: color, width: 3 });
  wob([[x, y - hgt], [x + 17, y - hgt - 42], [x + 34, y - hgt]], { close: true, fill: '#f3d9a4', width: 3 });
  wob([[x + 11, y - hgt - 28], [x + 17, y - hgt - 42], [x + 23, y - hgt - 28]], { close: true, fill: '#1f2430', width: 2 });
};

const txt = (id, html, x, y, w, size = 36, extra = {}) => ({ id, html, x, y, w, rot: 0, font: 'caveat', size, color: '#1f2430', align: 'left', bg: 'none', ...extra });

export function buildSample() {
  const id = 'sample-paper-woods';
  const pages = {
    start: {
      id: 'start', title: 'The fold', paper: 'lined',
      drawing: doodle(1, ({ wob, circle }) => {
        circle(680, 140, 46, { color: '#f08a24', width: 4, fill: 'rgba(245,197,24,.35)' });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          wob([[680 + Math.cos(a) * 62, 140 + Math.sin(a) * 62], [680 + Math.cos(a) * 84, 140 + Math.sin(a) * 84]], { color: '#f08a24', width: 4 });
        }
        // forked path
        wob([[380, 1000], [395, 880], [410, 780], [408, 720]], { color: '#8b5a2b', width: 5 });
        wob([[455, 1000], [440, 880], [440, 790], [445, 720]], { color: '#8b5a2b', width: 5 });
        wob([[408, 720], [330, 650], [230, 600], [150, 585]], { color: '#8b5a2b', width: 5 });
        wob([[445, 720], [520, 650], [620, 605], [700, 590]], { color: '#8b5a2b', width: 5 });
        wob([[425, 735], [350, 680], [250, 635], [160, 625]], { color: '#8b5a2b', width: 5 });
        wob([[425, 735], [510, 685], [610, 645], [700, 635]], { color: '#8b5a2b', width: 5 });
        wob([[110, 600], [120, 560]], { color: '#3a6ea5', width: 3 });
        wob([[730, 610], [740, 570]], { color: '#1f2430', width: 3 });
      }),
      images: [],
      texts: [
        txt('t1', '<b>The Paper Woods</b>', 70, 80, 520, 64, { color: '#3a6ea5' }),
        txt('t2', 'You wake up inside a folded piece of paper. Everything smells like pencil shavings.<br><br>In front of you, a path splits along two creases: one glows <font color="#3a6ea5">blue</font>, the other is drawn in thick, scribbly <b>ink</b>.', 70, 200, 650, 38),
      ],
      choices: [
        { id: 'c1', label: 'Follow the blue crease', target: 'pencils' },
        { id: 'c2', label: 'Follow the inky path', target: 'lake' },
      ],
    },
    pencils: {
      id: 'pencils', title: 'Pencil forest', paper: 'plain',
      drawing: doodle(2, ({ wob }) => {
        const cols = ['#f5c518', '#3c9d5d', '#d9563f', '#3a6ea5', '#e46aa6', '#f08a24'];
        [[90, 380], [190, 460], [300, 340], [440, 420], [560, 300], [660, 400]].forEach(([x, hh], i) => pencil(wob, x, 1000, hh, cols[i]));
        wob([[40, 1000], [780, 1000]], { width: 4 });
      }),
      images: [],
      texts: [
        txt('t1', 'The blue crease leads into a forest of <b>giant pencils</b>. Some are sharpened to a point; some are worn down to stubs.<br><br>High above, at the tip of the tallest pencil, something is twinkling.', 70, 80, 660, 38),
      ],
      choices: [
        { id: 'c1', label: 'Climb the tallest pencil', target: 'stars' },
        { id: 'c2', label: 'Go back to the fold', target: 'start' },
      ],
    },
    lake: {
      id: 'lake', title: 'Ink lake', paper: 'grid',
      drawing: doodle(3, ({ wave, wob }) => {
        wob([[60, 640], [200, 600], [420, 610], [620, 590], [760, 640], [760, 1000], [60, 1000]], { close: true, fill: 'rgba(58,110,165,.25)', color: '#3a6ea5', width: 4 });
        for (let y = 690; y < 980; y += 55) wave(100, 720, y, 7, 50, { color: '#3a6ea5', width: 3 });
      }),
      images: [],
      texts: [
        txt('t1', 'The inky path ends at a lake of <b>dark blue ink</b>. It is perfectly still.<br><br>On the other side you can see the edge of the page — and maybe a way out.', 70, 80, 660, 38),
        txt('t2', 'don\'t get splashed!', 470, 470, 260, 30, { bg: 'sticky', rot: 4, font: 'patrick' }),
      ],
      choices: [
        { id: 'c1', label: 'Swim across', target: 'swim' },
        { id: 'c2', label: 'Fold a paper boat', target: 'boat' },
      ],
    },
    stars: {
      id: 'stars', title: 'Ending: the stars', paper: 'kraft', ending: 'win', endingText: 'You reached the stars!',
      drawing: doodle(4, ({ wob, circle, r }) => {
        circle(620, 200, 70, { color: '#f5c518', width: 4, fill: 'rgba(245,197,24,.5)' });
        for (let i = 0; i < 14; i++) {
          const x = 80 + r() * 660, y = 520 + r() * 430, s = 10 + r() * 14;
          wob([[x - s, y], [x + s, y]], { color: '#fff7d6', width: 3 });
          wob([[x, y - s], [x, y + s]], { color: '#fff7d6', width: 3 });
        }
      }),
      images: [],
      texts: [
        txt('t1', 'You climb and climb until the pencil tip pokes right through the top of the page.<br><br>Outside, the sky is full of stars someone drew just for you. You stay and add a few of your own.', 70, 80, 470, 38),
        txt('t2', 'THE END ★', 250, 900, 320, 56, { align: 'center', color: '#fff7d6', font: 'marker' }),
      ],
      choices: [],
    },
    swim: {
      id: 'swim', title: 'Ending: inky swim', paper: 'plain', ending: 'lose', endingText: 'Oops — you turned into an ink fish.',
      drawing: doodle(5, ({ wob, circle }) => {
        wob([[200, 600], [300, 540], [420, 600], [300, 660]], { close: true, fill: 'rgba(58,110,165,.6)', color: '#1f2430', width: 4 });
        wob([[420, 600], [480, 550], [480, 650]], { close: true, fill: 'rgba(58,110,165,.6)', color: '#1f2430', width: 4 });
        circle(260, 590, 7, { fill: '#1f2430' });
      }),
      images: [],
      texts: [
        txt('t1', 'You dive in. The ink is warm, and by the time you reach the other side you are <b>completely blue</b>.<br><br>You are now a tiny ink fish. Honestly? It suits you.', 70, 80, 660, 38),
        txt('t2', 'THE END', 250, 860, 320, 60, { align: 'center', color: '#3a6ea5', font: 'marker' }),
      ],
      choices: [],
    },
    boat: {
      id: 'boat', title: 'Ending: paper boat', paper: 'dots', ending: 'win', endingText: 'You sailed off the edge of the page!',
      drawing: doodle(6, ({ wob, wave }) => {
        wob([[230, 640], [590, 640], [520, 720], [300, 720]], { close: true, fill: 'rgba(240,138,36,.35)', width: 4 });
        wob([[300, 640], [410, 470], [520, 640]], { close: true, fill: 'rgba(255,255,255,.9)', width: 4 });
        wave(120, 700, 740, 8, 45, { color: '#3a6ea5', width: 4 });
      }),
      images: [],
      texts: [
        txt('t1', 'You tear off a corner of the sky, fold it seven times, and set your boat on the ink.<br><br>It carries you gently to the edge of the page, where a hand is already turning it over to a brand new story…', 70, 80, 660, 38),
        txt('t2', 'THE END', 250, 860, 320, 60, { align: 'center', color: '#d9563f', font: 'marker' }),
      ],
      choices: [],
    },
  };
  const order = ['start', 'pencils', 'lake', 'stars', 'swim', 'boat'];
  const meta = {
    id,
    title: 'The Paper Woods',
    description: 'You wake up inside a folded piece of paper. Which crease will you follow? (An example story — make your own!)',
    authorName: 'Choose Your Story',
    ownerUid: 'example',
    startPageId: 'start',
    pageOrder: order,
    published: true,
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now() - 86400000,
    pageSize: 'full',
    pageCount: order.length,
    endingCount: 3,
    winCount: 2,
    loseCount: 1,
    bet: { tries: 2, coins: 10 },
    franchiseId: 'paper-tales',
    franchiseName: 'Paper Tales',
  };
  return { meta, pages };
}

const EXAMPLE_FRANCHISE = {
  id: 'paper-tales', name: 'Paper Tales', ownerUid: 'example', ownerName: 'Choose Your Story',
  description: 'Adventures that happen inside folded paper. (An example franchise — start your own!)',
};

let seeding = null;
export function seedSampleIfNeeded(store) {
  if (store.mode !== 'local' || localStorage.getItem('cys.seeded2')) return Promise.resolve();
  if (!seeding) seeding = seed(store).finally(() => { seeding = null; });
  return seeding;
}

async function seed(store) {
  const { meta, pages } = buildSample();
  // Someone who deleted the old example story doesn't want it back.
  if (localStorage.getItem('cys.seeded') && !(await store.getStory(meta.id))) { localStorage.setItem('cys.seeded2', '1'); return; }
  const t = Date.now() - 86400000;
  const rows = [['franchises', { ...EXAMPLE_FRANCHISE, createdAt: t, updatedAt: t }]];
  if (!(await store.getUser('example'))) {
    rows.push(['users', { uid: 'example', name: 'Choose Your Story', coins: 100, won: 0, lost: 0, beaten: 0, defended: 0, createdAt: t, updatedAt: t }]);
  }
  await store.seed(rows);
  await store.saveStory(meta, pages, []);
  localStorage.setItem('cys.seeded', '1');
  localStorage.setItem('cys.seeded2', '1');
}

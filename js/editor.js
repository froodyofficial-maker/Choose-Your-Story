// The story maker: drawing tools, text boxes, pictures, pages and choices.
import {
  h, $, $$, uid as rid, toast, confirmDialog, alertDialog, formDialog, clamp, coins, BET_LIMITS, escapeHTML, loadImage, encodeCanvas,
  FONTS, PAPERS, COLORS, PAGE_SIZES, DEFAULT_PAGE_SIZE, pageSize, COVER_ID, TEXT_TYPES, PEN_SIZES, ENDINGS,
} from './util.js';
import { normalizePage, normalizeMeta, normalizeBet } from './sanitize.js';
import { paperClass, imageEl, textEl, styleImage, styleText, sizeSheet, renderThumb } from './paper.js';
import { getStore, explainError } from './store.js';
import { mountReader } from './reader.js';

const DS = 1.5;              // drawing canvas pixel density
const MAX_DOC = 950_000;     // Firestore documents max out at ~1 MiB
const DRAW_TOOLS = ['pen', 'marker', 'eraser', 'line', 'arrow', 'rect', 'ellipse'];

const ICONS = {
  select: '<path d="M5 3l6 17 2.4-7.1L20 10.5z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  marker: '<path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4"/>',
  eraser: '<path d="M7 21l-4.3-4.3a1 1 0 010-1.4l10-10a1 1 0 011.4 0l5.6 5.6a1 1 0 010 1.4L11 21z"/><path d="M22 21H7"/><path d="M5 11l9 9"/>',
  line: '<path d="M5 19L19 5"/>',
  arrow: '<path d="M5 19L19 5"/><path d="M10 5h9v9"/>',
  rect: '<rect x="3" y="5" width="18" height="14" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9.5" ry="7"/>',
  text: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-15-6.7L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0115-6.7L21 13"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>',
  fill: '<path d="M19 11l-8-8-8.6 8.6a2 2 0 000 2.8l5.2 5.2a2 2 0 002.8 0z"/><path d="M5 2l5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 11-4 0c0-1.6 2-4 2-4s2 2.4 2 4z"/>',
  alignLeft: '<path d="M3 6h18M3 12h12M3 18h16"/>',
  alignCenter: '<path d="M3 6h18M6 12h12M4 18h16"/>',
  alignRight: '<path d="M3 6h18M9 12h12M5 18h16"/>',
  front: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 011-1h11"/>',
  back: '<rect x="3" y="3" width="13" height="13" rx="2"/><path d="M20 8v11a1 1 0 01-1 1H8"/>',
  tape: '<path d="M4 7l13-4 3 4-13 4z"/><path d="M7 11v9M17 7v9"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

const isField = (el) => !!(el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]'));

export async function mountEditor(root, storyId, { franchiseId: presetFranchise = null } = {}) {
  const store = await getStore();

  /* ───────────── load / create ───────────── */
  let meta, pages, savedPageIds = new Set();
  if (storyId) {
    const data = await store.getStory(storyId);
    if (!data) {
      root.append(h('div', { class: 'empty' }, h('h2', {}, 'Story not found'), h('a', { class: 'btn primary', href: '#/' }, 'Back to stories')));
      return {};
    }
    if (data.meta.ownerUid !== store.uid) {
      root.append(h('div', { class: 'empty' },
        h('h2', {}, 'This story belongs to someone else'),
        h('p', {}, 'You can read it, but only its author can edit it.'),
        h('a', { class: 'btn primary', href: `#/read/${storyId}` }, 'Read it')));
      return {};
    }
    meta = normalizeMeta(data.meta, storyId);
    pages = {};
    for (const [id, p] of Object.entries(data.pages)) pages[id] = normalizePage(p, id);
    savedPageIds = new Set(Object.keys(pages));
  } else {
    const first = blankPage('The beginning');
    meta = normalizeMeta({
      id: rid(), title: '', authorName: localStorage.getItem('cys.author') || '', ownerUid: store.uid,
      startPageId: first.id, pageOrder: [first.id], published: false, createdAt: Date.now(),
      pageSize: DEFAULT_PAGE_SIZE, franchiseId: presetFranchise,
    });
    meta.title = '';
    pages = { [first.id]: first };
  }
  meta.pageOrder = meta.pageOrder.filter((id) => pages[id] && id !== COVER_ID);
  for (const id of Object.keys(pages)) if (id !== COVER_ID && !meta.pageOrder.includes(id)) meta.pageOrder.push(id);
  meta.hasCover = !!pages[COVER_ID];
  if (!meta.pageOrder.length) { const p = blankPage('The beginning'); pages[p.id] = p; meta.pageOrder.push(p.id); }
  if (!pages[meta.startPageId]) meta.startPageId = meta.pageOrder[0];

  let dirty = !storyId;
  const dirtyPages = new Set(storyId ? [] : Object.keys(pages));
  let cur = meta.startPageId;
  const page = () => pages[cur];

  let tool = 'pen';
  let color = COLORS[0];
  let size = 5;
  let fillShapes = false;
  let textFont = 'caveat';
  let textType = 'body';
  let dims = pageSize(meta.pageSize);
  let textSize = dims.text;
  let selectedId = null;
  let zoom = 'fit';
  let scale = 1;
  let saving = false;

  function blankPage(title) {
    return { id: rid(), title, paper: 'plain', drawing: null, ending: 'end', endingText: '', images: [], texts: [], choices: [] };
  }

  /* ───────────── DOM ───────────── */
  const imagesLayer = h('div', { class: 'layer images' });
  const textsLayer = h('div', { class: 'layer texts' });
  const canvas = h('canvas', { class: 'layer drawing' });
  const preview = h('canvas', { class: 'layer preview' });
  const ctx = canvas.getContext('2d');
  const pctx = preview.getContext('2d');

  const sheet = h('div', { class: 'sheet editing' }, imagesLayer, canvas, preview, textsLayer);
  const scaleBox = h('div', { class: 'scale-box' }, sheet);
  const sheetArea = h('div', { class: 'sheet-area' }, scaleBox);
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });

  // Story panel
  const titleIn = h('input', { class: 'input', placeholder: 'My amazing story', maxlength: 120, value: meta.title });
  const authorIn = h('input', { class: 'input', placeholder: 'Your name (or a pen name)', maxlength: 60, value: meta.authorName });
  const descIn = h('textarea', { class: 'input', rows: 3, placeholder: 'What is it about? (shown on the story card)', maxlength: 600 });
  descIn.value = meta.description;
  const sizeSel = h('select', { class: 'input', onchange: () => changePageSize(sizeSel.value) },
    PAGE_SIZES.map((z) => h('option', { value: z.id }, z.label)));
  sizeSel.value = meta.pageSize;
  const coverSlot = h('div', { class: 'cover-slot' });

  // Franchise + bet
  const franSel = h('select', { class: 'input' });
  const betChk = h('input', { type: 'checkbox' });
  betChk.checked = !!meta.bet;
  const triesIn = h('input', { class: 'input', type: 'number', min: 1, max: BET_LIMITS.tries, step: 1, value: meta.bet ? meta.bet.tries : 2, 'aria-label': 'Tries' });
  const coinsIn = h('input', { class: 'input', type: 'number', min: 1, max: BET_LIMITS.coins, step: 1, value: meta.bet ? meta.bet.coins : 5, 'aria-label': 'Coins' });
  const betHint = h('p', { class: 'hint bet-hint' });
  const betFields = h('div', { class: 'bet-fields' },
    h('label', {}, triesIn, h('span', {}, 'tries')),
    h('span', { class: 'bet-eq' }, '='),
    h('label', {}, coinsIn, h('span', {}, '🪙 coins')));
  const pageList = h('ol', { class: 'page-list' });
  const statusPill = h('span', { class: 'pill' });

  const aside = h('aside', { class: 'ed-side' },
    h('details', { class: 'side-box', open: true },
      h('summary', {}, 'Story'),
      h('label', { class: 'field' }, h('span', {}, 'Title'), titleIn),
      h('label', { class: 'field' }, h('span', {}, 'Author'), authorIn),
      h('label', { class: 'field' }, h('span', {}, 'Description'), descIn),
      h('label', { class: 'field' }, h('span', {}, 'Page size'), sizeSel),
      h('p', { class: 'hint size-hint' }, 'How big each page is. Fold a sheet in half twice and each square is one page — that\'s the classic size.'),
      h('label', { class: 'field' }, h('span', {}, 'Franchise'), franSel),
      h('p', { class: 'hint' }, 'Part of a series? File it under one of your franchises.'),
    ),
    h('details', { class: 'side-box bet-box', open: true },
      h('summary', {}, 'Bet 🎲'),
      h('label', { class: 'check' }, betChk, ' Bet that readers can\'t beat it'),
      betFields,
      betHint,
    ),
    h('details', { class: 'side-box', open: true },
      h('summary', {}, 'Pages'),
      coverSlot,
      pageList,
      h('button', { class: 'btn ghost small wide', onclick: () => addPage() }, '+ Add a page'),
      h('p', { class: 'hint' }, 'Each page is one sheet of paper. Choices at the bottom connect the pages together.'),
    ),
    storyId ? h('button', { class: 'btn danger-ghost small wide', onclick: deleteStory }, 'Delete this story') : null,
  );

  // Top bar
  const saveBtn = h('button', { class: 'btn', onclick: () => save() }, 'Save');
  const publishBtn = h('button', { class: 'btn primary', onclick: () => save({ publish: !meta.published }) });
  const topBar = h('div', { class: 'ed-top' },
    h('a', { class: 'btn ghost small', href: '#/' }, '← Stories'),
    h('div', { class: 'ed-top-title' }, h('strong', {}, 'Story maker'), statusPill),
    h('div', { class: 'ed-top-actions' },
      h('button', { class: 'btn ghost', onclick: openPreview, html: `${icon('play')}<span>Preview</span>` }),
      saveBtn, publishBtn),
  );

  // Toolbar
  const toolBtns = {};
  const toolBtn = (id, label, key) => {
    const b = h('button', { class: 'tbtn', title: `${label}${key ? ` (${key})` : ''}`, 'aria-label': label, html: icon(id), onclick: () => setTool(id) });
    toolBtns[id] = b;
    return b;
  };
  const undoBtn = h('button', { class: 'tbtn', title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo', html: icon('undo'), onclick: undo });
  const redoBtn = h('button', { class: 'tbtn', title: 'Redo (Ctrl+Shift+Z)', 'aria-label': 'Redo', html: icon('redo'), onclick: redo });
  const swatches = h('div', { class: 'swatches' }, COLORS.map((c) =>
    h('button', { class: 'swatch', style: { background: c }, title: c, 'aria-label': `Color ${c}`, 'data-color': c, onmousedown: (e) => e.preventDefault(), onclick: () => setColor(c) })));
  const customColor = h('input', { type: 'color', class: 'color-in', value: color, title: 'Pick any color', oninput: (e) => setColor(e.target.value) });
  const sizeIn = h('input', { type: 'range', min: 1, max: 60, value: size, class: 'size-in', title: 'Any size', 'aria-label': 'Pen size', oninput: (e) => setSize(+e.target.value) });
  const sizeDotEl = h('span', { class: 'size-dot' });
  const sizeBtns = PEN_SIZES.map((z) => h('button', {
    class: 'tbtn size-btn', 'data-size': z.size, title: `${z.label} pen (${z.size})`, 'aria-label': `${z.label} pen`,
    onclick: () => { setSize(z.size); if (!DRAW_TOOLS.includes(tool)) setTool('pen'); },
  }, h('span', { class: 'size-btn-dot', style: { width: `${Math.min(24, 3 + z.size * 0.55)}px`, height: `${Math.min(24, 3 + z.size * 0.55)}px` } })));
  const fillBtn = h('button', { class: 'tbtn', title: 'Fill shapes', 'aria-label': 'Fill shapes', html: icon('fill'), onclick: () => { fillShapes = !fillShapes; fillBtn.classList.toggle('on', fillShapes); } });

  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'tgroup' },
      toolBtn('select', 'Select & move', 'V'), toolBtn('pen', 'Pen', 'P'), toolBtn('marker', 'Highlighter', 'M'),
      toolBtn('eraser', 'Eraser', 'E')),
    h('div', { class: 'tgroup' },
      toolBtn('line', 'Line', 'L'), toolBtn('arrow', 'Arrow', 'A'), toolBtn('rect', 'Rectangle', 'R'),
      toolBtn('ellipse', 'Circle / oval', 'O'), fillBtn),
    h('div', { class: 'tgroup' },
      toolBtn('text', 'Text', 'T'),
      h('button', { class: 'tbtn', title: 'Add pictures from your library', 'aria-label': 'Add picture', html: icon('image'), onclick: () => fileInput.click() }),
      h('button', { class: 'tbtn', title: 'Paste picture (Ctrl+V)', 'aria-label': 'Paste picture', html: icon('paste'), onclick: pasteFromClipboard })),
    h('div', { class: 'tgroup colors' }, swatches, customColor),
    h('div', { class: 'tgroup sizes' }, ...sizeBtns, sizeIn, sizeDotEl),
    h('div', { class: 'tgroup' }, undoBtn, redoBtn,
      h('button', { class: 'tbtn', title: 'Clear drawing on this page', 'aria-label': 'Clear drawing', html: icon('trash'), onclick: clearDrawing })),
  );

  // Context bar (text / image options)
  const fontSel = h('select', { class: 'input small', title: 'Font', onchange: (e) => setTextProp('font', e.target.value) },
    FONTS.map((f) => h('option', { value: f.id }, f.label)));
  const fontSizeIn = h('input', { type: 'number', class: 'input small num', min: 8, max: 220, value: textSize, title: 'Text size', onchange: (e) => setTextProp('size', clamp(+e.target.value || 32, 8, 220)) });
  const fmtBtn = (cmd, label, title) => h('button', { class: `tbtn fmt fmt-${cmd}`, title, onmousedown: (e) => e.preventDefault(), onclick: () => format(cmd) }, label);
  const alignBtns = ['left', 'center', 'right'].map((a) =>
    h('button', { class: 'tbtn', title: `Align ${a}`, 'data-align': a, onmousedown: (e) => e.preventDefault(), html: icon(`align${a[0].toUpperCase()}${a.slice(1)}`), onclick: () => setTextProp('align', a) }));
  const bgSel = h('select', { class: 'input small', title: 'Background', onchange: (e) => setTextProp('bg', e.target.value) },
    h('option', { value: 'none' }, 'No background'), h('option', { value: 'sticky' }, 'Sticky note'), h('option', { value: 'card' }, 'White card'),
    h('option', { value: 'speech' }, 'Speech bubble'), h('option', { value: 'thought' }, 'Thought bubble'));
  const typeBtns = TEXT_TYPES.map((tt) => h('button', {
    class: `type-chip type-${tt.id}`, 'data-type': tt.id, title: tt.label, onmousedown: (e) => e.preventDefault(),
    onclick: () => setTextType(tt.id),
  }, tt.label));
  const typeRow = h('div', { class: 'type-row' }, h('span', { class: 'ctx-label' }, 'Kind of text'), ...typeBtns);
  const textBar = h('div', { class: 'ctxbar text-bar' },
    typeRow,
    h('span', { class: 'ctx-label' }, 'Style'), fontSel, fontSizeIn,
    fmtBtn('bold', 'B', 'Bold (Ctrl+B)'), fmtBtn('italic', 'I', 'Italic (Ctrl+I)'), fmtBtn('underline', 'U', 'Underline (Ctrl+U)'), fmtBtn('strikeThrough', 'S', 'Strikethrough'),
    ...alignBtns, bgSel,
    h('span', { class: 'hint' }, 'Highlight words, then pick a color to color just those.'));
  const tapeBtn = h('button', { class: 'tbtn', title: 'Tape it to the page', html: icon('tape'), onclick: () => setImageProp('tape') });
  const imageBar = h('div', { class: 'ctxbar image-bar' },
    h('span', { class: 'ctx-label' }, 'Picture'), tapeBtn,
    h('button', { class: 'tbtn', title: 'Bring to front', html: icon('front'), onclick: () => reorder(1) }),
    h('button', { class: 'tbtn', title: 'Send to back', html: icon('back'), onclick: () => reorder(-1) }),
    h('button', { class: 'tbtn', title: 'Delete picture', html: icon('trash'), onclick: () => deleteObj(selectedId) }),
    h('span', { class: 'hint' }, 'Drag to move · corner to resize (Shift = free) · top dot to rotate'));

  // Page header
  const pageTitleIn = h('input', { class: 'input page-title-in', maxlength: 80, placeholder: 'Page name (only you see this)' });
  const paperSel = h('select', { class: 'input small', title: 'Paper', onchange: (e) => { checkpoint(); page().paper = e.target.value; applyPaper(); markPage(); } },
    PAPERS.map((p) => h('option', { value: p.id }, `${p.label} paper`)));
  const startBtn = h('button', { class: 'btn ghost small' });
  const delPageBtn = h('button', { class: 'btn danger-ghost small', onclick: () => deletePage(cur) }, 'Delete page');
  const zoomLabel = h('span', { class: 'zoom-label' });
  const pageHead = h('div', { class: 'page-head' },
    pageTitleIn, paperSel, startBtn, delPageBtn,
    h('div', { class: 'zoom' },
      h('button', { class: 'tbtn small', title: 'Zoom out', onclick: () => setZoom(-0.1) }, '−'),
      h('button', { class: 'tbtn small zoom-fit', title: 'Fit to screen', onclick: () => setZoom('fit') }, zoomLabel),
      h('button', { class: 'tbtn small', title: 'Zoom in', onclick: () => setZoom(0.1) }, '+')),
  );

  // Choices
  const choiceList = h('div', { class: 'choice-list' });
  const choicesTitle = h('h3', {}, 'Choices at the bottom of this page');
  const choicesHint = h('p', { class: 'hint' }, 'What can the reader do next? Each choice opens another page. No choices = this page is an ending.');
  const addChoiceBtn = h('button', { class: 'btn ghost small', onclick: addChoice }, '+ Add a choice');
  const choicesPanel = h('section', { class: 'choices-panel' }, choicesTitle, choicesHint, choiceList, addChoiceBtn);

  const TIPS = {
    select: 'Click a picture or text box to move, resize, rotate or delete it.',
    pen: 'Draw freely. Works great with a stylus or finger too.',
    marker: 'See-through highlighter — great for coloring in.',
    eraser: 'Rubs out drawing (pictures and text stay put).',
    line: 'Drag to draw a line. Hold Shift for straight angles.',
    arrow: 'Drag to draw an arrow. Hold Shift for straight angles.',
    rect: 'Drag to draw a box. Hold Shift for a square. Paint-bucket button = filled.',
    ellipse: 'Drag to draw an oval. Hold Shift for a circle. Paint-bucket button = filled.',
  };
  const tipText = h('span', {});
  const tipBar = h('div', { class: 'ctxbar tip-bar' }, h('span', { class: 'ctx-label' }, 'Tip'), tipText,
    h('span', { class: 'hint' }, 'Add pictures with the picture button, drag & drop, or paste (Ctrl+V / ⌘V).'));
  const ctxSlot = h('div', { class: 'ctxslot' }, tipBar, textBar, imageBar);
  const main = h('section', { class: 'ed-main' }, toolbar, ctxSlot, pageHead, sheetArea, choicesPanel);
  const view = h('div', { class: 'editor-view' }, topBar, h('div', { class: 'editor' }, aside, main), fileInput);
  root.append(view);

  /* ───────────── story fields ───────────── */
  titleIn.addEventListener('input', () => { meta.title = titleIn.value; markMeta(); });
  authorIn.addEventListener('input', () => { meta.authorName = authorIn.value; markMeta(); });
  descIn.addEventListener('input', () => { meta.description = descIn.value; markMeta(); });

  /* ───────────── franchise ───────────── */
  let myFrans = [];
  function renderFranSel() {
    franSel.replaceChildren(
      h('option', { value: '' }, '— None —'),
      ...myFrans.map((f) => h('option', { value: f.id }, f.name)),
      h('option', { value: '__new' }, '+ New franchise…'));
    franSel.value = meta.franchiseId && myFrans.some((f) => f.id === meta.franchiseId) ? meta.franchiseId : '';
  }
  store.listMyFranchises().then((list) => {
    myFrans = list;
    const f = myFrans.find((x) => x.id === meta.franchiseId);
    if (meta.franchiseId && !f) { meta.franchiseId = null; meta.franchiseName = ''; } // franchise was deleted
    else if (f && f.name !== meta.franchiseName) meta.franchiseName = f.name;
    renderFranSel();
  }).catch((e) => { console.warn('Could not load franchises', e); renderFranSel(); });
  renderFranSel();
  franSel.addEventListener('change', async () => {
    if (franSel.value === '__new') {
      const out = await formDialog({
        title: 'Start a franchise',
        text: 'A franchise is a series of stories that belong together — a world, a hero, a saga.',
        fields: [
          { name: 'name', label: 'Name', max: 80, required: true, placeholder: 'e.g. The Paper Woods saga' },
          { name: 'description', label: 'What is it about?', type: 'textarea', max: 400 },
        ],
        okText: 'Create franchise',
      });
      if (out && out.name) {
        const now = Date.now();
        const f = { id: rid(), name: out.name.slice(0, 80), description: out.description.slice(0, 400), ownerUid: store.uid, ownerName: (meta.authorName || localStorage.getItem('cys.author') || '').trim().slice(0, 60), createdAt: now, updatedAt: now };
        try {
          await store.saveFranchise(f);
          myFrans.unshift(f);
          meta.franchiseId = f.id;
          meta.franchiseName = f.name;
          markMeta();
          toast(`"${f.name}" created 📚`, 'ok');
        } catch (e) { toast(explainError(e), 'error', 7000); }
      }
      renderFranSel();
      return;
    }
    const f = myFrans.find((x) => x.id === franSel.value);
    meta.franchiseId = f ? f.id : null;
    meta.franchiseName = f ? f.name : '';
    markMeta();
  });

  /* ───────────── bet ───────────── */
  let myCoins = null;
  store.me().then((u) => { myCoins = u.coins; renderBetHint(); }).catch(() => {});
  function readBet() {
    meta.bet = betChk.checked ? normalizeBet({ tries: Math.round(+triesIn.value), coins: Math.round(+coinsIn.value) }) : null;
  }
  function renderBetHint() {
    triesIn.disabled = coinsIn.disabled = !betChk.checked;
    betFields.classList.toggle('off', !betChk.checked);
    const b = meta.bet;
    const tw = (n) => `${n} ${n === 1 ? 'try' : 'tries'}`;
    betHint.replaceChildren(...(b
      ? [`Readers who reach a 🏆 winning ending within ${tw(b.tries)} take ${coins(b.coins)} from you. If they run out of tries, you take ${coins(b.coins)} of theirs.`,
        myCoins != null ? h('span', { class: myCoins < b.coins ? 'bet-low' : '' }, ` You have ${myCoins} 🪙${myCoins < b.coins ? ' — not enough to cover it, so nobody can take the bet yet.' : '.'}`) : null]
      : ['Put coins on it! Say how many tries readers get and how many coins you bet. Everybody starts with 100.']));
  }
  betChk.addEventListener('change', () => { readBet(); renderBetHint(); markMeta(); });
  for (const el of [triesIn, coinsIn]) {
    el.addEventListener('input', () => { readBet(); renderBetHint(); markMeta(); });
    el.addEventListener('change', () => {
      const max = el === triesIn ? BET_LIMITS.tries : BET_LIMITS.coins;
      el.value = clamp(Math.round(+el.value) || 1, 1, max);
      readBet(); renderBetHint();
    });
  }
  renderBetHint();
  pageTitleIn.addEventListener('input', () => { page().title = pageTitleIn.value; markPage(); renderPageList(); renderChoices(true); });

  function markMeta() { dirty = true; updateStatus(); }
  function markPage(id = cur) { dirty = true; dirtyPages.add(id); updateStatus(); }
  function updateStatus() {
    statusPill.textContent = meta.published ? 'Published' : 'Draft';
    statusPill.className = `pill ${meta.published ? 'ok' : ''}`;
    publishBtn.textContent = meta.published ? 'Unpublish' : 'Publish';
    publishBtn.className = `btn ${meta.published ? 'ghost' : 'primary'}`;
    saveBtn.textContent = saving ? 'Saving…' : dirty ? 'Save' : 'Saved ✓';
    saveBtn.disabled = saving;
    publishBtn.disabled = saving;
  }

  /* ───────────── scaling ───────────── */
  function fit() {
    const avail = Math.max(200, sheetArea.clientWidth - 24);
    // fit the width; small pages get enlarged (up to the size of a full sheet) if they also fit the height
    const fitS = Math.min(avail / dims.w, 816 / dims.w, Math.max(1, (window.innerHeight - 230) / dims.h));
    scale = zoom === 'fit' ? fitS : zoom;
    scaleBox.style.width = `${dims.w * scale}px`;
    scaleBox.style.height = `${dims.h * scale}px`;
    sheet.style.transform = `scale(${scale})`;
    sheet.style.setProperty('--inv', String(1 / scale));
    zoomLabel.textContent = zoom === 'fit' ? 'Fit' : `${Math.round(scale * 100)}%`;
  }
  function setZoom(d) {
    zoom = d === 'fit' ? 'fit' : clamp(Math.round(((zoom === 'fit' ? scale : zoom) + d) * 10) / 10, 0.3, 2);
    fit();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(sheetArea);

  const pt = (e) => {
    const r = sheet.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  /* ───────────── tools ───────────── */
  function setTool(t) {
    tool = t;
    for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', k === t);
    sheet.classList.toggle('mode-draw', DRAW_TOOLS.includes(t));
    sheet.classList.toggle('mode-select', t === 'select');
    sheet.classList.toggle('mode-text', t === 'text');
    sheet.dataset.tool = t;
    if (DRAW_TOOLS.includes(t)) select(null);
    updateBars();
  }
  function setColor(c) {
    color = c;
    customColor.value = /^#[0-9a-f]{6}$/i.test(c) ? c : customColor.value;
    $$('.swatch', swatches).forEach((s) => s.classList.toggle('on', s.dataset.color === c));
    sizeDot();
    const t = selectedText();
    if (t) {
      const body = textBody(t.id);
      if (restoreSelectionIn(body)) {
        checkpoint();
        document.execCommand('styleWithCSS', false, false);
        document.execCommand('foreColor', false, c);
        syncText(t, body);
      } else {
        setTextProp('color', c);
      }
    }
    if (tool === 'eraser' || tool === 'select') { if (!t) setTool('pen'); }
  }
  function setSize(n) {
    size = clamp(Math.round(n), 1, 60);
    sizeIn.value = size;
    sizeDot();
  }
  function sizeDot() {
    sizeBtns.forEach((b) => b.classList.toggle('on', +b.dataset.size === size));
    sizeBtns.forEach((b) => { b.firstChild.style.background = color; });
    const d = clamp(size, 3, 26);
    Object.assign(sizeDotEl.style, { width: `${d}px`, height: `${d}px`, background: color });
    sizeDotEl.title = `${size}px`;
  }

  /* ───────────── drawing ───────────── */
  let drawingURL = null;   // cached PNG of the canvas
  let drawingStale = false;
  let hasInk = false;
  let stroke = null;

  function getDrawingURL() {
    if (drawingStale) { drawingURL = hasInk ? canvas.toDataURL('image/png') : null; drawingStale = false; }
    return drawingURL;
  }
  async function setDrawing(url) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    drawingURL = url; drawingStale = false; hasInk = !!url;
    if (url) {
      const forPage = cur;
      try {
        const img = await loadImage(url);
        if (forPage === cur && drawingURL === url) ctx.drawImage(img, 0, 0, dims.w, dims.h);
      } catch { /* ignore broken drawing */ }
    }
  }

  function strokeStyle(c2, t) {
    c2.lineCap = 'round'; c2.lineJoin = 'round';
    c2.strokeStyle = color; c2.fillStyle = color;
    c2.lineWidth = t === 'marker' ? size * 3 + 6 : t === 'eraser' ? size * 3 + 4 : size;
    c2.globalCompositeOperation = t === 'eraser' ? 'destination-out' : 'source-over';
  }

  // Clicking the paper should leave the story-title box etc., so shortcuts work again.
  const leaveFields = () => {
    const a = document.activeElement;
    if (a && a !== document.body && isField(a) && !sheet.contains(a)) a.blur();
  };

  // A stroke only starts once the pointer actually moves, so a plain tap on a
  // picture or text box can pick it up for editing instead of leaving a dot.
  const TAP_SLOP = 4; // screen pixels
  preview.addEventListener('pointerdown', (e) => {
    if (!DRAW_TOOLS.includes(tool) || (e.button !== 0 && e.pointerType === 'mouse')) return;
    e.preventDefault();
    leaveFields();
    preview.setPointerCapture(e.pointerId);
    const p = pt(e);
    stroke = { tool, pts: [p], start: p, last: p, shift: e.shiftKey, started: false, before: snapshot(), down: e };
  });
  function beginStroke() {
    stroke.started = true;
    pushHistory(stroke.before);
    if (stroke.tool === 'pen' || stroke.tool === 'eraser') {
      const p = stroke.start;
      strokeStyle(ctx, stroke.tool);
      ctx.lineWidth = widthFor(stroke.down);
      ctx.beginPath(); ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    hasInk = true; drawingStale = true;
  }
  preview.addEventListener('pointermove', (e) => {
    if (!stroke) return;
    if (!stroke.started) {
      const p = pt(e);
      if (Math.hypot(p.x - stroke.start.x, p.y - stroke.start.y) * scale < TAP_SLOP) return;
      beginStroke();
    }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) addPoint(pt(ev), ev);
    stroke.shift = e.shiftKey;
    if (!['pen', 'eraser'].includes(stroke.tool)) drawPreview();
  });
  const endStroke = (e) => {
    if (!stroke) return;
    if (!stroke.started) {
      const hit = e && e.type === 'pointerup' ? hitTest(stroke.start) : null;
      if (hit) {
        stroke = null;
        editObject(hit, e.clientX, e.clientY);
        return;
      }
      if (stroke.tool === 'pen' || stroke.tool === 'eraser' || stroke.tool === 'marker') beginStroke(); // a tap = a dot
      else { stroke = null; return; }
    }
    if (!['pen', 'eraser'].includes(stroke.tool)) {
      clearPreview();
      if (stroke.tool === 'marker') {
        drawMarker(pctx);
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.38; ctx.drawImage(preview, 0, 0); ctx.restore();
        clearPreview();
      } else {
        drawShape(ctx, stroke);
      }
    }
    stroke = null;
    drawingStale = true;
    markPage();
  };
  preview.addEventListener('pointerup', endStroke);
  preview.addEventListener('pointercancel', endStroke);

  function widthFor(e) {
    const base = tool === 'eraser' ? size * 3 + 4 : size;
    if (e.pointerType === 'pen' && e.pressure > 0) return Math.max(0.8, base * (0.35 + e.pressure * 1.3));
    return base;
  }

  function addPoint(p, ev) {
    const s = stroke;
    const prev = s.pts[s.pts.length - 1];
    if (Math.hypot(p.x - prev.x, p.y - prev.y) < 0.8) return;
    s.pts.push(p);
    if (s.tool === 'pen' || s.tool === 'eraser') {
      // smooth: quadratic curve through midpoints
      const n = s.pts.length;
      const a = s.pts[n - 3] || s.pts[n - 2];
      const b = s.pts[n - 2];
      const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const m2 = { x: (b.x + p.x) / 2, y: (b.y + p.y) / 2 };
      strokeStyle(ctx, s.tool);
      ctx.lineWidth = widthFor(ev);
      ctx.beginPath(); ctx.moveTo(m1.x, m1.y); ctx.quadraticCurveTo(b.x, b.y, m2.x, m2.y); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function clearPreview() {
    pctx.save(); pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, preview.width, preview.height); pctx.restore();
  }
  function drawPreview() {
    clearPreview();
    if (stroke.tool === 'marker') { preview.style.opacity = '0.38'; drawMarker(pctx); }
    else { preview.style.opacity = '1'; drawShape(pctx, stroke); }
  }
  function drawMarker(c2) {
    const pts = stroke.pts;
    strokeStyle(c2, 'marker');
    c2.beginPath(); c2.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 1) c2.lineTo(pts[0].x + 0.1, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
      c2.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y);
    }
    if (pts.length > 1) c2.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    c2.stroke();
  }
  function drawShape(c2, s) {
    const a = s.start;
    let b = s.pts[s.pts.length - 1];
    if (s.shift) {
      if (s.tool === 'rect' || s.tool === 'ellipse') {
        const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        b = { x: a.x + Math.sign(b.x - a.x || 1) * d, y: a.y + Math.sign(b.y - a.y || 1) * d };
      } else {
        const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        b = { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
      }
    }
    strokeStyle(c2, s.tool);
    c2.beginPath();
    if (s.tool === 'line' || s.tool === 'arrow') {
      c2.moveTo(a.x, a.y); c2.lineTo(b.x, b.y); c2.stroke();
      if (s.tool === 'arrow' && Math.hypot(b.x - a.x, b.y - a.y) > 4) {
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const hl = 12 + size * 2.2;
        c2.beginPath();
        c2.moveTo(b.x - hl * Math.cos(ang - 0.45), b.y - hl * Math.sin(ang - 0.45));
        c2.lineTo(b.x, b.y);
        c2.lineTo(b.x - hl * Math.cos(ang + 0.45), b.y - hl * Math.sin(ang + 0.45));
        c2.stroke();
      }
    } else if (s.tool === 'rect') {
      c2.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      fillShapes ? c2.fill() : c2.stroke();
    } else if (s.tool === 'ellipse') {
      c2.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 0.5, Math.abs(b.y - a.y) / 2 || 0.5, 0, 0, Math.PI * 2);
      fillShapes ? c2.fill() : c2.stroke();
    }
  }

  async function clearDrawing() {
    if (!hasInk) return toast('Nothing drawn on this page yet');
    if (!(await confirmDialog('Erase all the drawing on this page? Pictures and text stay.', { okText: 'Erase drawing', danger: true }))) return;
    checkpoint();
    await setDrawing(null);
    markPage();
  }

  /* ───────────── objects (pictures + text) ───────────── */
  const findObj = (id) => {
    const p = page();
    const img = p.images.find((o) => o.id === id);
    if (img) return { kind: 'image', o: img, list: p.images };
    const t = p.texts.find((o) => o.id === id);
    if (t) return { kind: 'text', o: t, list: p.texts };
    return null;
  };
  const objNode = (id) => sheet.querySelector(`.obj[data-id="${id}"]`);
  const textBody = (id) => { const n = objNode(id); return n && n.querySelector('.text-body'); };
  const selectedText = () => { const f = selectedId && findObj(selectedId); return f && f.kind === 'text' ? f.o : null; };

  function handles(kind) {
    return h('div', { class: 'handles' },
      h('div', { class: 'h-rot', title: 'Drag to rotate' }),
      h('div', { class: 'h-size', title: kind === 'text' ? 'Drag to change width' : 'Drag to resize' }),
      kind === 'text' ? h('div', { class: 'h-move', title: 'Drag to move' }, '✥') : null,
      h('button', { class: 'h-del', title: 'Delete', 'aria-label': 'Delete' }, '×'));
  }

  function addObjEl(kind, o) {
    let el;
    if (kind === 'image') {
      el = imageEl(o);
      imagesLayer.append(el);
    } else {
      el = textEl(o);
      const body = el.querySelector('.text-body');
      body.contentEditable = 'true';
      body.spellcheck = true;
      wireText(o, body);
      textsLayer.append(el);
    }
    el.dataset.id = o.id;
    el.dataset.kind = kind;
    el.append(handles(kind));
    return el;
  }

  let preEdit = null;
  function wireText(t, body) {
    body.addEventListener('focus', () => {
      preEdit = { snap: snapshot(), id: t.id, pushed: false };
      if (selectedId !== t.id) select(t.id);
    });
    body.addEventListener('input', () => {
      if (preEdit && preEdit.id === t.id && !preEdit.pushed) { pushHistory(preEdit.snap); preEdit.pushed = true; }
      syncText(t, body);
    });
    body.addEventListener('blur', () => {
      if (!body.textContent.trim() && !body.querySelector('br + *')) {
        // empty text box → remove quietly
        setTimeout(() => {
          if (document.activeElement === body) return;
          const f = findObj(t.id);
          if (f && !textBody(t.id).textContent.trim()) {
            f.list.splice(f.list.indexOf(f.o), 1);
            objNode(t.id)?.remove();
            if (selectedId === t.id) select(null);
            markPage();
          }
        }, 120);
      }
    });
  }
  function syncText(t, body) { t.html = body.innerHTML; markPage(); }

  function select(id) {
    if (selectedId && selectedId !== id) objNode(selectedId)?.classList.remove('selected');
    selectedId = id;
    if (id) objNode(id)?.classList.add('selected');
    updateBars();
  }

  function updateBars() {
    const f = selectedId && findObj(selectedId);
    const showText = tool === 'text' || (f && f.kind === 'text');
    textBar.classList.toggle('show', !!showText);
    imageBar.classList.toggle('show', !!(f && f.kind === 'image'));
    tipBar.classList.toggle('show', !showText && !(f && f.kind === 'image'));
    tipText.textContent = TIPS[tool] || '';
    const t = f && f.kind === 'text' ? f.o : null;
    fontSel.value = t ? t.font : textFont;
    fontSizeIn.value = t ? t.size : textSize;
    bgSel.value = t ? t.bg : 'none';
    alignBtns.forEach((b) => b.classList.toggle('on', !!t && b.dataset.align === t.align));
    const activeType = t ? t.type : textType;
    typeBtns.forEach((b) => b.classList.toggle('on', b.dataset.type === activeType));
    if (f && f.kind === 'image') tapeBtn.classList.toggle('on', !!f.o.tape);
  }

  /** Look of a kind of text, sized for the current page size. */
  function presetFor(id) {
    const tt = TEXT_TYPES.find((x) => x.id === id) || TEXT_TYPES[2];
    return { type: tt.id, font: tt.font, size: Math.round(dims.text * tt.scale), align: tt.align, bg: tt.bg, w: Math.round(dims.w * tt.width), rot: tt.rot || 0, color: tt.color };
  }
  function setTextType(id) {
    textType = id;
    const pr = presetFor(id);
    textFont = pr.font; textSize = pr.size;
    const t = selectedText();
    if (t) {
      checkpoint();
      Object.assign(t, { type: pr.type, font: pr.font, size: pr.size, align: pr.align, bg: pr.bg, rot: pr.rot });
      if (pr.color) t.color = pr.color;
      t.w = Math.min(Math.max(t.w, 100), dims.w);
      styleText(objNode(t.id), t);
      markPage();
    } else if (tool !== 'text') setTool('text');
    updateBars();
    if (!t) toast(`Click on the paper to add: ${TEXT_TYPES.find((x) => x.id === id).label}`);
  }

  function setTextProp(k, v) {
    const t = selectedText();
    if (k === 'font') textFont = v;
    if (k === 'size') textSize = v;
    if (!t) return;
    checkpoint();
    t[k] = v;
    styleText(objNode(t.id), t);
    markPage();
    updateBars();
  }
  function setImageProp(k) {
    const f = selectedId && findObj(selectedId);
    if (!f || f.kind !== 'image') return;
    checkpoint();
    f.o[k] = !f.o[k];
    styleImage(objNode(f.o.id), f.o);
    markPage();
    updateBars();
  }
  function reorder(dir) {
    const f = selectedId && findObj(selectedId);
    if (!f) return;
    checkpoint();
    f.list.splice(f.list.indexOf(f.o), 1);
    dir > 0 ? f.list.push(f.o) : f.list.unshift(f.o);
    const n = objNode(f.o.id);
    dir > 0 ? n.parentNode.append(n) : n.parentNode.prepend(n);
    markPage();
  }

  // Saved selection inside a text box (so toolbar clicks / color pickers don't lose it)
  let savedRange = null;
  const onSelChange = () => {
    const s = document.getSelection();
    if (s.rangeCount && s.anchorNode && s.anchorNode.parentElement?.closest('.sheet.editing .text-body')) savedRange = s.getRangeAt(0).cloneRange();
  };
  document.addEventListener('selectionchange', onSelChange);
  function restoreSelectionIn(body) {
    if (!body || !savedRange || savedRange.collapsed || !body.contains(savedRange.commonAncestorContainer)) return false;
    body.focus({ preventScroll: true });
    const s = document.getSelection();
    s.removeAllRanges(); s.addRange(savedRange);
    return true;
  }
  function format(cmd) {
    const t = selectedText();
    if (!t) return toast('Click a text box first');
    const body = textBody(t.id);
    checkpoint();
    if (!restoreSelectionIn(body)) {
      // nothing highlighted → apply to the whole box
      body.focus({ preventScroll: true });
      const r = document.createRange(); r.selectNodeContents(body);
      const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    document.execCommand('styleWithCSS', false, false);
    document.execCommand(cmd);
    syncText(t, body);
  }

  /** Which picture / text box (topmost first) is under a point on the page? */
  function hitTest(p) {
    const pg = page();
    const cands = [
      ...pg.texts.map((o) => ['text', o]).reverse(),
      ...pg.images.map((o) => ['image', o]).reverse(),
    ];
    for (const [kind, o] of cands) {
      const el = objNode(o.id);
      if (!el) continue;
      const hh = kind === 'text' ? el.offsetHeight : o.h;
      const r = (-(o.rot || 0) * Math.PI) / 180;
      const dx = p.x - (o.x + o.w / 2), dy = p.y - (o.y + hh / 2);
      const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
      if (Math.abs(lx) <= o.w / 2 + 4 && Math.abs(ly) <= hh / 2 + 4) return { kind, o };
    }
    return null;
  }

  /** Pick something up for editing: select it, and for text put the caret where you clicked. */
  function editObject(hit, clientX, clientY) {
    const prevTool = tool;
    setTool('select');
    select(hit.o.id);
    if (hit.kind === 'text') {
      const body = textBody(hit.o.id);
      body.focus({ preventScroll: true });
      let range = null;
      if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(clientX, clientY);
      else if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(clientX, clientY);
        if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); }
      }
      if (!range || !body.contains(range.startContainer)) { range = document.createRange(); range.selectNodeContents(body); range.collapse(false); }
      const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }
    if (DRAW_TOOLS.includes(prevTool) && !localStorage.getItem('cys.tipEdit')) {
      localStorage.setItem('cys.tipEdit', '1');
      toast('Editing it now — pick the pen again to keep drawing ✏️');
    }
  }

  function createText(p, html = '') {
    checkpoint();
    const t = {
      id: rid(), html, x: clamp(p.x - 8, 0, dims.w - 80), y: clamp(p.y - textSize * 0.65, 0, dims.h - 40),
      w: 0, rot: 0, font: textFont, size: textSize, color, align: 'left', bg: 'none', type: textType,
    };
    const pr = presetFor(textType);
    Object.assign(t, { align: pr.align, bg: pr.bg, rot: pr.rot });
    if (pr.color) t.color = pr.color;
    // centred kinds (titles, bubbles) are placed centred on the click
    t.w = Math.max(100, Math.min(pr.w, dims.w - 10));
    if (pr.align === 'center') t.x = clamp(Math.round(p.x - t.w / 2), 0, Math.max(0, dims.w - t.w));
    else t.w = Math.max(100, Math.min(pr.w, dims.w - t.x - 10));
    page().texts.push(t);
    addObjEl('text', t);
    select(t.id);
    markPage();
    const body = textBody(t.id);
    body.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(body); r.collapse(false);
    const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }

  function deleteObj(id) {
    const f = id && findObj(id);
    if (!f) return;
    checkpoint();
    f.list.splice(f.list.indexOf(f.o), 1);
    objNode(id)?.remove();
    select(null);
    markPage();
  }

  // Pointer interactions for objects
  sheet.addEventListener('pointerdown', (e) => {
    if (DRAW_TOOLS.includes(tool)) return;
    leaveFields();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const node = e.target.closest('.obj');
    if (e.target.closest('.h-del')) { e.preventDefault(); deleteObj(node.dataset.id); return; }
    if (node) {
      const id = node.dataset.id;
      const kind = node.dataset.kind;
      if (selectedId !== id) select(id);
      if (e.target.closest('.h-rot')) return drag(e, 'rotate', id);
      if (e.target.closest('.h-size')) return drag(e, 'resize', id);
      if (e.target.closest('.h-move')) return drag(e, 'move', id);
      if (kind === 'image') return drag(e, 'move', id);
      return; // text body: let the caret go where they clicked
    }
    if (tool === 'text') { e.preventDefault(); createText(pt(e)); return; }
    if (document.activeElement && document.activeElement.closest?.('.text-body')) document.activeElement.blur();
    select(null);
  });

  function drag(e, mode, id) {
    e.preventDefault();
    const f = findObj(id);
    if (!f) return;
    const o = f.o;
    const el = objNode(id);
    const start = pt(e);
    const o0 = { ...o, h: f.kind === 'text' ? el.offsetHeight : o.h };
    const rad = (o0.rot * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const center = { x: o0.x + o0.w / 2, y: o0.y + o0.h / 2 };
    // top-left corner in page space (stays put while resizing)
    const tl = { x: center.x + (-o0.w / 2) * cos - (-o0.h / 2) * sin, y: center.y + (-o0.w / 2) * sin + (-o0.h / 2) * cos };
    let moved = false;
    el.classList.add('dragging');

    const move = (ev) => {
      const p = pt(ev);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved) { if (Math.hypot(dx, dy) < 2) return; moved = true; checkpoint(); }
      if (mode === 'move') {
        o.x = Math.round(o0.x + dx); o.y = Math.round(o0.y + dy);
      } else if (mode === 'resize') {
        const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos; // pointer delta in the object's own axes
        let w = Math.max(f.kind === 'text' ? 60 : 24, o0.w + lx);
        let hh = o0.h;
        if (f.kind === 'image') {
          if (ev.shiftKey) hh = Math.max(24, o0.h + ly);
          else hh = (w * o0.h) / o0.w;
        }
        const c = { x: tl.x + (w / 2) * cos - (hh / 2) * sin, y: tl.y + (w / 2) * sin + (hh / 2) * cos };
        o.w = Math.round(w);
        if (f.kind === 'image') o.h = Math.round(hh);
        o.x = Math.round(c.x - w / 2); o.y = Math.round(c.y - hh / 2);
      } else if (mode === 'rotate') {
        let deg = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI + 90;
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
        else for (const snap of [-360, -270, -180, -90, 0, 90, 180, 270, 360]) if (Math.abs(deg - snap) < 4) deg = snap;
        deg = ((deg + 540) % 360) - 180;
        o.rot = Math.round(deg * 10) / 10;
      }
      f.kind === 'image' ? styleImage(el, o) : styleText(el, o);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (moved) markPage();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /* ───────────── pictures ───────────── */
  async function compressImage(file, maxSide = 1200) {
    let src;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * k));
      const hh = Math.max(1, Math.round(img.naturalHeight * k));
      const c = h('canvas', { width: w, height: hh });
      c.getContext('2d').drawImage(img, 0, 0, w, hh);
      src = encodeCanvas(c, { alpha: /png|gif|webp|svg/.test(file.type), quality: 0.85 });
      return { src, w, h: hh };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function addImageFile(file, at) {
    if (!file || !/^image\//.test(file.type)) return;
    if (file.size > 30e6) return toast('That picture is too big (max 30 MB).', 'error');
    try {
      const { src, w, h: ih } = await compressImage(file);
      checkpoint();
      const k = Math.min(1, Math.min(420, Math.min(dims.w, dims.h) * 0.7) / Math.max(w, ih));
      const dw = Math.round(w * k), dh = Math.round(ih * k);
      const c = at || { x: dims.w / 2 + (Math.random() - 0.5) * 40, y: dims.h / 2 + (Math.random() - 0.5) * 40 };
      const o = { id: rid(), src, x: Math.round(c.x - dw / 2), y: Math.round(c.y - dh / 2), w: dw, h: dh, rot: 0, tape: false };
      page().images.push(o);
      addObjEl('image', o);
      setTool('select');
      select(o.id);
      markPage();
    } catch (err) {
      console.error(err);
      toast("Couldn't open that picture. Try a JPG or PNG.", 'error');
    }
  }

  fileInput.addEventListener('change', async () => {
    for (const f of fileInput.files) await addImageFile(f);
    fileInput.value = '';
  });

  async function pasteFromClipboard() {
    if (!navigator.clipboard || !navigator.clipboard.read) return toast('Press Ctrl+V (⌘V on Mac) to paste a picture');
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) { const blob = await it.getType(type); await addImageFile(new File([blob], 'pasted', { type })); return; }
      }
      toast('No picture on the clipboard — copy one first');
    } catch {
      toast('Press Ctrl+V (⌘V on Mac) to paste a picture');
    }
  }

  const onPaste = (e) => {
    if (!view.isConnected || document.querySelector('dialog[open]') || previewCleanup) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [...cd.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile());
    if (files.length) { e.preventDefault(); files.forEach((f) => addImageFile(f)); return; }
    const inText = document.activeElement && document.activeElement.closest && document.activeElement.closest('.text-body');
    const txt = cd.getData('text/plain');
    if (inText) { e.preventDefault(); document.execCommand('insertText', false, txt); return; }
    if (isField(document.activeElement)) return;
    if (txt.trim()) {
      e.preventDefault();
      createText({ x: dims.w * 0.1, y: dims.h * 0.12 }, escapeHTML(txt.slice(0, 5000)).replace(/\n/g, '<br>'));
    }
  };
  document.addEventListener('paste', onPaste);

  // Clicking the grey area around the paper lets go of whatever is selected.
  sheetArea.addEventListener('pointerdown', (e) => {
    if (e.target !== sheetArea && e.target !== scaleBox) return;
    const a = document.activeElement;
    if (a && a.closest && a.closest('.text-body')) a.blur();
    select(null);
  });

  sheetArea.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); sheetArea.classList.add('drop'); } });
  sheetArea.addEventListener('dragleave', () => sheetArea.classList.remove('drop'));
  sheetArea.addEventListener('drop', async (e) => {
    sheetArea.classList.remove('drop');
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    const at = pt(e);
    for (const f of e.dataTransfer.files) await addImageFile(f, at);
  });

  /* ───────────── undo / redo (per page) ───────────── */
  let past = [], future = [];
  function snapshot() {
    const p = page();
    return { images: structuredClone(p.images), texts: structuredClone(p.texts), paper: p.paper, drawing: getDrawingURL() };
  }
  function pushHistory(s) {
    past.push(s);
    if (past.length > 60) past.shift();
    future = [];
    updateUndo();
  }
  function checkpoint() { pushHistory(snapshot()); }
  async function restore(s) {
    const p = page();
    p.images = s.images; p.texts = s.texts; p.paper = s.paper;
    renderObjects();
    applyPaper();
    if (s.drawing !== getDrawingURL()) await setDrawing(s.drawing);
    markPage();
    updateUndo();
  }
  function undo() { if (!past.length) return; future.push(snapshot()); restore(past.pop()); }
  function redo() { if (!future.length) return; past.push(snapshot()); restore(future.pop()); }
  function updateUndo() { undoBtn.disabled = !past.length; redoBtn.disabled = !future.length; }

  /* ───────────── pages ───────────── */
  let canvasPage = null; // which page the drawing canvas currently holds
  function commitPage() {
    if (!page() || canvasPage !== cur) return;
    const url = getDrawingURL();
    if (page().drawing !== url) { page().drawing = url; dirtyPages.add(cur); }
  }

  function renderObjects() {
    imagesLayer.replaceChildren();
    textsLayer.replaceChildren();
    selectedId = null;
    page().images.forEach((o) => addObjEl('image', o));
    page().texts.forEach((t) => addObjEl('text', t));
    updateBars();
  }
  function applyPaper() {
    sheet.className = sheet.className.replace(/\bpaper-\w+/g, '').trim();
    sheet.classList.add(paperClass(page().paper));
    paperSel.value = page().paper;
  }

  function openPage(id) {
    if (!pages[id]) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    commitPage();
    cur = id;
    past = []; future = []; updateUndo();
    renderObjects();
    applyPaper();
    setDrawing(page().drawing);
    canvasPage = id;
    pageTitleIn.value = page().title;
    renderPageHead();
    renderPageList();
    renderChoices();
  }

  function renderPageHead() {
    const isCover = cur === COVER_ID;
    pageHead.classList.toggle('is-cover', isCover);
    pageTitleIn.disabled = isCover;
    if (isCover) pageTitleIn.value = 'Cover';
    startBtn.hidden = isCover;
    delPageBtn.textContent = isCover ? 'Remove cover' : 'Delete page';
    delPageBtn.disabled = !isCover && meta.pageOrder.length < 2;
    if (isCover) return;
    const isStart = meta.startPageId === cur;
    startBtn.replaceChildren(isStart ? '★ Start page' : '☆ Make this the start page');
    startBtn.disabled = isStart;
    startBtn.onclick = () => { meta.startPageId = cur; markMeta(); renderPageHead(); renderPageList(); };
    delPageBtn.disabled = meta.pageOrder.length < 2;
  }

  function reachable() {
    const seen = new Set([meta.startPageId]);
    const q = [meta.startPageId];
    while (q.length) {
      const p = pages[q.shift()];
      if (!p) continue;
      for (const c of p.choices) if (pages[c.target] && !seen.has(c.target)) { seen.add(c.target); q.push(c.target); }
    }
    return seen;
  }

  function renderPageList() {
    coverSlot.replaceChildren(meta.hasCover
      ? h('button', { class: `page-item cover-item${cur === COVER_ID ? ' on' : ''}`, onclick: () => openPage(COVER_ID) },
          h('span', { class: 'page-num' }, '★'),
          h('span', { class: 'page-name' }, 'Cover'),
          h('span', { class: 'tags' }, h('span', { class: 'tag cover' }, 'shown first')))
      : h('button', { class: 'btn ghost small wide add-cover', onclick: addCover }, '+ Add a cover page'));
    const seen = reachable();
    pageList.replaceChildren(...meta.pageOrder.map((id, i) => {
      const p = pages[id];
      const n = p.choices.length;
      const tags = [];
      if (id === meta.startPageId) tags.push(h('span', { class: 'tag start' }, 'start'));
      if (!n) {
        const e = ENDINGS.find((x) => x.id === p.ending) || ENDINGS[2];
        tags.push(h('span', { class: `tag end end-${e.id}` }, `${e.icon} ${e.id === 'end' ? 'ending' : e.id}`));
      }
      else tags.push(h('span', { class: 'tag' }, `${n} choice${n > 1 ? 's' : ''}`));
      if (!seen.has(id)) tags.push(h('span', { class: 'tag warn', title: 'No choice leads to this page yet' }, 'unlinked'));
      if (p.choices.some((c) => !pages[c.target])) tags.push(h('span', { class: 'tag warn', title: 'A choice on this page has no page picked' }, 'loose end'));
      return h('li', {},
        h('button', { class: `page-item${id === cur ? ' on' : ''}`, onclick: () => openPage(id) },
          h('span', { class: 'page-num' }, String(i + 1)),
          h('span', { class: 'page-name' }, p.title || 'Untitled page'),
          h('span', { class: 'tags' }, tags)));
    }));
  }

  function addPage(title = 'New page', open = true) {
    const p = blankPage(title.slice(0, 80));
    pages[p.id] = p;
    meta.pageOrder.push(p.id);
    markPage(p.id);
    markMeta();
    if (open) openPage(p.id);
    else renderPageList();
    return p.id;
  }

  function addCover() {
    const t = dims.text;
    const title = meta.title.trim() || 'My story';
    pages[COVER_ID] = {
      id: COVER_ID, title: 'Cover', paper: 'plain', drawing: null, images: [], choices: [],
      texts: [
        { id: rid(), html: `<b>${escapeHTML(title)}</b>`, x: Math.round(dims.w * 0.08), y: Math.round(dims.h * 0.3), w: Math.round(dims.w * 0.84), rot: 0, font: 'caveat', size: Math.round(t * 2), color: '#1f2430', align: 'center', bg: 'none' },
        ...(meta.authorName.trim() ? [{ id: rid(), html: `by ${escapeHTML(meta.authorName.trim())}`, x: Math.round(dims.w * 0.08), y: Math.round(dims.h * 0.3 + t * 5.2), w: Math.round(dims.w * 0.84), rot: 0, font: 'patrick', size: t, color: '#6b6b6b', align: 'center', bg: 'none' }] : []),
      ],
    };
    meta.hasCover = true;
    markPage(COVER_ID);
    markMeta();
    openPage(COVER_ID);
    toast('Decorate your cover! Readers see it first.');
  }

  async function removeCover() {
    if (!(await confirmDialog('Remove the cover page?', { okText: 'Remove cover', danger: true }))) return;
    delete pages[COVER_ID];
    dirtyPages.delete(COVER_ID);
    meta.hasCover = false;
    meta.coverThumb = null;
    markMeta();
    cur = null;
    openPage(meta.startPageId);
  }

  async function deletePage(id) {
    if (id === COVER_ID) return removeCover();
    if (meta.pageOrder.length < 2) return;
    const p = pages[id];
    if (!(await confirmDialog(`Delete the page "${p.title}"? Choices that point to it will be disconnected.`, { okText: 'Delete page', danger: true }))) return;
    const idx = meta.pageOrder.indexOf(id);
    meta.pageOrder.splice(idx, 1);
    delete pages[id];
    dirtyPages.delete(id);
    for (const [pid, other] of Object.entries(pages)) {
      for (const c of other.choices) if (c.target === id) { c.target = ''; dirtyPages.add(pid); }
    }
    if (meta.startPageId === id) meta.startPageId = meta.pageOrder[0];
    markMeta();
    cur = null;
    openPage(meta.pageOrder[Math.max(0, idx - 1)]);
  }

  /* ───────────── page size ───────────── */
  function applySize() {
    dims = pageSize(meta.pageSize);
    for (const c of [canvas, preview]) {
      c.width = dims.w * DS; c.height = dims.h * DS; // also resets the context
      c.getContext('2d').setTransform(DS, 0, 0, DS, 0, 0);
    }
    sizeSheet(sheet, meta.pageSize);
    fit();
  }

  async function changePageSize(id) {
    const from = dims, to = pageSize(id);
    if (to.id === from.id) return;
    commitPage();
    const hasStuff = Object.values(pages).some((p) => p.drawing || p.images.length || p.texts.length);
    if (hasStuff && !(await confirmDialog(`Change every page to “${to.label}”? Everything already on your pages will be resized to fit.`, { title: 'Change page size?', okText: 'Change size' }))) {
      sizeSel.value = meta.pageSize;
      return;
    }
    // scale everything so each page keeps its look, centred on the new paper
    const k = Math.min(to.w / from.w, to.h / from.h);
    const ox = (to.w - from.w * k) / 2, oy = (to.h - from.h * k) / 2;
    for (const p of Object.values(pages)) {
      for (const o of p.images) { o.x = Math.round(ox + o.x * k); o.y = Math.round(oy + o.y * k); o.w = Math.round(o.w * k); o.h = Math.round(o.h * k); }
      for (const t of p.texts) { t.x = Math.round(ox + t.x * k); t.y = Math.round(oy + t.y * k); t.w = Math.round(t.w * k); t.size = Math.max(8, Math.round(t.size * k)); }
      if (p.drawing) {
        try {
          const img = await loadImage(p.drawing);
          const c = h('canvas', { width: to.w * DS, height: to.h * DS });
          c.getContext('2d').drawImage(img, ox * DS, oy * DS, from.w * k * DS, from.h * k * DS);
          p.drawing = c.toDataURL('image/png');
        } catch { p.drawing = null; }
      }
      dirtyPages.add(p.id);
    }
    meta.pageSize = to.id;
    meta.coverThumb = null;
    textSize = to.text;
    markMeta();
    applySize();
    const keep = cur;
    cur = null; canvasPage = null;
    openPage(keep);
    toast(`Pages are now: ${to.label}`);
  }

  /* ───────────── choices ───────────── */
  function renderChoices(keepFocus = false) {
    if (keepFocus && choiceList.contains(document.activeElement)) {
      // just refresh the page names in the dropdowns
      $$('select', choiceList).forEach((s) => fillTargets(s, s.value));
      return;
    }
    const p = page();
    choiceList.replaceChildren();
    const isCover = cur === COVER_ID;
    choicesTitle.textContent = isCover ? 'The cover' : 'Choices at the bottom of this page';
    choicesHint.textContent = isCover
      ? 'Readers see the cover first, with an “Open the story” button underneath. It also becomes the picture on your story’s card.'
      : 'What can the reader do next? Each choice opens another page. No choices = this page is an ending.';
    addChoiceBtn.hidden = isCover;
    if (isCover) return;
    if (!p.choices.length) choiceList.append(endingPicker(p));
    p.choices.forEach((c, i) => {
      const label = h('input', { class: 'input', placeholder: `Choice ${i + 1}, e.g. "Open the creaky door"`, maxlength: 140, value: c.label });
      label.addEventListener('input', () => { c.label = label.value; markPage(); });
      const target = h('select', { class: 'input' });
      fillTargets(target, c.target);
      target.addEventListener('change', () => {
        if (target.value === '__new') {
          c.target = addPage(c.label.trim() || 'New page', false);
          fillTargets(target, c.target);
        } else c.target = target.value;
        markPage();
        renderPageList();
        jump.disabled = !pages[c.target];
      });
      const jump = h('button', { class: 'btn ghost small', title: 'Go to that page', disabled: !pages[c.target], onclick: () => openPage(c.target) }, 'Edit page →');
      const del = h('button', { class: 'tbtn', title: 'Remove choice', html: icon('trash'), onclick: () => { p.choices.splice(p.choices.indexOf(c), 1); markPage(); renderChoices(); renderPageList(); } });
      choiceList.append(h('div', { class: 'choice-row' }, h('span', { class: 'choice-num' }, String(i + 1)), label, h('span', { class: 'arrow' }, '→'), target, jump, del));
    });
  }
  function endingPicker(p) {
    const msg = h('input', { class: 'input', maxlength: 80, value: p.endingText, placeholder: `Ending message (optional) — e.g. "${p.ending === 'lose' ? 'The dragon ate you!' : p.ending === 'win' ? 'You found the treasure!' : 'And they lived happily ever after.'}"` });
    msg.addEventListener('input', () => { p.endingText = msg.value; markPage(); });
    return h('div', { class: 'ending-picker' },
      h('p', { class: 'ending-note' }, '✦ This page is an ending. What kind?'),
      h('div', { class: 'ending-opts', role: 'radiogroup', 'aria-label': 'Kind of ending' }, ENDINGS.map((e) =>
        h('button', {
          class: `ending-opt end-${e.id}${p.ending === e.id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(p.ending === e.id),
          onclick: () => { p.ending = e.id; markPage(); renderChoices(); renderPageList(); },
        }, h('span', { class: 'ending-icon' }, e.icon), h('strong', {}, e.label), h('small', {}, e.desc)))),
      h('label', { class: 'field ending-msg' }, h('span', {}, 'What readers see at the end'), msg),
    );
  }

  function fillTargets(sel, value) {
    sel.replaceChildren(
      h('option', { value: '' }, '— pick a page —'),
      ...meta.pageOrder.map((id, i) => h('option', { value: id }, `${i + 1}. ${pages[id].title || 'Untitled page'}${id === cur ? ' (this page)' : ''}`)),
      h('option', { value: '__new' }, '➕ Make a new page'),
    );
    sel.value = pages[value] ? value : '';
  }
  function addChoice() {
    const p = page();
    if (p.choices.length >= 8) return toast('Max 8 choices per page');
    p.choices.push({ id: rid(), label: '', target: '' });
    markPage();
    renderChoices();
    renderPageList();
    const inputs = $$('.choice-row input', choiceList);
    inputs[inputs.length - 1]?.focus();
  }

  /* ───────────── save / publish ───────────── */
  async function recompress(src, k, alpha) {
    const img = await loadImage(src);
    const c = h('canvas', { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const webp = c.toDataURL('image/webp', 0.72);
    if (webp.startsWith('data:image/webp')) return webp;
    return alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.72);
  }
  async function fitSize(p) {
    let tries = 0;
    while (JSON.stringify(p).length > MAX_DOC && tries++ < 8) {
      const cands = [
        ...p.images.map((o) => ({ o, key: 'src', alpha: !/jpeg/.test(o.src.slice(0, 30)) })),
        ...(p.drawing ? [{ o: p, key: 'drawing', alpha: true }] : []),
      ].sort((a, b) => b.o[b.key].length - a.o[a.key].length);
      if (!cands.length) break;
      const c = cands[0];
      c.o[c.key] = await recompress(c.o[c.key], c.key === 'drawing' ? 0.85 : 0.75, c.alpha);
    }
    if (JSON.stringify(p).length > MAX_DOC) throw new Error(`The page "${p.title}" has too much on it. Try removing a picture.`);
    return p;
  }

  function problems() {
    const errors = [], warnings = [];
    if (!meta.title.trim()) errors.push('Give your story a title.');
    meta.pageOrder.forEach((id, i) => {
      const p = pages[id];
      p.choices.forEach((c, j) => {
        if (!c.label.trim()) errors.push(`Page ${i + 1} "${p.title}": choice ${j + 1} has no words.`);
        if (!pages[c.target]) errors.push(`Page ${i + 1} "${p.title}": choice ${j + 1} doesn't lead to a page.`);
      });
      if (!p.images.length && !p.texts.some((t) => t.html.replace(/<[^>]*>/g, '').trim()) && !p.drawing) warnings.push(`Page ${i + 1} "${p.title}" is blank.`);
    });
    const seen = reachable();
    meta.pageOrder.forEach((id, i) => { if (!seen.has(id)) warnings.push(`Page ${i + 1} "${pages[id].title}" can't be reached from the start page.`); });
    if (!meta.pageOrder.some((id) => !pages[id].choices.length)) warnings.push('There is no ending page (a page with no choices).');
    if (meta.bet && !meta.pageOrder.some((id) => !pages[id].choices.length && pages[id].ending === 'win' && seen.has(id)))
      errors.push('Your story has a bet 🎲 but no reachable 🏆 winning ending, so nobody could ever win. Mark an ending as "Winning ending", or turn the bet off.');
    return { errors, warnings };
  }

  async function save({ publish } = {}) {
    if (saving) return false;
    if (document.activeElement && document.activeElement.closest?.('.text-body')) document.activeElement.blur();
    commitPage();
    meta.title = meta.title.trim();
    if (!meta.title) {
      toast('Give your story a title first ✏️', 'error');
      aside.querySelector('details').open = true;
      titleIn.focus();
      return false;
    }
    if (publish) {
      const { errors, warnings } = problems();
      if (errors.length) { await alertDialog('Fix these before publishing:', { title: 'Almost there!', list: errors }); return false; }
      if (warnings.length && !(await confirmDialog('You can still publish, but you might want to check:', { title: 'Before you publish…', list: warnings, okText: 'Publish anyway' }))) return false;
    }
    saving = true;
    updateStatus();
    try {
      const out = {};
      for (const id of dirtyPages) if (pages[id]) out[id] = await fitSize(normalizePage(pages[id], id));
      if (pages[COVER_ID] && (out[COVER_ID] || !meta.coverThumb)) {
        // small picture of the cover for the story cards
        try {
          const cov = normalizePage(pages[COVER_ID], COVER_ID);
          let thumb = await renderThumb(cov, meta.pageSize, 320);
          if (thumb.length > 150000) thumb = await renderThumb(cov, meta.pageSize, 200);
          meta.coverThumb = thumb.length < 190000 ? thumb : null;
        } catch (err) { console.warn('Could not draw the cover thumbnail', err); }
      }
      const now = Date.now();
      const m = {
        id: meta.id,
        title: meta.title.slice(0, 120),
        description: meta.description.trim().slice(0, 600),
        authorName: meta.authorName.trim().slice(0, 60),
        ownerUid: store.uid,
        startPageId: meta.startPageId,
        pageOrder: meta.pageOrder,
        published: publish === undefined ? meta.published : !!publish,
        createdAt: meta.createdAt || now,
        updatedAt: now,
        pageSize: meta.pageSize,
        hasCover: !!pages[COVER_ID],
        coverThumb: meta.coverThumb || null,
        pageCount: meta.pageOrder.length,
        endingCount: meta.pageOrder.filter((id) => !pages[id].choices.length).length,
        winCount: meta.pageOrder.filter((id) => !pages[id].choices.length && pages[id].ending === 'win').length,
        loseCount: meta.pageOrder.filter((id) => !pages[id].choices.length && pages[id].ending === 'lose').length,
        bet: meta.bet || null,
        franchiseId: meta.franchiseId || null,
        franchiseName: meta.franchiseId ? (meta.franchiseName || '').slice(0, 80) : '',
      };
      if (m.authorName) localStorage.setItem('cys.author', m.authorName);
      if (m.bet) {
        // the author needs a coin wallet for readers to bet against
        const me = await store.ensureMe(m.authorName || undefined);
        myCoins = me.coins;
        if (m.authorName && /^Player [A-Z0-9]{4}$/.test(me.name)) await store.setMyName(m.authorName).catch(() => {});
      }
      const removed = [...savedPageIds].filter((id) => !pages[id]);
      await store.saveStory(m, out, removed);
      Object.assign(meta, m);
      savedPageIds = new Set(Object.keys(pages));
      dirtyPages.clear();
      dirty = false;
      if (m.authorName) localStorage.setItem('cys.author', m.authorName);
      if (location.hash !== `#/edit/${meta.id}`) history.replaceState(null, '', `#/edit/${meta.id}`);
      toast(publish === true ? 'Published! Everyone can read it now 🎉' : publish === false ? 'Unpublished — only you can see it' : 'Saved ✓', 'ok');
      if (publish === true && m.bet && myCoins != null && myCoins < m.bet.coins)
        toast(`Heads up: your bet is ${coins(m.bet.coins)} but you only have ${myCoins}, so readers can't take it yet.`, 'error', 7000);
      renderBetHint();
      return true;
    } catch (err) {
      console.error(err);
      toast(`Couldn't save: ${explainError(err)}`, 'error', 7000);
      return false;
    } finally {
      saving = false;
      updateStatus();
    }
  }

  async function deleteStory() {
    if (!(await confirmDialog(`Delete "${meta.title || 'this story'}" forever? This can't be undone.`, { okText: 'Delete forever', danger: true }))) return;
    try {
      await store.deleteStory(meta.id);
      dirty = false;
      toast('Story deleted');
      location.hash = '#/';
    } catch (err) {
      toast(`Couldn't delete: ${explainError(err)}`, 'error', 7000);
    }
  }

  /* ───────────── preview ───────────── */
  let previewCleanup = null;
  function openPreview() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    commitPage();
    const overlay = h('div', { class: 'preview-overlay' });
    document.body.append(overlay);
    document.body.classList.add('no-scroll');
    const close = () => {
      previewCleanup && previewCleanup();
      previewCleanup = null;
      overlay.remove();
      document.body.classList.remove('no-scroll');
    };
    const data = { meta: { ...meta, title: meta.title || 'Untitled story' }, pages: structuredClone(pages) };
    const stop = mountReader(overlay, data, { startAt: cur, preview: true, onClose: close });
    previewCleanup = stop;
  }

  /* ───────────── keyboard ───────────── */
  const KEYS = { v: 'select', p: 'pen', m: 'marker', e: 'eraser', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text' };
  const onKey = (e) => {
    if (previewCleanup || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (isField(e.target)) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod || e.altKey) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) { e.preventDefault(); deleteObj(selectedId); return; }
    if (e.key === 'Escape') { select(null); return; }
    const t = KEYS[e.key.toLowerCase()];
    if (t) setTool(t);
  };
  document.addEventListener('keydown', onKey);
  const onBeforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);

  /* ───────────── go ───────────── */
  setColor(color);
  setTool('pen');
  sizeDot();
  updateStatus();
  applySize();
  openPage(cur);
  if (!storyId && matchMedia('(min-width: 981px)').matches) setTimeout(() => titleIn.focus(), 50);

  return {
    async canLeave() {
      if (!dirty) return true;
      return confirmDialog('You have unsaved changes. Leave without saving?', { okText: 'Leave', cancelText: 'Stay', danger: true });
    },
    cleanup() {
      previewCleanup && previewCleanup();
      ro.disconnect();
      document.removeEventListener('selectionchange', onSelChange);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onBeforeUnload);
    },
  };
}

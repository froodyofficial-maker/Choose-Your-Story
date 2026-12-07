// The reading experience: one sheet at a time, choices underneath,
// and every choice folds the paper up and unfolds the next one.
import { h, PAGE_W, toast, pageSize, COVER_ID, ENDINGS } from './util.js';
import { normalizePage, normalizeMeta } from './sanitize.js';
import { renderSheet, unfoldIn, foldAway } from './paper.js';

export function mountReader(root, data, { startAt, preview = false, onClose } = {}) {
  const meta = normalizeMeta(data.meta, data.meta && data.meta.id);
  const pages = {};
  for (const [id, p] of Object.entries(data.pages || {})) pages[id] = normalizePage(p, id);
  const { w: W, h: H } = pageSize(meta.pageSize);
  const startId = meta.startPageId && pages[meta.startPageId] ? meta.startPageId : meta.pageOrder.find((id) => pages[id]) || Object.keys(pages).find((id) => id !== COVER_ID);
  const cover = meta.hasCover && pages[COVER_ID] ? pages[COVER_ID] : null;
  if (cover) cover.choices = [{ id: 'open', label: 'Open the story', target: startId }];
  else delete pages[COVER_ID];

  const trail = [];
  let current = null; // { id, sheet }
  let busy = false;

  const holder = h('div', { class: 'holder', style: { width: `${W}px`, height: `${H}px` } });
  const scaleBox = h('div', { class: 'scale-box' }, holder);
  const stage = h('div', { class: 'stage' }, scaleBox);
  const choicesEl = h('div', { class: 'choices hidden' });
  const stepEl = h('span', { class: 'step' });
  const backBtn = h('button', { class: 'btn ghost small', onclick: back, disabled: true, title: 'Go back one choice' }, '↶ Back');

  const top = h('div', { class: 'reader-top' },
    preview
      ? h('button', { class: 'btn ghost small', onclick: () => onClose && onClose() }, '✕ Close preview')
      : h('a', { class: 'btn ghost small', href: '#/' }, '← All stories'),
    h('div', { class: 'reader-title' },
      h('h1', {}, meta.title),
      meta.authorName ? h('span', { class: 'by' }, `by ${meta.authorName}`) : null),
    h('div', { class: 'reader-actions' },
      stepEl,
      backBtn,
      h('button', { class: 'btn ghost small', onclick: restart, title: 'Start over' }, '⟲ Restart')),
  );

  const view = h('div', { class: `reader${preview ? ' preview' : ''}` }, top, stage, choicesEl);
  root.append(view);

  function fit() {
    const availW = Math.max(200, stage.clientWidth - 8);
    const availH = Math.max(window.innerHeight - 190, 380);
    // small pages are shown bigger, but never wider than a full sheet
    const finalS = Math.min(PAGE_W / W, availW / W, Math.max(availH / H, 0.62));
    scaleBox.style.width = `${W * finalS}px`;
    scaleBox.style.height = `${H * finalS}px`;
    holder.style.transform = `scale(${finalS})`;
  }
  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  window.addEventListener('resize', fit);
  fit();

  async function go(id, label, { push = true } = {}) {
    if (busy) return;
    const page = pages[id];
    if (!page) { toast('That path leads nowhere yet!', 'error'); return; }
    busy = true;
    choicesEl.classList.add('hidden');
    try {
      if (current) await foldAway(holder, current.sheet, label);
      if (push) trail.push(id);
      const sheet = renderSheet(page, meta.pageSize);
      current = { id, sheet };
      if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      await unfoldIn(holder, sheet, label);
      renderChoices(page);
    } finally {
      busy = false;
      backBtn.disabled = trail.length < 2;
      const n = trail.filter((id) => id !== COVER_ID).length;
      stepEl.textContent = n ? `Page ${n}` : 'Cover';
    }
  }

  function renderChoices(page) {
    choicesEl.replaceChildren();
    const valid = page.choices.filter((c) => c.label.trim() || pages[c.target]);
    if (page === cover) {
      if (meta.description) choicesEl.append(h('p', { class: 'cover-desc' }, meta.description));
      choicesEl.append(
        h('button', { class: 'btn primary big open-story', onclick: () => go(startId, meta.title) }, 'Open the story →'));
    } else if (!valid.length) {
      const kind = ENDINGS.find((e) => e.id === page.ending) || ENDINGS[2];
      const found = rememberEnding(current.id);
      const allEnds = meta.pageOrder.filter((id) => pages[id] && !pages[id].choices.some((c) => c.label.trim() || pages[c.target]));
      const wins = allEnds.filter((id) => pages[id].ending === 'win');
      const foundWins = wins.filter((id) => found.includes(id)).length;
      choicesEl.append(h('div', { class: `the-end end-${kind.id}` },
        h('div', { class: 'end-badge' }, kind.icon),
        h('div', { class: 'end-title' }, kind.id === 'end' ? '✦ The End ✦' : kind.title),
        page.endingText ? h('p', { class: 'end-text' }, page.endingText) : null,
        allEnds.length > 1 ? h('p', { class: 'end-progress' },
          `You've found ${allEnds.filter((id) => found.includes(id)).length} of ${allEnds.length} endings`,
          wins.length ? ` · 🏆 ${foundWins} of ${wins.length} winning` : '') : null,
        h('div', { class: 'end-actions' },
          h('button', { class: 'btn primary', onclick: restart }, kind.id === 'lose' ? '⟲ Try again' : '⟲ Read again'),
          trail.length > 1 ? h('button', { class: 'btn ghost', onclick: back }, '↶ Go back one choice') : null,
          preview
            ? h('button', { class: 'btn ghost', onclick: () => onClose && onClose() }, 'Back to editing')
            : h('a', { class: 'btn ghost', href: '#/' }, 'More stories'),
        )));
    } else {
      choicesEl.append(h('p', { class: 'choices-prompt' }, 'What do you do?'));
      valid.forEach((c, i) => {
        const ok = !!pages[c.target];
        choicesEl.append(h('button', {
          class: 'choice',
          style: { '--tilt': `${(i % 2 ? 1 : -1) * (0.4 + (i % 3) * 0.3)}deg` },
          disabled: !ok,
          title: ok ? '' : 'This choice is not connected to a page yet',
          onclick: () => go(c.target, c.label || 'Next'),
        }, h('span', { class: 'choice-num' }, String(i + 1)), h('span', { class: 'choice-label' }, c.label || 'Continue…')));
      });
    }
    choicesEl.classList.remove('hidden');
    if (!valid.length && page !== cover) {
      if (page.ending === 'win') confetti();
      if (page.ending === 'lose') holder.animate([{ transform: holder.style.transform }, { transform: `${holder.style.transform} translateX(-10px)` }, { transform: `${holder.style.transform} translateX(10px)` }, { transform: holder.style.transform }], { duration: 360, iterations: 2 });
    }
  }

  // Which endings this reader has reached (kept in this browser).
  function rememberEnding(id) {
    const key = `cys.found.${meta.id}`;
    let list = [];
    try { list = JSON.parse(localStorage.getItem(key) || '[]'); } catch { /* ignore */ }
    if (!Array.isArray(list)) list = [];
    if (!preview && !list.includes(id)) { list.push(id); localStorage.setItem(key, JSON.stringify(list.slice(-300))); }
    return preview ? [...list, id] : list;
  }

  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = h('div', { class: 'confetti' });
    document.body.append(layer);
    const colors = ['#d9563f', '#f5c518', '#3c9d5d', '#3a6ea5', '#e46aa6', '#f08a24'];
    for (let i = 0; i < 70; i++) {
      const bit = h('i', { style: { left: `${Math.random() * 100}vw`, background: colors[i % colors.length], width: `${6 + Math.random() * 8}px`, height: `${8 + Math.random() * 10}px` } });
      layer.append(bit);
      bit.animate([
        { transform: `translateY(-5vh) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${(Math.random() - 0.5) * 30}vw, 105vh) rotate(${720 * (Math.random() - 0.5)}deg)`, opacity: 0.9 },
      ], { duration: 1800 + Math.random() * 1600, delay: Math.random() * 500, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' });
    }
    setTimeout(() => layer.remove(), 4200);
  }

  function back() {
    if (trail.length < 2 || busy) return;
    trail.pop();
    go(trail[trail.length - 1], '↶ back', { push: false });
  }

  function restart() {
    if (busy) return;
    trail.length = 0;
    go(cover ? COVER_ID : startId, meta.title);
  }

  function onKey(e) {
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable="true"]')) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 9) {
      const btns = choicesEl.querySelectorAll('.choice:not([disabled]), .open-story');
      if (btns[n - 1]) btns[n - 1].click();
    } else if (e.key === 'Backspace') back();
    else if (e.key === 'Escape' && preview && onClose) onClose();
  }
  document.addEventListener('keydown', onKey);

  const first = startAt && pages[startAt] ? startAt : cover ? COVER_ID : startId;
  if (first) go(first, meta.title + (meta.authorName ? `\nby ${meta.authorName}` : ''));
  else choicesEl.replaceChildren(h('p', {}, 'This story has no pages yet.'));

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', onKey);
    view.remove();
  };
}

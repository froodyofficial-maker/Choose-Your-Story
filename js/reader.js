// The reading experience: one sheet at a time, choices underneath,
// and every choice folds the paper up and unfolds the next one.
import { h, PAGE_W as W, PAGE_H as H, toast } from './util.js';
import { normalizePage, normalizeMeta } from './sanitize.js';
import { renderSheet, unfoldIn, foldAway } from './paper.js';

export function mountReader(root, data, { startAt, preview = false, onClose } = {}) {
  const meta = normalizeMeta(data.meta, data.meta && data.meta.id);
  const pages = {};
  for (const [id, p] of Object.entries(data.pages || {})) pages[id] = normalizePage(p, id);

  const trail = [];
  let current = null; // { id, sheet }
  let busy = false;

  const holder = h('div', { class: 'holder' });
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
    const s = Math.min(1, availW / W, Math.max(availH / H, 0.62));
    const finalS = Math.min(s, availW / W);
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
      const sheet = renderSheet(page);
      current = { id, sheet };
      if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      await unfoldIn(holder, sheet, label);
      renderChoices(page);
    } finally {
      busy = false;
      backBtn.disabled = trail.length < 2;
      stepEl.textContent = `Page ${trail.length}`;
    }
  }

  function renderChoices(page) {
    choicesEl.replaceChildren();
    const valid = page.choices.filter((c) => c.label.trim() || pages[c.target]);
    if (!valid.length) {
      choicesEl.append(h('div', { class: 'the-end' },
        h('div', { class: 'end-title' }, '✦ The End ✦'),
        h('div', { class: 'end-actions' },
          h('button', { class: 'btn primary', onclick: restart }, '⟲ Read again'),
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
  }

  function back() {
    if (trail.length < 2 || busy) return;
    trail.pop();
    go(trail[trail.length - 1], '↶ back', { push: false });
  }

  function restart() {
    if (busy) return;
    trail.length = 0;
    go(meta.startPageId && pages[meta.startPageId] ? meta.startPageId : Object.keys(pages)[0], meta.title);
  }

  function onKey(e) {
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable="true"]')) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 9) {
      const btns = choicesEl.querySelectorAll('.choice:not([disabled])');
      if (btns[n - 1]) btns[n - 1].click();
    } else if (e.key === 'Backspace') back();
    else if (e.key === 'Escape' && preview && onClose) onClose();
  }
  document.addEventListener('keydown', onKey);

  const first = startAt && pages[startAt] ? startAt : meta.startPageId && pages[meta.startPageId] ? meta.startPageId : Object.keys(pages)[0];
  if (first) go(first, meta.title + (meta.authorName ? `\nby ${meta.authorName}` : ''));
  else choicesEl.replaceChildren(h('p', {}, 'This story has no pages yet.'));

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', onKey);
    view.remove();
  };
}

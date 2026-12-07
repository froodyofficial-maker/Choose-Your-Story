// Renders a page as a piece of paper, does the fold / unfold animation,
// and draws small cover thumbnails for the story cards.
import { h, fontCSS, sleep, pageSize, loadImage, encodeCanvas } from './util.js';

export function paperClass(paper) {
  return `paper-${paper || 'plain'}`;
}

/** Apply a page size (id from PAGE_SIZES) to a sheet element. */
export function sizeSheet(el, sizeId) {
  const s = pageSize(sizeId);
  el.style.width = `${s.w}px`;
  el.style.height = `${s.h}px`;
  el.className = el.className.replace(/\bsize-\w+/g, '').trim();
  el.classList.add(`size-${s.id}`);
  return s;
}

export function styleImage(el, o) {
  Object.assign(el.style, {
    left: `${o.x}px`, top: `${o.y}px`, width: `${o.w}px`, height: `${o.h}px`,
    transform: o.rot ? `rotate(${o.rot}deg)` : '',
  });
  el.classList.toggle('tape', !!o.tape);
}

export function styleText(el, t) {
  Object.assign(el.style, {
    left: `${t.x}px`, top: `${t.y}px`, width: `${t.w}px`,
    transform: t.rot ? `rotate(${t.rot}deg)` : '',
    fontFamily: fontCSS(t.font), fontSize: `${t.size}px`, color: t.color, textAlign: t.align,
  });
  el.classList.remove('bg-none', 'bg-sticky', 'bg-card', 'bg-speech', 'bg-thought');
  el.classList.add(`bg-${t.bg || 'none'}`);
  el.dataset.type = t.type || 'body';
}

export function imageEl(o) {
  const el = h('div', { class: 'obj image' }, h('img', { src: o.src, alt: '', draggable: 'false' }));
  styleImage(el, o);
  return el;
}

/** `html` must already be sanitized (normalizePage does that). */
export function textEl(t) {
  const body = h('div', { class: 'text-body' });
  body.innerHTML = t.html;
  const el = h('div', { class: 'obj text' }, body);
  styleText(el, t);
  return el;
}

/** A read-only sheet. */
export function renderSheet(page, sizeId) {
  const el = h('div', { class: `sheet reading ${paperClass(page.paper)}` },
    h('div', { class: 'layer images' }, page.images.map(imageEl)),
    page.drawing ? h('img', { class: 'layer drawing', src: page.drawing, alt: '', draggable: 'false' }) : null,
    h('div', { class: 'layer texts' }, page.texts.map(textEl)),
  );
  sizeSheet(el, sizeId);
  return el;
}

/* ───────────────────────────── Folding ─────────────────────────────
   The page is cut (visually) into 4 quarters using clones of the page.
   Folded: right half folded over the left, then the bottom folded up.
   The outside of the folded note shows a label, like a real folded note. */

const FOLD_Y = 'rotateY(-180deg) translateZ(-1px)';
const OPEN_Y = 'rotateY(0deg) translateZ(0px)';
const FOLD_X = 'rotateX(180deg) translateZ(-3px)';
const OPEN_X = 'rotateX(0deg) translateZ(0px)';
const T = (x, y) => `translate(${x}px, ${y}px)`;
const EASE = 'cubic-bezier(.5,.05,.2,1)';

function px(el, l, t, w, hh) {
  Object.assign(el.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${hh}px` });
  return el;
}

function buildRig(sheet, label) {
  // size comes from the inline style set by sizeSheet (works before it's on screen)
  const W = parseFloat(sheet.style.width) || sheet.offsetWidth;
  const H = parseFloat(sheet.style.height) || sheet.offsetHeight;
  const HW = W / 2, HH = H / 2;
  const front = (ox, oy) => {
    const c = sheet.cloneNode(true);
    c.classList.add('clone');
    Object.assign(c.style, { left: `${-ox}px`, top: `${-oy}px` });
    return h('div', { class: 'face front' }, c);
  };
  const back = (axis, ox, oy, extra) => {
    const ghost = sheet.cloneNode(true);
    ghost.classList.add('clone', 'ghost');
    Object.assign(ghost.style, { left: `${-ox}px`, top: `${-oy}px` });
    // faint mirror-image of the ink showing through the paper
    return h('div', { class: `face back back-${axis}` }, h('div', { class: `ghost-wrap mirror-${axis}` }, ghost), extra);
  };
  // label size follows the size of the folded note
  const lblSize = Math.max(14, Math.min(56, Math.min(HW, HH) / 6.5));
  const lbl = label
    ? h('div', { class: 'fold-label', style: { padding: `${lblSize * 0.7}px` } },
        h('span', { class: 'fold-label-text', style: { fontSize: `${lblSize}px` } }, label))
    : null;

  const tl = px(h('div', { class: 'piece tl' }, front(0, 0)), 0, 0, HW, HH);
  const tr = px(h('div', { class: 'piece tr' }, front(HW, 0), back('y', HW, 0)), HW, 0, HW, HH);
  const bl = px(h('div', { class: 'piece bl' }, front(0, HH), back('x', 0, HH, lbl)), 0, 0, HW, HH);
  const br = px(h('div', { class: 'piece br' }, front(HW, HH), back('y', HW, HH)), HW, 0, HW, HH);
  const bottom = px(h('div', { class: 'piece bottom' }, bl, br), 0, HH, W, HH);
  const rig = px(h('div', { class: 'rig' }, tl, tr, bottom), 0, 0, W, H);
  return { rig, tr, br, bottom, QX: W / 4, QY: H / 4 };
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function anim(el, from, to, duration, extra = {}) {
  el.style.transform = to;
  return el.animate([{ transform: from }, { transform: to }], { duration, easing: EASE, ...extra }).finished;
}

/** Puts `sheet` into `holder`, arriving as a folded note that opens up. */
export async function unfoldIn(holder, sheet, label, { speed = 1 } = {}) {
  holder.replaceChildren();
  holder.style.opacity = '';
  if (reducedMotion()) {
    holder.append(sheet);
    await sheet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 }).finished;
    return;
  }
  const D = 560 * speed;
  const r = buildRig(sheet, label);
  const { QX, QY } = r;
  r.bottom.style.transform = FOLD_X;
  r.tr.style.transform = FOLD_Y;
  r.br.style.transform = FOLD_Y;
  r.rig.style.transform = T(QX, QY);
  holder.replaceChildren(r.rig);

  holder.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  await anim(r.rig, `${T(QX, QY - QY * 0.27)} rotate(-8deg) scale(.8)`, T(QX, QY), 380 * speed, { easing: 'cubic-bezier(.2,.9,.3,1.2)' });
  await sleep(180 * speed);
  await Promise.all([anim(r.bottom, FOLD_X, OPEN_X, D), anim(r.rig, T(QX, QY), T(QX, 0), D)]);
  await Promise.all([anim(r.tr, FOLD_Y, OPEN_Y, D), anim(r.br, FOLD_Y, OPEN_Y, D), anim(r.rig, T(QX, 0), T(0, 0), D)]);
  holder.replaceChildren(sheet);
}

/** Folds the sheet currently in `holder` back up into a note and tosses it away. */
export async function foldAway(holder, sheet, label, { speed = 1 } = {}) {
  if (reducedMotion()) {
    await holder.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).finished;
    holder.replaceChildren();
    return;
  }
  const D = 420 * speed;
  const r = buildRig(sheet, label);
  const { QX, QY } = r;
  r.rig.style.transform = T(0, 0);
  holder.replaceChildren(r.rig);
  await Promise.all([anim(r.tr, OPEN_Y, FOLD_Y, D), anim(r.br, OPEN_Y, FOLD_Y, D), anim(r.rig, T(0, 0), T(QX, 0), D)]);
  await Promise.all([anim(r.bottom, OPEN_X, FOLD_X, D), anim(r.rig, T(QX, 0), T(QX, QY), D)]);
  await sleep(120 * speed);
  await Promise.all([
    anim(r.rig, T(QX, QY), `${T(QX + QX * 1.3, QY - QY * 1.45)} rotate(28deg) scale(.55)`, 420 * speed, { easing: 'cubic-bezier(.5,0,.9,.4)' }),
    holder.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420 * speed, easing: 'ease-in', fill: 'forwards' }).finished,
  ]);
  holder.replaceChildren();
  holder.getAnimations().forEach((a) => a.cancel());
}

/* ───────────────────────────── Thumbnails ─────────────────────────────
   A small picture of the cover for the story cards. Drawn on a canvas so it
   can be saved with the story info (one small image instead of a whole page). */

const PAPER_FILL = { plain: '#fdfaf2', lined: '#fdfaf2', grid: '#fdfaf2', dots: '#fdfaf2', kraft: '#c9a878' };

function htmlToLines(html) {
  // turn the text box's html into plain lines; bold/italic are approximated per box
  const tpl = document.createElement('template');
  tpl.innerHTML = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n');
  return (tpl.content.textContent || '').replace(/\n+$/, '').split('\n');
}

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of text) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (line && ctx.measureText(test).width > maxW) { out.push(line.trimEnd()); line = w.trimStart(); }
      else line = test;
    }
    out.push(line);
  }
  return out;
}

export async function renderThumb(page, sizeId, width = 320) {
  const s = pageSize(sizeId);
  const k = width / s.w;
  const c = h('canvas', { width: Math.round(s.w * k), height: Math.round(s.h * k) });
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  ctx.fillStyle = PAPER_FILL[page.paper] || PAPER_FILL.plain;
  ctx.fillRect(0, 0, s.w, s.h);
  ctx.strokeStyle = 'rgba(58,110,165,.22)';
  ctx.lineWidth = 2;
  if (page.paper === 'lined') for (let y = 112; y < s.h; y += 43) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s.w, y); ctx.stroke(); }
  if (page.paper === 'grid') for (let x = 4; x < Math.max(s.w, s.h); x += 34) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, s.h); ctx.moveTo(0, x); ctx.lineTo(s.w, x); ctx.stroke(); }

  const rotated = (o, hh, fn) => {
    ctx.save();
    ctx.translate(o.x + o.w / 2, o.y + hh / 2);
    ctx.rotate(((o.rot || 0) * Math.PI) / 180);
    fn(-o.w / 2, -hh / 2);
    ctx.restore();
  };
  for (const o of page.images) {
    try { const img = await loadImage(o.src); rotated(o, o.h, (x, y) => ctx.drawImage(img, x, y, o.w, o.h)); } catch { /* skip */ }
  }
  if (page.drawing) {
    try { const img = await loadImage(page.drawing); ctx.drawImage(img, 0, 0, s.w, s.h); } catch { /* skip */ }
  }
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  for (const t of page.texts) {
    const bold = t.type === 'heading' || /^\s*<(b|strong)>[\s\S]*<\/(b|strong)>\s*$/i.test(t.html) ? 'bold ' : '';
    ctx.font = `${bold}${t.size}px ${fontCSS(t.font)}`;
    const pad = t.bg === 'none' ? 0 : t.size * 0.5;
    const lines = wrap(ctx, htmlToLines(t.html), t.w - pad * 2);
    const lh = t.size * 1.22;
    const hh = lines.length * lh + pad * 2;
    rotated(t, hh, (x, y) => {
      if (t.bg === 'speech' || t.bg === 'thought') {
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1f2430'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(x, y, t.w, hh, t.bg === 'thought' ? hh / 2 : t.size * 0.9); ctx.fill(); ctx.stroke();
      } else if (t.bg !== 'none') { ctx.fillStyle = t.bg === 'sticky' ? '#fff1a6' : '#fff'; ctx.fillRect(x, y, t.w, hh); }
      ctx.fillStyle = t.color;
      ctx.textBaseline = 'top';
      ctx.textAlign = t.align;
      const tx = t.align === 'center' ? x + t.w / 2 : t.align === 'right' ? x + t.w - pad : x + pad;
      lines.forEach((ln, i) => ctx.fillText(ln, tx, y + pad + i * lh + t.size * 0.08));
    });
  }
  return encodeCanvas(c, { alpha: false, quality: 0.8 });
}

// Renders a page as a sheet of paper, and does the fold / unfold animation.
import { h, PAGE_W as W, PAGE_H as H, fontCSS, sleep } from './util.js';

export function paperClass(paper) {
  return `paper-${paper || 'plain'}`;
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
  el.classList.remove('bg-none', 'bg-sticky', 'bg-card');
  el.classList.add(`bg-${t.bg || 'none'}`);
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
export function renderSheet(page) {
  return h('div', { class: `sheet reading ${paperClass(page.paper)}` },
    h('div', { class: 'layer images' }, page.images.map(imageEl)),
    page.drawing ? h('img', { class: 'layer drawing', src: page.drawing, alt: '', draggable: 'false' }) : null,
    h('div', { class: 'layer texts' }, page.texts.map(textEl)),
  );
}

/* ───────────────────────────── Folding ─────────────────────────────
   The sheet is cut (visually) into 4 quarters using clones of the page.
   Folded: right half folded over the left, then the bottom folded up.
   The outside of the folded note shows a label, like a real folded note. */

const HW = W / 2, HH = H / 2;
const QX = W / 4, QY = H / 4;
const FOLD_Y = 'rotateY(-180deg) translateZ(-1px)';
const OPEN_Y = 'rotateY(0deg) translateZ(0px)';
const FOLD_X = 'rotateX(180deg) translateZ(-3px)';
const OPEN_X = 'rotateX(0deg) translateZ(0px)';
const T = (x, y) => `translate(${x}px, ${y}px)`;
const EASE = 'cubic-bezier(.5,.05,.2,1)';

function buildRig(sheet, label) {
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
  const lbl = label
    ? h('div', { class: 'fold-label' }, h('span', { class: 'fold-label-text' }, label))
    : null;

  const tl = h('div', { class: 'piece tl' }, front(0, 0));
  const tr = h('div', { class: 'piece tr' }, front(HW, 0), back('y', HW, 0));
  const bl = h('div', { class: 'piece bl' }, front(0, HH), back('x', 0, HH, lbl));
  const br = h('div', { class: 'piece br' }, front(HW, HH), back('y', HW, HH));
  const bottom = h('div', { class: 'piece bottom' }, bl, br);
  const rig = h('div', { class: 'rig' }, tl, tr, bottom);
  return { rig, tr, br, bottom };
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
  r.bottom.style.transform = FOLD_X;
  r.tr.style.transform = FOLD_Y;
  r.br.style.transform = FOLD_Y;
  r.rig.style.transform = T(QX, QY);
  holder.append(r.rig);

  holder.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  await anim(r.rig, `${T(QX, QY - 70)} rotate(-8deg) scale(.8)`, T(QX, QY), 380 * speed, { easing: 'cubic-bezier(.2,.9,.3,1.2)' });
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
  r.rig.style.transform = T(0, 0);
  holder.replaceChildren(r.rig);
  await Promise.all([anim(r.tr, OPEN_Y, FOLD_Y, D), anim(r.br, OPEN_Y, FOLD_Y, D), anim(r.rig, T(0, 0), T(QX, 0), D)]);
  await Promise.all([anim(r.bottom, OPEN_X, FOLD_X, D), anim(r.rig, T(QX, 0), T(QX, QY), D)]);
  await sleep(120 * speed);
  await Promise.all([
    anim(r.rig, T(QX, QY), `${T(QX + 260, QY - 380)} rotate(28deg) scale(.55)`, 420 * speed, { easing: 'cubic-bezier(.5,0,.9,.4)' }),
    holder.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420 * speed, easing: 'ease-in', fill: 'forwards' }).finished,
  ]);
  holder.replaceChildren();
  holder.getAnimations().forEach((a) => a.cancel());
}

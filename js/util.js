// Small shared helpers + constants.

// Every page is a sheet of "paper" with a fixed logical size (US Letter at 96dpi).
// Everything is positioned in these units and the sheet is scaled to fit the screen.
export const PAGE_W = 816;
export const PAGE_H = 1056;

// How big one story page is. Folding the sheet in half twice gives 4 rectangles:
// the classic "one fold square" (quarter) is the default for new stories.
export const PAGE_SIZES = [
  { id: 'eighth', label: 'Tiny note (1/8 sheet)', w: 408, h: 264, text: 20 },
  { id: 'quarter', label: 'One fold square (1/4) ★', w: 408, h: 528, text: 24 },
  { id: 'half', label: 'Half sheet (2 squares)', w: 816, h: 528, text: 28 },
  { id: 'full', label: 'Full sheet (4 squares)', w: 816, h: 1056, text: 34 },
];
export const PAGE_SIZE_IDS = PAGE_SIZES.map((s) => s.id);
export const DEFAULT_PAGE_SIZE = 'quarter';
export const pageSize = (id) => PAGE_SIZES.find((s) => s.id === id) || PAGE_SIZES.find((s) => s.id === 'full');

// The cover is stored like any page, under this fixed id. It is not in pageOrder.
export const COVER_ID = 'cover';

export const FONTS = [
  { id: 'caveat', label: 'Caveat — handwriting', css: "'Caveat', 'Comic Sans MS', cursive" },
  { id: 'patrick', label: 'Patrick Hand — neat print', css: "'Patrick Hand', 'Comic Sans MS', cursive" },
  { id: 'gochi', label: 'Gochi Hand — doodly', css: "'Gochi Hand', 'Comic Sans MS', cursive" },
  { id: 'marker', label: 'Permanent Marker', css: "'Permanent Marker', 'Comic Sans MS', cursive" },
  { id: 'typewriter', label: 'Special Elite — typewriter', css: "'Special Elite', 'Courier New', monospace" },
  { id: 'serif', label: 'Lora — storybook', css: "'Lora', Georgia, serif" },
  { id: 'sans', label: 'Nunito — clean', css: "'Nunito', system-ui, sans-serif" },
];
export const FONT_IDS = FONTS.map((f) => f.id);
export const fontCSS = (id) => (FONTS.find((f) => f.id === id) || FONTS[0]).css;

export const PAPERS = [
  { id: 'plain', label: 'Plain' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dots', label: 'Dotted' },
  { id: 'kraft', label: 'Kraft' },
];
export const PAPER_IDS = PAPERS.map((p) => p.id);

export const TEXT_BGS = ['none', 'sticky', 'card', 'speech', 'thought'];

// Ready-made kinds of text. `scale` is relative to the page size's normal text size.
export const TEXT_TYPES = [
  { id: 'title', label: 'Title', font: 'marker', scale: 1.8, align: 'center', bg: 'none', width: 0.84 },
  { id: 'heading', label: 'Heading', font: 'caveat', scale: 1.4, align: 'left', bg: 'none', width: 0.8, bold: true },
  { id: 'body', label: 'Story text', font: 'caveat', scale: 1, align: 'left', bg: 'none', width: 0.8 },
  { id: 'speech', label: 'Speech bubble', font: 'patrick', scale: 0.9, align: 'center', bg: 'speech', width: 0.45 },
  { id: 'thought', label: 'Thought bubble', font: 'gochi', scale: 0.9, align: 'center', bg: 'thought', width: 0.45, color: '#4a4f5c' },
  { id: 'sticky', label: 'Sticky note', font: 'patrick', scale: 0.85, align: 'left', bg: 'sticky', width: 0.42, rot: -2 },
  { id: 'sign', label: 'Label / sign', font: 'typewriter', scale: 0.8, align: 'center', bg: 'card', width: 0.5 },
  { id: 'small', label: 'Small print', font: 'serif', scale: 0.62, align: 'left', bg: 'none', width: 0.7, color: '#6b6b6b' },
];
export const TEXT_TYPE_IDS = TEXT_TYPES.map((t) => t.id);

// Quick pen sizes (the slider still allows anything from 1 to 60).
export const PEN_SIZES = [
  { size: 2, label: 'Fine' },
  { size: 5, label: 'Medium' },
  { size: 10, label: 'Thick' },
  { size: 20, label: 'Bold' },
  { size: 40, label: 'Huge' },
];

// What kind of ending a page with no choices is.
export const ENDINGS = [
  { id: 'win', icon: '🏆', label: 'Winning ending', desc: 'The reader wins!', title: 'You win!' },
  { id: 'lose', icon: '💀', label: 'Losing ending', desc: 'Game over — try again', title: 'Game over' },
  { id: 'end', icon: '✦', label: 'Just an ending', desc: 'A plain “The End”', title: 'The End' },
];
export const ENDING_IDS = ENDINGS.map((e) => e.id);

// Coins & bets
export const START_COINS = 100;
export const BET_LIMITS = { tries: 10, coins: 100 };
export const BET_EXPIRY_DAYS = 3; // an unfinished bet goes to the author after this long
export const coins = (n) => `${n} coin${Math.abs(n) === 1 ? '' : 's'}`;

export const COLORS = [
  '#1f2430', '#6b6b6b', '#ffffff', '#d9563f', '#f08a24', '#f5c518',
  '#3c9d5d', '#2a9d8f', '#3a6ea5', '#7d4fb3', '#e46aa6', '#8b5a2b',
];

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Tiny element builder. Children that are strings become text nodes (safe for user content).
 * Never pass user content through the `html` attribute.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function uid(n = 14) {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => abc[b % 36]).join('');
}

export function hashStr(s) {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return x >>> 0;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastBox;
export function toast(msg, type = 'info', ms = 3200) {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const t = h('div', { class: `toast ${type}` }, msg);
  toastBox.append(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** Promise-based modal. Resolves true for OK, false for cancel / Esc. */
export function confirmDialog(message, { title = 'Are you sure?', okText = 'OK', cancelText = 'Cancel', danger = false, list } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dlg' },
      h('form', { method: 'dialog' },
        h('h3', {}, title),
        message ? h('p', {}, message) : null,
        list && list.length ? h('ul', {}, list.map((x) => h('li', {}, x))) : null,
        h('div', { class: 'dlg-actions' },
          cancelText ? h('button', { value: 'cancel', class: 'btn ghost' }, cancelText) : null,
          h('button', { value: 'ok', class: `btn ${danger ? 'danger' : 'primary'}`, autofocus: true }, okText),
        ),
      ),
    );
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok');
      dlg.remove();
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Small form in a modal. Resolves to { name: value, … } or null if cancelled. */
export function formDialog({ title, text, fields, okText = 'Save', danger }) {
  return new Promise((resolve) => {
    const inputs = {};
    const dlg = h('dialog', { class: 'dlg' },
      h('form', { method: 'dialog' },
        h('h3', {}, title),
        text ? h('p', {}, text) : null,
        fields.map((f) => {
          const el = f.type === 'textarea'
            ? h('textarea', { class: 'input', rows: 3, maxlength: f.max || 400, placeholder: f.placeholder || '' })
            : h('input', { class: 'input', type: 'text', maxlength: f.max || 80, placeholder: f.placeholder || '', required: !!f.required });
          el.value = f.value || '';
          inputs[f.name] = el;
          return h('label', { class: 'field' }, h('span', {}, f.label), el);
        }),
        h('div', { class: 'dlg-actions' },
          h('button', { value: 'cancel', class: 'btn ghost', formnovalidate: true }, 'Cancel'),
          h('button', { value: 'ok', class: `btn ${danger ? 'danger' : 'primary'}` }, okText),
        ),
      ),
    );
    dlg.addEventListener('close', () => {
      const out = {};
      for (const [k, el] of Object.entries(inputs)) out[k] = el.value.trim();
      resolve(dlg.returnValue === 'ok' ? out : null);
      dlg.remove();
    });
    document.body.append(dlg);
    dlg.showModal();
    const first = Object.values(inputs)[0];
    if (first) first.focus();
  });
}

export const alertDialog = (message, opts = {}) => confirmDialog(message, { title: 'Heads up', cancelText: null, ...opts });

/** Load any image source (data URL / blob URL / File) into an HTMLImageElement. */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

/** Encode a canvas, preferring WebP and falling back sensibly. */
export function encodeCanvas(canvas, { alpha = true, quality = 0.85 } = {}) {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) return webp;
  return alpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
}

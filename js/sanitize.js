// Anyone can upload stories, so everything loaded from the database is cleaned
// before it touches the page. Text boxes keep only basic formatting.
import { FONT_IDS, PAPER_IDS, PAGE_SIZE_IDS, TEXT_BGS, TEXT_TYPE_IDS, ENDING_IDS, BET_LIMITS, START_COINS, uid } from './util.js';

const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'BR', 'DIV', 'P', 'SPAN', 'FONT', 'UL', 'OL', 'LI', 'SUB', 'SUP']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'SVG', 'MATH', 'TITLE', 'HEAD', 'LINK', 'META', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'FORM', 'INPUT', 'BUTTON']);
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)|[a-z]{3,20})$/i;
const IMG_RE = /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i;

export const safeColor = (c, fallback = '#1f2430') =>
  typeof c === 'string' && COLOR_RE.test(c.trim()) ? c.trim() : fallback;

export const safeImageSrc = (s) => typeof s === 'string' && (IMG_RE.test(s) || /^https:\/\/[^\s"'<>]+$/i.test(s));

const num = (v, min, max, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const idStr = (v) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : uid());

export function sanitizeHTML(html) {
  if (typeof html !== 'string' || !html) return '';
  const tpl = document.createElement('template'); // inert: nothing runs or loads
  tpl.innerHTML = html.slice(0, 60000);
  const out = document.createElement('div');
  copy(tpl.content, out, 0);
  return out.innerHTML;
}

function copy(src, dst, depth) {
  if (depth > 24) return;
  for (const n of src.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) {
      dst.append(n.textContent);
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const tag = n.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      if (!KEEP.has(tag)) {
        copy(n, dst, depth + 1); // unwrap unknown tags, keep their text
        continue;
      }
      const el = document.createElement(tag);
      if (tag === 'FONT') {
        const c = n.getAttribute('color');
        if (c && COLOR_RE.test(c)) el.setAttribute('color', c);
      }
      const st = n.style;
      if (st) {
        if (st.color && COLOR_RE.test(st.color)) el.style.color = st.color;
        if (st.backgroundColor && COLOR_RE.test(st.backgroundColor)) el.style.backgroundColor = st.backgroundColor;
        if (/^(bold|bolder|[6-9]00)$/.test(st.fontWeight)) el.style.fontWeight = 'bold';
        if (st.fontStyle === 'italic') el.style.fontStyle = 'italic';
        const td = `${st.textDecorationLine || ''} ${st.textDecoration || ''}`;
        if (/underline/.test(td)) el.style.textDecoration = 'underline';
        else if (/line-through/.test(td)) el.style.textDecoration = 'line-through';
      }
      copy(n, el, depth + 1);
      dst.append(el);
    }
  }
}

/** Return a clean, complete page object no matter what came out of the database. */
export function normalizePage(p, id) {
  p = p && typeof p === 'object' ? p : {};
  return {
    id: idStr(p.id || id),
    title: str(p.title, 80) || 'Untitled page',
    paper: PAPER_IDS.includes(p.paper) ? p.paper : 'plain',
    drawing: safeImageSrc(p.drawing) ? p.drawing : null,
    ending: ENDING_IDS.includes(p.ending) ? p.ending : 'end',   // only used when the page has no choices
    endingText: str(p.endingText, 80),
    images: (Array.isArray(p.images) ? p.images : [])
      .filter((i) => i && safeImageSrc(i.src))
      .slice(0, 40)
      .map((i) => ({
        id: idStr(i.id),
        src: i.src,
        x: num(i.x, -3000, 4000, 0),
        y: num(i.y, -3000, 4000, 0),
        w: num(i.w, 10, 5000, 200),
        h: num(i.h, 10, 5000, 200),
        rot: num(i.rot, -360, 360, 0),
        tape: !!i.tape,
      })),
    texts: (Array.isArray(p.texts) ? p.texts : [])
      .filter((t) => t && typeof t === 'object')
      .slice(0, 80)
      .map((t) => ({
        id: idStr(t.id),
        html: sanitizeHTML(t.html),
        x: num(t.x, -3000, 4000, 0),
        y: num(t.y, -3000, 4000, 0),
        w: num(t.w, 40, 3000, 320),
        rot: num(t.rot, -360, 360, 0),
        font: FONT_IDS.includes(t.font) ? t.font : 'caveat',
        size: num(t.size, 8, 220, 32),
        color: safeColor(t.color),
        align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left',
        bg: TEXT_BGS.includes(t.bg) ? t.bg : 'none',
        type: TEXT_TYPE_IDS.includes(t.type) ? t.type : 'body',
      })),
    choices: (Array.isArray(p.choices) ? p.choices : [])
      .filter((c) => c && typeof c === 'object')
      .slice(0, 8)
      .map((c) => ({ id: idStr(c.id), label: str(c.label, 140), target: typeof c.target === 'string' ? c.target.slice(0, 60) : '' })),
  };
}

export function normalizeMeta(m, id) {
  m = m && typeof m === 'object' ? m : {};
  return {
    id: idStr(m.id || id),
    title: str(m.title, 120) || 'Untitled story',
    description: str(m.description, 600),
    authorName: str(m.authorName, 60),
    ownerUid: str(m.ownerUid, 128),
    startPageId: str(m.startPageId, 60),
    pageOrder: (Array.isArray(m.pageOrder) ? m.pageOrder : []).filter((x) => typeof x === 'string').slice(0, 300),
    published: !!m.published,
    createdAt: num(m.createdAt, 0, 1e14, Date.now()),
    updatedAt: num(m.updatedAt, 0, 1e14, Date.now()),
    // Stories made before page sizes existed were always full sheets.
    pageSize: PAGE_SIZE_IDS.includes(m.pageSize) ? m.pageSize : 'full',
    hasCover: !!m.hasCover,
    coverThumb: safeImageSrc(m.coverThumb) && m.coverThumb.length < 200000 ? m.coverThumb : null,
    pageCount: num(m.pageCount, 0, 1000, 0),
    endingCount: num(m.endingCount, 0, 1000, 0),
    winCount: num(m.winCount, 0, 1000, 0),
    loseCount: num(m.loseCount, 0, 1000, 0),
    bet: normalizeBet(m.bet),
    franchiseId: typeof m.franchiseId === 'string' && /^[\w-]{1,60}$/.test(m.franchiseId) ? m.franchiseId : null,
    franchiseName: str(m.franchiseName, 80),
  };
}

/** A story's bet: "beat it in `tries` tries or fewer and take `coins` coins from the author". */
export function normalizeBet(b) {
  if (!b || typeof b !== 'object') return null;
  const tries = Math.round(num(b.tries, 1, BET_LIMITS.tries, 0));
  const coins = Math.round(num(b.coins, 1, BET_LIMITS.coins, 0));
  return tries && coins ? { tries, coins } : null;
}

export function normalizeUser(u, id) {
  u = u && typeof u === 'object' ? u : {};
  const n = (v) => Math.round(num(v, 0, 1e9, 0));
  return {
    uid: str(u.uid || id, 128),
    name: str(u.name, 40) || 'Player',
    coins: Math.round(num(u.coins, -1e9, 1e9, START_COINS)),
    won: n(u.won), lost: n(u.lost), beaten: n(u.beaten), defended: n(u.defended),
    virtual: !!u.virtual,
  };
}

export function normalizeFranchise(f, id) {
  f = f && typeof f === 'object' ? f : {};
  return {
    id: idStr(f.id || id),
    name: str(f.name, 80) || 'Untitled franchise',
    description: str(f.description, 400),
    ownerUid: str(f.ownerUid, 128),
    ownerName: str(f.ownerName, 60),
    createdAt: num(f.createdAt, 0, 1e14, 0),
    updatedAt: num(f.updatedAt, 0, 1e14, 0),
  };
}

// The reading experience: one sheet at a time, choices underneath,
// and every choice folds the paper up and unfolds the next one.
import { h, PAGE_W, toast, pageSize, COVER_ID, ENDINGS, confirmDialog, coins } from './util.js';
import { explainError } from './store.js';
import { normalizePage, normalizeMeta } from './sanitize.js';
import { renderSheet, unfoldIn, foldAway } from './paper.js';

export function mountReader(root, data, { startAt, preview = false, onClose, store = null } = {}) {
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

  const betBar = h('div', { class: 'bet-bar hidden', 'aria-live': 'polite' });
  const view = h('div', { class: `reader${preview ? ' preview' : ''}` }, top, betBar, stage, choicesEl);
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
      saveTry();
      const sheet = renderSheet(page, meta.pageSize);
      current = { id, sheet };
      if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      await unfoldIn(holder, sheet, label);
      renderChoices(page);
    } finally {
      busy = false;
      backBtn.disabled = trail.length < 2 || betLocked();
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
      const triesLeft = betLocked() && page.ending !== 'win' && ch.triesUsed < ch.maxTries;
      const betBox = betEnding(page);
      choicesEl.append(h('div', { class: `the-end end-${kind.id}` },
        h('div', { class: 'end-badge' }, kind.icon),
        h('div', { class: 'end-title' }, kind.id === 'end' ? '✦ The End ✦' : kind.title),
        page.endingText ? h('p', { class: 'end-text' }, page.endingText) : null,
        betBox,
        allEnds.length > 1 ? h('p', { class: 'end-progress' },
          `You've found ${allEnds.filter((id) => found.includes(id)).length} of ${allEnds.length} endings`,
          wins.length ? ` · 🏆 ${foundWins} of ${wins.length} winning` : '') : null,
        h('div', { class: 'end-actions' },
          triesLeft
            ? h('button', { class: 'btn primary', onclick: () => newTry({ ask: false }) }, `⟲ Try again (try ${ch.triesUsed + 1} of ${ch.maxTries})`)
            : h('button', { class: 'btn primary', onclick: restart }, kind.id === 'lose' ? '⟲ Try again' : '⟲ Read again'),
          trail.length > 1 && !betLocked() ? h('button', { class: 'btn ghost', onclick: back }, '↶ Go back one choice') : null,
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
    if (trail.length < 2 || busy || betLocked()) return;
    trail.pop();
    go(trail[trail.length - 1], '↶ back', { push: false });
  }

  async function restart() {
    if (busy) return;
    // While a bet is on, starting over (after the first page) uses up a try.
    if (betLocked() && trail.some((id) => id !== COVER_ID && id !== startId)) return newTry({ ask: true });
    restartFree();
  }
  function restartFree() {
    trail.length = 0;
    go(cover ? COVER_ID : startId, meta.title);
  }

  /* ───────────── bets ─────────────
     The author bets "you can't beat this in N tries". A reader who takes the bet
     plays try 1 of N; reaching a 🏆 ending wins the pot, running out of tries loses it. */
  const betOn = !preview && !!store && !!meta.bet && meta.published && store.uid !== meta.ownerUid;
  const isAuthor = !preview && !!store && store.uid === meta.ownerUid;
  const TRY_KEY = `cys.try.${meta.id}`;
  const author = meta.authorName || 'The author';
  const triesWord = (n) => `${n} ${n === 1 ? 'try' : 'tries'}`;
  let ch = null;       // this reader's challenge, if they took the bet
  let player = null;   // this reader's coins
  let authorUser = null;
  let betHidden = sessionStorage.getItem(`cys.nobet.${meta.id}`) === '1';
  let settling = null;

  function betLocked() { return !!ch && ch.status === 'playing'; }
  function saveTry() {
    if (betLocked()) localStorage.setItem(TRY_KEY, JSON.stringify({ n: ch.triesUsed, trail }));
  }

  async function loadBet() {
    try {
      [ch, player, authorUser] = await Promise.all([store.getChallenge(meta.id), store.me(), store.getUser(meta.ownerUid)]);
    } catch (e) {
      console.warn('Could not load the bet', e);
    }
    renderBet();
  }

  function renderBet() {
    betBar.replaceChildren();
    betBar.className = 'bet-bar';
    const N = meta.bet ? meta.bet.tries : 0, C = meta.bet ? meta.bet.coins : 0;
    if (isAuthor && meta.bet) {
      betBar.append(h('span', { class: 'bet-icon' }, '🎲'),
        h('span', { class: 'bet-text' }, `Your bet: readers who beat this in ${triesWord(N)} take ${coins(C)} from you. If they don't, you take ${coins(C)} of theirs.`));
      return;
    }
    if (!betOn) { betBar.classList.add('hidden'); return; }
    if (!ch) {
      if (betHidden) {
        betBar.classList.add('mini');
        betBar.append(h('button', { class: 'btn ghost small', onclick: () => { betHidden = false; sessionStorage.removeItem(`cys.nobet.${meta.id}`); renderBet(); } }, `🎲 Bet available: ${triesWord(N)} = ${coins(C)}`));
        return;
      }
      const broke = !authorUser || authorUser.coins < C;
      const poor = player && player.coins < C;
      betBar.classList.add('offer');
      betBar.append(
        h('span', { class: 'bet-icon' }, '🎲'),
        h('span', { class: 'bet-text' },
          h('strong', {}, `${author} bets you can't win this in ${triesWord(N)}.`), ' ',
          `Reach a 🏆 winning ending within ${triesWord(N)} and you take ${coins(C)} from them. Run out of tries and they take ${coins(C)} from you.`,
          broke ? h('em', { class: 'bet-warn' }, ` ${author} is out of coins right now, so this bet is closed.`)
            : poor ? h('em', { class: 'bet-warn' }, ` You need ${coins(C)} — you have ${player.coins}.`) : null),
        h('span', { class: 'bet-btns' },
          h('button', { class: 'btn primary small', disabled: broke || poor, onclick: takeBet }, `Take the bet · ${C} 🪙`),
          h('button', { class: 'btn ghost small', onclick: () => { betHidden = true; sessionStorage.setItem(`cys.nobet.${meta.id}`, '1'); renderBet(); } }, 'Just read')),
      );
    } else if (ch.status === 'playing') {
      betBar.classList.add('playing');
      betBar.append(
        h('span', { class: 'bet-icon' }, '🎲'),
        h('span', { class: 'bet-text' },
          h('strong', {}, `Try ${ch.triesUsed} of ${ch.maxTries}`),
          ` · ${coins(ch.stake * 2)} in the pot · find a 🏆 ending! (No going back while the bet is on.)`),
        settling
          ? h('button', { class: 'btn primary small', onclick: () => settleBet(settling) }, 'Retry saving result')
          : h('button', { class: 'btn ghost small', onclick: giveUp }, 'Give up'),
      );
    } else if (ch.status === 'won') {
      betBar.classList.add('won');
      betBar.append(h('span', { class: 'bet-icon' }, '🏆'),
        h('span', { class: 'bet-text' }, h('strong', {}, `You beat ${author}'s bet`), ` in ${triesWord(ch.triesUsed)} and won ${coins(ch.stake)}!`));
    } else {
      betBar.classList.add('lost');
      betBar.append(h('span', { class: 'bet-icon' }, '💀'),
        h('span', { class: 'bet-text' }, h('strong', {}, `${author} won this bet.`), ` You lost ${coins(ch.stake)}. Read on for fun — or beat their next story!`));
    }
  }

  async function takeBet() {
    const C = meta.bet.coins, N = meta.bet.tries;
    const ok = await confirmDialog(null, {
      title: `Bet ${coins(C)}?`,
      list: [
        `You put in ${coins(C)} and ${author} puts in ${coins(C)}.`,
        `Reach a 🏆 winning ending within ${triesWord(N)} to take all ${2 * C}.`,
        'Starting over uses a try, and you can\'t go back a page while the bet is on.',
      ],
      okText: 'Take the bet',
    });
    if (!ok) return;
    try {
      ch = await store.acceptChallenge(meta);
      localStorage.removeItem(TRY_KEY);
      toast(`Bet on! Try 1 of ${ch.maxTries} — good luck 🍀`, 'ok');
      renderBet();
      restartFree();
    } catch (e) {
      toast(explainError(e), 'error', 6000);
      loadBet();
    }
  }

  async function newTry({ ask }) {
    if (!betLocked()) return restartFree();
    if (ch.triesUsed >= ch.maxTries) {
      if (!(await confirmDialog(`That was your last try. Starting over now means ${author} wins the bet.`, { title: 'Out of tries', okText: 'Give up the bet', danger: true }))) return;
      await settleBet('lost');
      return restartFree();
    }
    if (ask && !(await confirmDialog(`Starting over uses try ${ch.triesUsed + 1} of ${ch.maxTries}.`, { title: 'Start a new try?', okText: 'Start over' }))) return;
    try {
      ch = await store.startTry(meta.id);
      renderBet();
      restartFree();
    } catch (e) { toast(explainError(e), 'error', 6000); }
  }

  async function giveUp() {
    if (!(await confirmDialog(`${author} keeps the pot and you lose ${coins(ch.stake)}.`, { title: 'Give up the bet?', okText: 'Give up', danger: true }))) return;
    await settleBet('lost');
    renderChoices(pages[current.id]);
  }

  async function settleBet(result) {
    settling = result;
    try {
      await store.settle(meta.id, result);
      ch = { ...ch, status: result };
      settling = null;
      localStorage.removeItem(TRY_KEY);
    } catch (e) {
      toast(`Couldn't save the bet result: ${explainError(e)}`, 'error', 7000);
    }
    renderBet();
    backBtn.disabled = trail.length < 2 || betLocked();
  }

  // What the ending screen says about the bet (and settling it).
  function betEnding(page) {
    if (!betLocked()) return null;
    const box = h('p', { class: 'end-bet' });
    if (page.ending === 'win') {
      box.classList.add('won');
      box.textContent = `🎲 You won the bet! +${coins(ch.stake)} from ${author}.`;
      settleBet('won');
    } else if (ch.triesUsed >= ch.maxTries) {
      box.classList.add('lost');
      box.textContent = `🎲 Out of tries — ${author} wins the bet. −${coins(ch.stake)}.`;
      settleBet('lost');
    } else {
      const left = ch.maxTries - ch.triesUsed;
      box.textContent = `🎲 Not a winning ending! You have ${triesWord(left)} left.`;
    }
    return box;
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
  const openLabel = meta.title + (meta.authorName ? `\nby ${meta.authorName}` : '');
  if (!first) choicesEl.replaceChildren(h('p', {}, 'This story has no pages yet.'));
  else if (betOn || isAuthor) {
    loadBet().then(() => {
      // pick up a try where the reader left it
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(TRY_KEY) || 'null'); } catch { /* ignore */ }
      if (betLocked() && saved && saved.n === ch.triesUsed && Array.isArray(saved.trail) && saved.trail.length && saved.trail.every((id) => pages[id])) {
        trail.push(...saved.trail);
        go(trail[trail.length - 1], openLabel, { push: false });
      } else go(first, openLabel);
    });
  } else go(first, openLabel);

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', onKey);
    view.remove();
  };
}

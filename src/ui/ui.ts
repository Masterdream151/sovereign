import type { Controller, Callout, Note, Tone } from '../app/controller';
import { sideName } from '../app/controller';
import { store, type SavedGame, type Settings } from '../app/store';
import { LEVELS } from '../ai/levels';
import { showEval, winChance } from '../analysis/grade';
import { TOTAL_LINES, searchOpenings } from '../analysis/openings';
import { CHECKERS_OPENINGS, FAMOUS } from '../data/notes';
import type { GameKind, Outcome, PieceType, Side } from '../rules/types';
import { SETS, type SetId } from '../scene/sets';
import type { View } from '../scene/camera';
import { icon, pieceIcon } from './icons';

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const CAMS: [View, string, string][] = [['white', 'White side', icon.white], ['black', 'Black side', icon.black], ['broadcast', 'Broadcast angle', icon.broadcast], ['top', 'Top-down', icon.top]];
const GLYPH: Record<Tone, string> = { book: icon.book, tactic: icon.tactic, check: icon.check, sacrifice: icon.sacrifice, warn: icon.warn, bad: icon.bad, crown: icon.crown, info: icon.info };
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0, man: 1, king: 2 };
type SheetId = 'new' | 'openings' | 'library' | 'settings' | 'view';

export class UI {
  private sheetId: SheetId | null = null;
  private opener: HTMLElement | null = null;
  private queued = false;
  private movesKey = '';
  private barKey = '';
  downloads: { save(o: { filename: string; data: string }): Promise<unknown> } | null = null;
  onLayout: () => void = () => undefined;

  constructor(private c: Controller) {
    const rail = $('#rail');
    rail.className = 'glass'; $('#bar').className = 'glass'; $('#sheet').className = 'glass';
    rail.innerHTML = `<div id="eval" role="img"></div><div id="plaque"></div><button id="grip" aria-expanded="false"><span>More</span>${icon.up}</button>
      <div id="moves"></div>
      <form id="type"><input id="move-entry" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Type a move"><button class="btn">Play</button></form>
      <div id="taken"></div><div class="transport"></div><div class="acts"></div>`;
    document.addEventListener('click', (e) => this.click(e));
    $('#type').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = $<HTMLInputElement>('#move-entry');
      if (!f.value.trim()) return;
      const ok = await c.type(f.value);
      $('#type').classList.toggle('no', !ok);
      if (ok) f.value = ''; else setTimeout(() => $('#type').classList.remove('no'), 900);
    });
    $('#sheet').addEventListener('input', (e) => this.input(e.target as HTMLInputElement));
    $('#modal').addEventListener('pointerdown', (e) => { if (e.target === e.currentTarget && !$('#modal .promo')) this.closeModal(); });
    window.addEventListener('keydown', (e) => this.key(e));
  }

  // ---- rendering ------------------------------------------------------------
  render() { if (this.queued) return; this.queued = true; queueMicrotask(() => { this.queued = false; this.paint(); }); }

  private paint() {
    const c = this.c, s = c.settings, chess = c.kind === 'chess';
    document.body.classList.toggle('min', !s.hud);
    document.body.classList.toggle('midgame', !c.preview && c.live && c.main.game.plies.length > 0 && !c.outcome.over);
    document.documentElement.style.setProperty('--accent', SETS.find((x) => x.id === s.set)!.accent);
    this.paintBar();
    this.paintPlaque();
    this.paintMoves();
    this.paintTaken();

    const p = c.preview, playing = p ? p.playing : c.replaying, n = c.view.game.plies.length, i = c.view.cursor;
    const t = (k: string, label: string, ico: string, off = false, cls = '') => `<button class="ico ${cls}" data-do="${k}" aria-label="${label}" title="${label}" ${off ? 'disabled' : ''}>${ico}</button>`;
    $('.transport').innerHTML = p
      ? t('first', 'Back to the start', icon.first, !i) + t('prev', 'Step back', icon.prev, !i) + t('replay', playing ? 'Pause' : 'Play the opening', playing ? icon.pause : icon.play, false, 'main') + t('next', 'Step forward', icon.next, i >= n) + t('endpreview', 'Close the preview', icon.close)
      : t('undo', 'Undo', icon.undo, !n || !!c.replaying) + t('first', 'First move', icon.first, !i) + t('prev', 'Previous move', icon.prev, !i) + t('replay', playing ? 'Pause replay' : 'Replay the game', playing ? icon.pause : icon.play, !n, 'main') + t('next', 'Next move', icon.next, i >= n) + t('last', 'Latest move', icon.last, i >= n) + t('hint', 'Suggest a move', icon.hint, !c.humansTurn);
    $('.acts').innerHTML = p
      ? `<button class="btn lead" data-do="keep" style="grid-column:span 2" ${i ? '' : 'disabled'}>Play from here</button><button class="btn" data-sheet="openings">Openings</button>`
      : !c.live
        ? `<button class="btn lead" data-do="fromhere" style="grid-column:span 2">Play on from here</button><button class="btn" data-do="last">Latest</button>`
        : `<button class="btn" data-sheet="new">New game</button><button class="btn" data-sheet="openings">Openings</button><button class="btn" data-sheet="library">Library</button>`;
    const f = $<HTMLInputElement>('#move-entry');
    f.placeholder = chess ? 'Type a move, e.g. Nf3' : 'Type a move, e.g. 11-15';
    $('#type').hidden = !!p || !c.live || c.outcome.over;
    this.onLayout();
  }

  private paintBar() {
    const c = this.c, s = c.settings, chess = c.kind === 'chess';
    const key = [s.hud, chess, s.set, c.stage?.rig.view, s.sound, s.hud ? '' : this.headline()].join('|');
    if (key === this.barKey) return;
    this.barKey = key;
    const seg = (on: boolean, attrs: string, label: string, title = '') => `<button aria-pressed="${on}" ${attrs} ${title ? `aria-label="${title}" title="${title}"` : ''}>${label}</button>`;
    $('#bar').innerHTML = !s.hud
      ? `<span class="brand">Sovereign</span><span class="where gap">${esc(this.headline())}</span><button class="ico" data-do="hud" aria-label="Show panels" title="Show panels (H)">${icon.show}</button>`
      : `<span class="brand">Sovereign</span>
        <div class="seg" role="group" aria-label="Game">${seg(chess, 'data-kind="chess"', 'Chess')}${seg(!chess, 'data-kind="checkers"', 'Checkers')}</div><span class="gap"></span>
        <div class="seg wide" role="group" aria-label="Set">${SETS.map((x) => seg(x.id === s.set, `data-set="${x.id}" class="swatch" style="--c1:${x.swatch[0]};--c2:${x.swatch[1]};--c3:${x.swatch[2]}"`, '<i></i>', x.name)).join('')}</div>
        <div class="seg icons wide" role="group" aria-label="Camera">${CAMS.map(([v, n, i]) => seg(c.stage?.rig.view === v, `data-view="${v}"`, i, n)).join('')}</div>
        <button class="ico wide" data-do="undo" aria-label="Undo" title="Undo (U)">${icon.undo}</button>
        <button class="ico wide" data-do="flip" aria-label="Flip the board" title="Flip the board (F)">${icon.flip}</button>
        <button class="ico narrow" data-sheet="view" aria-label="Sets and camera" title="Sets and camera">${icon.view}</button>
        <button class="ico" data-do="sound" aria-label="${s.sound ? 'Mute' : 'Unmute'}" title="Sound (M)">${s.sound ? icon.sound : icon.mute}</button>
        <button class="ico" data-sheet="settings" aria-label="Settings" title="Settings">${icon.settings}</button>
        <claude-share class="wide"></claude-share>
        <button class="ico" data-do="hud" aria-label="Hide panels" title="Hide panels (H)">${icon.hide}</button>`;
  }

  private headline(): string { const h = this.c.opening(); return this.c.preview ? this.c.preview.name : h ? (h.eco ? `${h.eco} ${h.name}` : h.name) : this.fallbackTitle(); }
  private fallbackTitle() { return { chess: 'Chess', american: 'American checkers', international: 'International draughts' }[this.c.game.kind]; }
  private status(): string {
    const c = this.c, g = c.main.game, o = c.outcome;
    if (c.preview) return c.preview.playing ? 'Opening preview' : c.preview.done ? 'Preview complete' : 'Preview paused';
    if (!c.live) return `Move ${c.main.cursor} of ${g.plies.length}`;
    if (o.over) return o.winner ? `${o.reason}. ${sideName(c.kind, o.winner)} wins` : `Draw. ${o.reason}`;
    if (c.thinking) return `${LEVELS[c.level].name} is thinking…`;
    if (c.opponent === 'ai') return g.turn() === c.human ? 'Your move' : `${LEVELS[c.level].name} to move`;
    return `${sideName(c.kind, g.turn())} to move`;
  }
  private paintPlaque() {
    const c = this.c, h = c.opening(), p = c.preview, e = c.evalNow(), on = c.settings.evaluation && !p;
    const start: Record<GameKind, string> = {
      chess: 'Play a move and the opening will be named here as it takes shape.',
      american: 'Dark moves first. Captures are compulsory, and a man that reaches the far row is crowned.',
      international: 'Light moves first. The longest capture must be taken, men may jump backwards, and kings fly.',
    };
    const title = h?.name ?? (p ? p.name : this.fallbackTitle()), note = h?.note ?? (p ? p.about : start[c.game.kind]);
    // "Family: Variation" reads better on two lines, and the London is better known by its own name.
    let [head, rest] = title.includes(': ') ? [title.slice(0, title.indexOf(': ')), title.slice(title.indexOf(': ') + 2)] : [title, ''];
    if (/^(Accelerated )?London System/.test(rest)) [head, rest] = [rest, head];
    $('#plaque').innerHTML = `<div class="status"><span>${esc(this.status())}</span>${on ? `<b title="Evaluation">${esc(showEval(e, c.kind === 'chess'))}</b>` : p ? `<b>${p.cursor} / ${p.line.length}</b>` : ''}</div>
      <h1>${h?.eco ? `<span class="eco">${esc(h.eco)}</span>` : ''}${esc(head)}</h1>${rest ? `<div class="sub">${esc(rest)}</div>` : ''}<p>${esc(note)}</p>`;
    const bar = $('#eval');
    bar.hidden = !on;
    if (on) { const v = e ? (e.mate !== undefined ? (e.mate > 0 ? 100 : 0) : winChance(e) * 100) : 50; bar.style.setProperty('--v', `${Math.max(2, Math.min(98, v)).toFixed(1)}%`); bar.setAttribute('aria-label', `Evaluation ${showEval(e, c.kind === 'chess')}`); }
  }

  private paintMoves() {
    const c = this.c, { game, cursor } = c.view, el = $('#moves');
    const g = c.preview ? [] : c.grades, nt = c.preview ? [] : c.notes;
    const key = `${c.gameId}${!!c.preview}|${game.plies.length}|${cursor}|${g.join('')}|${nt.map((n) => n?.length ?? 0).join('')}`;
    if (key === this.movesKey) return;
    this.movesKey = key;
    if (!game.plies.length) { el.innerHTML = `<p class="none">${c.preview ? 'The line will appear as it is played.' : 'No moves yet.'}</p>`; return; }
    const mark = (i: number) => {
      const q = g[i], best = (nt[i] ?? []).find((n: Note) => n.tone === 'sacrifice') ? ['!', 'sacrifice'] : q === 'blunder' ? ['??', 'bad'] : q === 'mistake' ? ['?', 'warn'] : q === 'inaccuracy' ? ['?!', 'warn'] : null;
      return best ? `<em class="tone-${best[1]}">${best[0]}</em>` : '';
    };
    const cell = (i: number) => {
      const p = game.plies[i]; if (!p) return '<i></i>';
      const n = (nt[i + 1] ?? []).map((x: Note) => x.label).join(', ');
      return `<button data-ply="${i + 1}" ${cursor === i + 1 ? 'aria-current="true"' : ''} ${n ? `title="${esc(n)}"` : ''}>${esc(p.text)}${mark(i + 1)}</button>`;
    };
    let h = '';
    for (let i = 0; i < game.plies.length; i += 2) h += `<li><span>${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</li>`;
    el.innerHTML = `<ol>${h}</ol>`;
    const cur = $('[aria-current]', el);
    if (cur) { const a = el.getBoundingClientRect(), b = cur.getBoundingClientRect(); el.scrollTop += b.top - a.top - a.height / 2 + b.height / 2; el.scrollLeft += b.left - a.left - a.width / 2 + b.width / 2; }
    else { el.scrollTop = 0; el.scrollLeft = 0; }
  }

  private paintTaken() {
    const c = this.c, snap = c.view.game.snapshots[c.view.cursor], chess = c.kind === 'chess';
    const lost = (s: Side) => snap.filter((p) => !p.at && p.side === s).sort((a, b) => WORTH[b.type] - WORTH[a.type] || a.taken! - b.taken!);
    const sum = (s: Side) => snap.filter((p) => p.at && p.side === s).reduce((n, p) => n + WORTH[p.type], 0);
    const d = sum('w') - sum('b');
    const row = (s: Side) => { const o = s === 'w' ? 'b' : 'w', lead = s === 'w' ? d : -d; return `<div><span>${sideName(c.kind, s)} took</span>${lost(o).map((p) => pieceIcon(p.type).replace('class="solid"', `class="solid ${o}"`)).join('') || '<small>nothing</small>'}${lead > 0 ? `<b>+${lead}</b>` : ''}</div>`; };
    $('#taken').innerHTML = row(chess || c.kind === 'international' ? 'w' : 'b') + row(chess || c.kind === 'international' ? 'b' : 'w');
    $('#taken').setAttribute('aria-label', 'Captured by each side');
  }

  // ---- callouts ---------------------------------------------------------------
  toast(t: Callout) {
    const box = $('#toasts'), d = document.createElement('div');
    d.className = `toast k-${t.tone}`;
    d.innerHTML = `<i>${GLYPH[t.tone]}</i><b>${esc(t.title)}</b><span>${esc(t.detail)}</span>`;
    box.append(d);
    while (box.children.length > 2) box.firstElementChild!.remove();
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 360); }, 3600 + t.detail.length * 14);
  }
  say(t: string) { $('#live').textContent = t; }

  // ---- centred cards -------------------------------------------------------------
  private onClose: (() => void) | null = null;
  private modal(html: string, onClose?: () => void) { const m = $('#modal'); m.innerHTML = `<div class="glass" role="dialog" aria-modal="true">${html}</div>`; m.hidden = false; this.onClose = onClose ?? null; $('button', m)?.focus({ preventScroll: true }); }
  closeModal() { $('#modal').hidden = true; const f = this.onClose; this.onClose = null; f?.(); }

  choosePromotion(side: Side): Promise<PieceType | null> {
    return new Promise((res) => {
      let picked: PieceType | null = null;
      this.modal(`<h2 style="font-size:27px;margin-bottom:16px">Promote to</h2><div class="promo">${(['q', 'r', 'b', 'n'] as const).map((p) => `<button data-promo="${p}" aria-label="${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}">${pieceIcon(p)}</button>`).join('')}</div>`, () => res(picked));
      $('#modal .promo').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-promo]'); if (b) { picked = b.dataset.promo as PieceType; this.closeModal(); } });
      void side;
    });
  }
  finished(o: Outcome) {
    const c = this.c; if (c.preview || !c.outcome.over || this.sheetId) return;
    const mine = c.opponent === 'ai' ? c.human : null;
    const count = (g: string) => c.grades.reduce((n, x, i) => n + (x === g && (!mine || c.main.game.plies[i - 1]?.side === mine) ? 1 : 0), 0);
    const graded = c.settings.evaluation && c.grades.some(Boolean), n = Math.ceil(c.main.game.plies.length / 2);
    const line = o.winner ? (mine ? (o.winner === mine ? 'You win' : `${LEVELS[c.level].name} wins`) : `${sideName(c.kind, o.winner)} wins`) : 'A draw';
    this.modal(`<h2>${esc(o.reason)}</h2><p>${esc(line)} in ${n} moves.</p>
      ${graded ? `<div class="tally">${[['best', 'Best moves'], ['mistake', 'Mistakes'], ['blunder', 'Blunders']].map(([k, l]) => `<div><b>${count(k)}</b><span>${l}</span></div>`).join('')}</div>` : ''}
      <div class="stack"><button class="btn lead" data-sheet="new">New game</button><button class="btn" data-do="review">Replay this game</button><button class="btn" data-do="closemodal">Stay with the board</button></div>`);
  }

  // ---- drawers -------------------------------------------------------------------
  open(id: SheetId, from?: HTMLElement) {
    if (!$('#modal').hidden) this.closeModal();
    this.sheetId = id; this.opener = from ?? null;
    const s = $('#sheet');
    s.hidden = true; void s.offsetWidth; s.hidden = false;
    this.fill(); $('.body', s).scrollTop = 0;
    $('#sheet [data-do=close]').focus({ preventScroll: true });
  }
  close() { if (!this.sheetId) return; this.sheetId = null; $('#sheet').hidden = true; if (this.opener?.isConnected) this.opener.focus({ preventScroll: true }); }
  private fill() {
    const id = this.sheetId; if (!id) return;
    const title = { new: 'New game', openings: 'Openings', library: 'Library', settings: 'Settings', view: 'Sets and camera' }[id];
    const top = $('#sheet .body')?.scrollTop ?? 0;
    $('#sheet').innerHTML = `<header><h2 id="sheet-title">${title}</h2><button class="ico" data-do="close" aria-label="Close">${icon.close}</button></header>${this[`sheet_${id}`]()}`;
    $('#sheet .body').scrollTop = top;
    document.querySelectorAll<HTMLInputElement>('#sheet input[type=range]').forEach((r) => this.fillRange(r));
  }
  private fillRange(r: HTMLInputElement) { r.style.setProperty('--f', `${((+r.value - +r.min) / (+r.max - +r.min)) * 100}%`); }
  private seg(name: string, value: string, opts: [string, string][]) { return `<div class="seg" role="group" aria-label="${name}">${opts.map(([v, l]) => `<button data-opt="${name}" data-val="${v}" aria-pressed="${v === value}">${l}</button>`).join('')}</div>`; }
  private toggle(k: keyof Settings, label: string, small: string) { return `<button class="row" role="switch" aria-checked="${!!this.c.settings[k]}" data-toggle="${k}"><span>${label}<small>${small}</small></span><i class="sw"></i></button>`; }

  private draft: { kind: GameKind } = { kind: 'chess' };
  private sheet_new() {
    const s = this.c.settings, k = this.draft.kind, chess = k === 'chess', L = LEVELS[s.level], ai = s.opponent === 'ai';
    return `<div class="body"><h3>Game</h3>${this.seg('kind', chess ? 'chess' : 'checkers', [['chess', 'Chess'], ['checkers', 'Checkers']])}
      ${chess ? '' : `<h3>Board</h3>${this.seg('variant', s.variant, [['american', 'American 8×8'], ['international', 'International 10×10']])}<p class="hint">${s.variant === 'american' ? 'Kings move one square. Any capture may be chosen, but one must be made.' : 'Flying kings, backward captures by men, and the longest capture is compulsory.'}</p>`}
      <h3>Opponent</h3>${this.seg('opponent', s.opponent, [['ai', 'Computer'], ['local', 'Two players here']])}
      ${ai ? `<h3>Strength</h3><div class="level"><b id="lv-name">${L.name}</b><span id="lv-elo">${L.elo} Elo</span></div><input id="level" type="range" min="0" max="${LEVELS.length - 1}" step="1" value="${s.level}" aria-label="Strength"><p class="hint">Ratings are approximate. ${chess ? (this.c.engine.chessEngine === 'built-in' ? 'Stockfish could not start here, so a lighter built-in engine is playing.' : 'Played by Stockfish on this device.') : 'Played by Sovereign’s own search on this device.'}</p>
      <h3>You play</h3>${this.seg('play', s.play, [['w', sideName(k, 'w')], ['random', 'Either'], ['b', sideName(k, 'b')]])}<p class="hint">${chess ? 'White moves first.' : k === 'american' ? 'Dark moves first in American checkers.' : 'Light moves first in International draughts.'}</p>` : ''}</div>
      <div class="foot"><button class="btn lead" data-do="start">Begin</button></div>`;
  }

  private query = '';
  private sheet_openings() {
    const k = this.c.kind;
    if (k !== 'chess') return `<div class="body"><p class="hint" style="margin:0 0 12px">${k === 'international' ? 'International draughts has no settled opening names. These are the traditional American checkers openings, previewed on the 8×8 board.' : 'Traditional names, played out on the board. Dark moves first.'}</p>${k === 'international' ? '<button class="btn" data-kind="american" style="width:100%;margin-bottom:12px">Switch to American checkers</button>' : ''}<div class="list">${CHECKERS_OPENINGS.map((o, i) => `<div><button class="open" style="grid-template-columns:1fr" data-draughts="${i}" ${k === 'international' ? 'disabled' : ''}><b>${o.name}</b><span style="grid-column:1">${o.note}</span></button></div>`).join('')}</div></div>`;
    return `<div class="body"><input id="book-search" type="search" placeholder="Search ${TOTAL_LINES.toLocaleString('en-US')} lines by name or ECO code" value="${esc(this.query)}" aria-label="Search openings"><div id="book-list">${this.bookList()}</div></div>`;
  }
  private bookList(): string {
    const rep = this.c.settings.repertoire;
    const item = (eco: string, name: string, moves: string, about: string) => {
      const id = `${eco}|${name}|${moves}`, on = rep.includes(id);
      return `<div><button class="open" data-line="${esc(id)}"><i>${esc(eco)}</i><b>${esc(name)}</b><span>${esc(about || moves)}</span></button><button class="ico" data-star="${esc(id)}" aria-pressed="${on}" aria-label="${on ? 'Remove from' : 'Add to'} repertoire" title="Repertoire">${icon.star}</button></div>`;
    };
    if (this.query.trim()) {
      const r = searchOpenings(this.query);
      return `<h3>${r.length ? (r.length === 60 ? 'First 60 matches' : `${r.length} ${r.length === 1 ? 'match' : 'matches'}`) : 'No matches'}</h3><div class="list">${r.map((l) => item(l.eco, l.name, l.moves, '')).join('')}</div>${r.length ? '' : '<p class="hint">Try part of a name, such as “dragon”, or a code such as “C50”.</p>'}`;
    }
    const mine = rep.map((id) => id.split('|')).filter((x) => x.length === 3);
    const about = (n: string) => FAMOUS.find((f) => f.name === n)?.about ?? '';
    let h = mine.length ? `<h3>My repertoire</h3><div class="list">${mine.map(([e, n, m]) => item(e, n, m, about(n))).join('')}</div>` : '';
    for (const g of [...new Set(FAMOUS.map((f) => f.group))]) h += `<h3>${g}</h3><div class="list">${FAMOUS.filter((f) => f.group === g).map((f) => item(f.eco, f.name, f.moves, f.about)).join('')}</div>`;
    return h;
  }

  private importing = false;
  private sheet_library() {
    const c = this.c, games = store.games(), n = c.main.game.plies.length, txt = c.kind === 'chess' ? 'PGN' : 'PDN';
    const when = (t: number) => { const d = new Date(t); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
    const sub = (g: SavedGame) => `${g.kind === 'chess' ? 'Chess' : g.kind === 'american' ? 'Checkers 8×8' : 'Draughts 10×10'} · ${g.opponent === 'ai' ? `against ${LEVELS[g.level]?.name ?? 'the computer'}` : 'two players'} · ${Math.ceil(g.moves.length / 2)} moves · ${g.result === '*' ? 'unfinished' : g.result === '1/2-1/2' ? 'drawn' : g.result} · ${when(g.at)}`;
    return `<div class="body"><h3>This game</h3><div class="acts" style="grid-template-columns:repeat(${this.downloads ? 3 : 2},1fr)"><button class="btn" data-do="savegame" ${n < 2 ? 'disabled' : ''}>Save</button><button class="btn" data-do="copy" ${n ? '' : 'disabled'}>Copy ${txt}</button>${this.downloads ? `<button class="btn" data-do="download" ${n ? '' : 'disabled'}>Download</button>` : ''}</div>
      ${this.importing ? `<h3>Open a chess game</h3><textarea id="pgn" placeholder="Paste PGN or FEN" aria-label="PGN or FEN"></textarea><div class="acts" style="margin-top:8px;grid-template-columns:1fr 1fr"><button class="btn" data-do="importcancel">Cancel</button><button class="btn lead" data-do="importgo">Open</button></div>` : `<div class="acts" style="grid-template-columns:1fr 1fr;margin-top:8px"><button class="btn" data-do="importshow">Paste PGN or FEN</button><button class="btn" data-do="resign" ${!n || c.outcome.over || !!c.preview ? 'disabled' : ''}>Resign</button></div>`}
      <h3>Saved games</h3>${games.length ? `<div class="list games">${games.map((g) => `<div><button class="open" data-game="${esc(g.id)}"><b>${esc(g.title)}</b><span>${esc(sub(g))}</span></button><button class="ico" data-drop="${esc(g.id)}" aria-label="Delete this game" title="Delete">${icon.bin}</button></div>`).join('')}</div>` : '<p class="hint">Games are kept on this device. The one in progress is always here when you return, and it joins this list when you start another.</p>'}</div>`;
  }

  private sheet_view() {
    const s = this.c.settings;
    return `<div class="body"><h3>Set</h3><div class="sets">${SETS.map((x) => `<button data-set="${x.id}" aria-pressed="${x.id === s.set}" style="--c1:${x.swatch[0]};--c2:${x.swatch[1]};--c3:${x.swatch[2]}"><i></i><b>${x.name}</b><span>${x.blurb}</span></button>`).join('')}</div>
      <h3>Camera</h3><div class="acts" style="grid-template-columns:1fr 1fr">${CAMS.map(([v, n, i]) => `<button class="btn" data-view="${v}">${i}${n}</button>`).join('')}</div>
      <div class="acts" style="grid-template-columns:1fr;margin-top:8px"><button class="btn" data-do="flip">${icon.flip}Flip the board</button></div>
      <div style="margin-top:14px">${this.toggle('autocam', 'Cinematic auto-cam', 'Leans in for big captures, circles a mated king')}</div>
      <p class="hint">Drag to orbit, pinch or scroll to move closer.</p></div>`;
  }

  private sheet_settings() {
    const s = this.c.settings, e = this.c.engine.chessEngine;
    return `<div class="body"><h3>Coaching</h3>
      ${this.toggle('evaluation', 'Live evaluation', 'Fills the evaluation bar and grades each move')}
      ${this.toggle('callouts', 'Move callouts', 'Openings, tactics, sacrifices and slips')}
      <h3>Room</h3>
      ${this.toggle('autocam', 'Cinematic auto-cam', 'Leans in for big captures, circles a mated king')}
      ${this.toggle('dof', 'Depth of field', 'Softens the room behind the board')}
      ${this.toggle('coords', 'Board notation', 'Letters and numbers inlaid in the frame')}
      <h3>Sound</h3>${this.toggle('sound', 'Sound', 'Timber, marble or glass, to match the set')}
      <div class="row"><span>Volume</span><input id="volume" type="range" min="0" max="1" step="0.05" value="${s.volume}" aria-label="Volume" style="max-width:200px"></div>
      <h3>Piece movement</h3>${this.seg('pace', String(s.pace), [['1.35', 'Stately'], ['1', 'Natural'], ['0.55', 'Brisk']])}
      <h3>Rendering</h3>${this.seg('quality', s.quality, [['auto', 'Auto'], ['high', 'High'], ['balanced', 'Balanced'], ['light', 'Light']])}<p class="hint">Choose Light if the picture stutters or the phone runs warm.</p>
      <h3>Keyboard</h3><dl class="keys"><dt>← →</dt><dd>Step through moves</dd><dt>Space</dt><dd>Play or pause the replay</dd><dt>R</dt><dd>Reset the camera</dd><dt>1 – 4</dt><dd>Camera positions</dd><dt>F</dt><dd>Flip the board</dd><dt>U</dt><dd>Undo</dd><dt>M</dt><dd>Sound</dd><dt>H</dt><dd>Hide or show panels</dd></dl>
      <claude-share class="narrow"></claude-share><h3>About</h3><p class="hint">Chess rules by chess.js. Chess engine: ${e === 'built-in' ? 'built-in search, because Stockfish could not start here' : 'Stockfish 10'}. Opening names from the public-domain lichess chess-openings tables. Stockfish is free software under the GPL v3; its source is at <a href="https://github.com/niklasf/stockfish.js" target="_blank" rel="noopener">github.com/niklasf/stockfish.js</a>.</p></div>`;
  }

  // ---- events -------------------------------------------------------------------------
  private async click(e: MouseEvent) {
    this.c.sound.unlock();
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b || (b as HTMLButtonElement).disabled) return;
    const d = b.dataset, c = this.c;
    if (b.id === 'grip') { const o = $('#rail').classList.toggle('open'); b.setAttribute('aria-expanded', String(o)); $('span', b).textContent = o ? 'Less' : 'More'; this.movesKey = ''; this.render(); return; }
    if (d.ply) { c.stopReplay(); if (c.preview?.playing) await c.togglePreview(); void c.goTo(+d.ply); return; }
    if (d.kind) {
      const want: GameKind = d.kind === 'chess' ? 'chess' : d.kind === 'american' ? 'american' : c.settings.variant;
      if (d.kind === 'american') c.set('variant', 'american');
      if (want !== c.kind) { this.close(); c.newGame(want); }
      return;
    }
    if (d.set) { c.set('set', d.set as SetId); if (this.sheetId) this.fill(); return; }
    if (d.view) { c.look(d.view as View); if (this.sheetId && innerWidth < 980) this.close(); return; }
    if (d.sheet) { if (d.sheet === 'new') this.draft.kind = c.kind; if (this.sheetId === d.sheet) this.close(); else this.open(d.sheet as SheetId, b); return; }
    if (d.toggle) { const k = d.toggle as 'dof'; c.set(k, !c.settings[k]); b.setAttribute('aria-checked', String(c.settings[k])); return; }
    if (d.opt) {
      if (d.opt === 'kind') this.draft.kind = d.val === 'chess' ? 'chess' : c.settings.variant;
      else if (d.opt === 'variant') { c.set('variant', d.val as 'american'); this.draft.kind = d.val as GameKind; }
      else if (d.opt === 'pace') c.set('pace', Number(d.val));
      else c.set(d.opt as 'opponent', d.val as 'ai');
      this.fill(); $(`#sheet [data-opt="${d.opt}"][data-val="${d.val}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (d.line) { const [eco, name, moves] = d.line.split('|'); this.close(); void c.startPreview({ eco, name, moves, about: FAMOUS.find((f) => f.name === name)?.about ?? '' }); return; }
    if (d.draughts) { const o = CHECKERS_OPENINGS[+d.draughts]; this.close(); void c.startPreview({ eco: '', name: o.name, moves: o.moves, about: o.note }); return; }
    if (d.star) { const r = c.settings.repertoire; c.set('repertoire', r.includes(d.star) ? r.filter((x) => x !== d.star) : [...r, d.star]); $('#book-list').innerHTML = this.bookList(); return; }
    if (d.game) { const g = store.games().find((x) => x.id === d.game); if (g) { c.archive(); this.close(); c.restore(g); } return; }
    if (d.drop) {
      if (b.classList.contains('sure')) { store.dropGame(d.drop); this.fill(); }
      else { b.classList.add('sure'); b.style.color = 'var(--bad)'; b.setAttribute('aria-label', 'Tap again to delete'); b.title = 'Tap again to delete'; this.toast({ tone: 'warn', title: 'Delete this game?', detail: 'Tap the bin again to confirm.' }); }
      return;
    }
    switch (d.do) {
      case 'undo': void c.undo(); break;
      case 'flip': c.flip(); break;
      case 'sound': c.set('sound', !c.settings.sound); break;
      case 'hud': c.set('hud', !c.settings.hud); if (!c.settings.hud) this.close(); break;
      case 'first': c.stopReplay(); if (c.preview?.playing) await c.togglePreview(); void c.goTo(0); break;
      case 'last': c.stopReplay(); void c.goTo(c.view.game.plies.length); break;
      case 'prev': void c.step(-1); break;
      case 'next': void c.step(1); break;
      case 'replay': void c.toggleReplay(); break;
      case 'review': this.closeModal(); if (c.live) void c.toggleReplay(); break;
      case 'closemodal': this.closeModal(); break;
      case 'hint': void c.hint(); break;
      case 'fromhere': void c.playFromHere(); break;
      case 'keep': void c.endPreview(true); break;
      case 'endpreview': void c.endPreview(false); break;
      case 'close': this.close(); break;
      case 'start': this.close(); c.newGame(this.draft.kind); break;
      case 'resign': this.close(); c.resign(); break;
      case 'savegame': this.toast(c.archive() ? { tone: 'book', title: 'Saved', detail: 'You will find it in the Library.' } : { tone: 'bad', title: 'Not saved', detail: 'This browser is not allowing storage here. Copy the game text instead.' }); this.fill(); break;
      case 'copy': try { await navigator.clipboard.writeText(c.exportText()); this.toast({ tone: 'book', title: 'Copied', detail: 'The game is on your clipboard.' }); } catch { this.modal(`<h2 style="font-size:27px">Copy the game</h2><textarea readonly style="width:100%;height:190px;font-size:16px;background:#0004;border:1px solid var(--line);border-radius:10px;padding:10px">${esc(c.exportText())}</textarea><div class="stack" style="margin-top:12px"><button class="btn" data-do="closemodal">Done</button></div>`); $<HTMLTextAreaElement>('#modal textarea').select(); } break;
      case 'download': try { await this.downloads!.save({ filename: `sovereign.${c.kind === 'chess' ? 'pgn' : 'pdn'}`, data: c.exportText() }); } catch { this.toast({ tone: 'info', title: 'Not downloaded', detail: 'Use Copy instead.' }); } break;
      case 'importshow': this.importing = true; this.fill(); $('#pgn').focus(); break;
      case 'importcancel': this.importing = false; this.fill(); break;
      case 'importgo': if (c.importText($<HTMLTextAreaElement>('#pgn').value)) { this.importing = false; this.close(); } else this.toast({ tone: 'bad', title: 'That could not be read', detail: 'Paste a full PGN game or one FEN position.' }); break;
    }
  }
  private input(t: HTMLInputElement) {
    if (t.type === 'range') this.fillRange(t);
    if (t.id === 'level') { this.c.set('level', +t.value); $('#lv-name').textContent = LEVELS[+t.value].name; $('#lv-elo').textContent = `${LEVELS[+t.value].elo} Elo`; }
    else if (t.id === 'volume') { this.c.set('volume', +t.value); this.c.sound.play('move', 0.7); }
    else if (t.id === 'book-search') { this.query = t.value; $('#book-list').innerHTML = this.bookList(); }
  }
  private key(e: KeyboardEvent) {
    const c = this.c, typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range';
    if (e.key === 'Escape') { if (!$('#modal').hidden) this.closeModal(); else if (this.sheetId) this.close(); else if (c.preview) void c.endPreview(false); else (document.activeElement as HTMLElement)?.blur(); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || !$('#modal').hidden) return;
    if (this.sheetId && !['h', 'm'].includes(e.key.toLowerCase())) return;
    c.sound.unlock();
    const cams: View[] = ['white', 'black', 'broadcast', 'top'];
    const run: Record<string, () => void> = {
      ' ': () => void c.toggleReplay(), ArrowLeft: () => void c.step(-1), ArrowRight: () => void c.step(1), ArrowUp: () => { c.stopReplay(); void c.goTo(0); }, ArrowDown: () => { c.stopReplay(); void c.goTo(c.view.game.plies.length); },
      r: () => c.look(c.homeView()), f: () => c.flip(), u: () => void c.undo(), m: () => c.set('sound', !c.settings.sound), h: () => c.set('hud', !c.settings.hud),
      1: () => c.look(cams[0]), 2: () => c.look(cams[1]), 3: () => c.look(cams[2]), 4: () => c.look(cams[3]),
    };
    const f = run[e.key] ?? run[e.key.toLowerCase()];
    if (f) { e.preventDefault(); f(); }
  }
}

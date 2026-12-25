import { ChessGame, CheckersGame, createGame, other, sameSq, type GameKind, type MoveOption, type Outcome, type PieceType, type Ply, type RulesGame, type Side, type Sq } from '../rules';
import { EngineService, type Evaluation } from '../ai/engine';
import { LEVELS } from '../ai/levels';
import { detect, inBook, type OpeningHit } from '../analysis/openings';
import { findTactics, NAME, type Tactic } from '../analysis/tactics';
import { gradeMove, winChance, type Grade } from '../analysis/grade';
import { Stage, type Quality } from '../scene/stage';
import { SETS, type SetId } from '../scene/sets';
import type { MarkKind } from '../scene/markers';
import type { View } from '../scene/camera';
import { SoundEngine } from '../audio/sound';
import { store, type SavedGame, type Settings } from './store';

export type Tone = 'book' | 'tactic' | 'check' | 'sacrifice' | 'warn' | 'bad' | 'crown' | 'info';
export interface Callout { tone: Tone; title: string; detail: string }
export interface Note { tone: Tone; label: string }

/** A game plus the position being looked at. The main game and the opening preview are both sessions. */
interface Session { game: RulesGame; cursor: number }
export interface Preview extends Session { name: string; eco: string; about: string; playing: boolean; line: string[]; done: boolean }

export interface Hooks {
  render(): void;
  toast(c: Callout): void;
  say(text: string): void;
  choosePromotion(side: Side): Promise<PieceType | null>;
  finished(o: Outcome): void;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const sideName = (kind: GameKind, s: Side) => (kind === 'chess' ? (s === 'w' ? 'White' : 'Black') : s === 'w' ? 'Light' : 'Dark');

export class Controller {
  readonly engine = new EngineService();
  readonly sound = new SoundEngine();
  stage!: Stage;
  settings: Settings = store.settings();
  main: Session = { game: createGame('chess'), cursor: 0 };
  preview: Preview | null = null;
  opponent: 'local' | 'ai' = 'ai';
  level = 2;
  human: Side = 'w';
  /** set when a player resigns */
  resigned: Side | null = null;
  gameId = uid();
  evals: (Evaluation | null)[] = [];
  grades: (Grade | null)[] = [];
  notes: Note[][] = [];
  thinking = false;
  replaying = false;
  flipped = false;
  selected: Sq | null = null;
  private chain: Sq[] = [];
  private turnToken = 0;
  private playToken = 0;
  private busy = false;
  private lastOpening = '';
  private hooks!: Hooks;

  attach(stage: Stage, hooks: Hooks) {
    this.stage = stage; this.hooks = hooks;
    this.sound.voice = SETS.find((s) => s.id === this.settings.set)!.voice;
    this.sound.muted = !this.settings.sound; this.sound.volume = this.settings.volume;
    stage.anim.pace = this.settings.pace;
    this.engine.onStatus = () => hooks.render();
  }
  cue = (kind: 'move' | 'capture' | 'tray' | 'crown' | 'castle', w: number) => this.sound.play(kind, w);

  // ---- what is on the table -------------------------------------------------
  get view(): Session { return this.preview ?? this.main; }
  get game() { return this.view.game; }
  get kind() { return this.main.game.kind; }
  get live() { return this.main.cursor === this.main.game.plies.length; }
  get outcome(): Outcome {
    if (this.resigned) return { over: true, winner: other(this.resigned), reason: 'Resignation' };
    return this.main.game.outcome();
  }
  get humansTurn() { return !this.preview && this.live && !this.outcome.over && (this.opponent === 'local' || this.main.game.turn() === this.human); }
  opening(): OpeningHit | null {
    const { game, cursor } = this.view;
    return detect(game.kind, game.plies, game.kind === 'chess' ? (game as ChessGame).fens : [], cursor);
  }
  evalNow(): Evaluation | null { return this.preview ? null : this.evals[this.main.cursor] ?? null; }

  // ---- marks ----------------------------------------------------------------
  private marks(extra: { sq: Sq; kind: MarkKind }[] = []) {
    const { game, cursor } = this.view, out: { sq: Sq; kind: MarkKind }[] = [];
    const last = game.plies[cursor - 1];
    if (last) out.push({ sq: last.from, kind: 'last' }, { sq: last.to, kind: 'last' });
    const chk = game.checkSquare(cursor);
    if (chk) out.push({ sq: chk, kind: 'check' });
    if (this.selected) {
      out.push({ sq: this.selected, kind: 'select' });
      for (const t of this.targets()) out.push({ sq: t.sq, kind: t.take ? 'take' : 'move' });
    } else if (this.humansTurn && !this.busy && game instanceof CheckersGame && game.mustCapture()) {
      const seen = new Set<string>();
      for (const o of game.options()) { const k = `${o.from.f},${o.from.r}`; if (!seen.has(k)) { seen.add(k); out.push({ sq: o.from, kind: 'must' }); } }
    }
    this.stage.mark([...out, ...extra]);
  }
  private candidates(): MoveOption[] {
    if (!this.selected) return [];
    return this.main.game.options().filter((o) => sameSq(o.from, this.selected) && this.chain.every((s, i) => sameSq(o.path[i + 1], s)));
  }
  /** Squares the selected piece can be sent to; for chains, both the next landing and the final square. */
  private targets(): { sq: Sq; take: boolean }[] {
    const out = new Map<string, { sq: Sq; take: boolean }>();
    for (const o of this.candidates()) for (const s of [o.path[this.chain.length + 1], o.to]) if (s) out.set(`${s.f},${s.r}`, { sq: s, take: o.captures.length > 0 });
    return [...out.values()];
  }
  private select(sq: Sq | null) {
    this.selected = sq; this.chain = [];
    const p = sq && this.main.game.snapshots[this.main.cursor].find((q) => sameSq(q.at, sq));
    this.stage.company.hold(p ? p.id : null); this.stage.wake();
    this.stage.company.clearGhosts();
    this.marks();
  }

  // ---- input ------------------------------------------------------------------
  /** True when this square holds a piece the person may pick up right now. */
  canLift(sq: Sq | null): number | null {
    if (!sq || !this.humansTurn || this.busy || this.thinking) return null;
    const p = this.main.game.snapshots[this.main.cursor].find((q) => sameSq(q.at, sq));
    return p && p.side === this.main.game.turn() ? p.id : null;
  }
  /** Of the pieces under a finger, the one most likely meant: movable first, then the cleanest hit. */
  meant(hits: { piece: { at: Sq | null }; off: number }[], plane: Sq | null): Sq | null {
    const own = hits.filter((h) => this.canLift(h.piece.at) !== null), ops = this.main.game.options();
    const free = own.filter((h) => ops.some((o) => sameSq(o.from, h.piece.at)));
    const best = [...free].sort((a, b) => a.off - b.off)[0];
    if (best) return best.piece.at;
    if (this.canLift(plane) !== null && ops.some((o) => sameSq(o.from, plane))) return plane;
    return own[0]?.piece.at ?? (this.canLift(plane) !== null ? plane : null);
  }
  lift(sq: Sq) {
    if (!this.main.game.options().some((o) => sameSq(o.from, sq))) {
      const g = this.main.game, id = this.canLift(sq);
      if (id !== null) this.stage.company.shake(id);
      this.stage.wake();
      if (g instanceof CheckersGame && g.mustCapture()) this.hooks.toast({ tone: 'info', title: 'A capture is compulsory', detail: 'The marked pieces can jump.' });
      else if (g.checkSquare()) this.hooks.toast({ tone: 'check', title: 'In check', detail: 'Move the king, block, or capture the checking piece.' });
      this.select(null);
      return;
    }
    this.select(sq);
  }
  isTarget(sq: Sq | null) { return !!sq && !!this.selected && this.targets().some((t) => sameSq(t.sq, sq)); }

  async tap(hits: { piece: { at: Sq | null }; off: number }[], plane: Sq | null) {
    if (!this.live && !this.preview) { this.hooks.toast({ tone: 'info', title: 'Looking back', detail: 'Return to the latest move, or play on from here.' }); return; }
    if (!this.humansTurn || this.busy || this.thinking) return;
    // A tall piece can hide the square behind it, so a legal destination under the finger wins.
    for (const s of [plane, ...hits.map((h) => h.piece.at)]) if (this.isTarget(s)) { await this.aim(s!); return; }
    const own = this.meant(hits, plane);
    if (own) { if (sameSq(own, this.selected)) this.select(null); else this.lift(own); return; }
    if (this.selected) this.select(null);
  }
  async aim(sq: Sq): Promise<boolean> {
    const all = this.candidates();
    let hits = all.filter((o) => sameSq(o.to, sq));
    const next = all.filter((o) => sameSq(o.path[this.chain.length + 1], sq));
    if (hits.length !== 1 && next.length && !hits.some((h) => h.promotion)) {
      if (next.length === 1) hits = next;
      else if (next.length > 1 && next.some((o) => o.path.length > this.chain.length + 2)) {
        // several chains share this landing: remember it and ask for the next
        this.chain.push(sq); this.marks(this.chain.map((s) => ({ sq: s, kind: 'focus' as const })));
        const left = this.candidates();
        if (left.length !== 1) return true;
        hits = left;
      }
    }
    if (!hits.length) return false;
    if (hits.length > 1 && hits[0].promotion) {
      const want = await this.hooks.choosePromotion(this.main.game.turn());
      if (!want) { this.select(null); return false; }
      hits = hits.filter((h) => h.promotion === want);
    }
    await this.commit(hits[0].key);
    return true;
  }
  /** Typed entry: SAN for chess, numbers for checkers. */
  async type(text: string): Promise<boolean> {
    if (!this.humansTurn || this.busy || this.thinking) return false;
    return this.commit(text.trim());
  }

  // ---- making moves -------------------------------------------------------------
  private async commit(key: string): Promise<boolean> {
    const s = this.main, ply = s.game.play(key);
    if (!ply) { this.sound.play('illegal'); return false; }
    this.selected = null; this.chain = []; this.busy = true;
    this.stage.company.clearGhosts(); this.stage.marks.clearBeams();
    s.cursor = s.game.plies.length;
    const at = s.cursor, token = ++this.turnToken;
    this.stage.mark([{ sq: ply.from, kind: 'last' }, { sq: ply.to, kind: 'last' }]);
    this.hooks.render(); this.save();
    const lean = this.settings.autocam && this.worthALook(ply, s.game.snapshots[at]);
    if (lean) void this.stage.rig.lean(this.stage.board.pos(ply.to));
    await this.stage.perform(ply, s.game.snapshots[at]);
    if (token !== this.turnToken) return true;
    this.busy = false;
    this.marks();
    this.announce(ply, at);
    this.hooks.say(`${sideName(this.kind, ply.side)}: ${ply.text}`);
    this.hooks.render();
    const over = this.outcome.over;
    void this.appraise(at, true);
    if (over) this.conclude();
    else if (this.opponent === 'ai' && s.game.turn() !== this.human) void this.reply();
    return true;
  }
  private worthALook(p: Ply, after: { id: number; type: PieceType }[]) {
    return !p.mate && (p.captures.length >= 2 || p.captures.some((c) => 'qr'.includes(after.find((x) => x.id === c.id)!.type)));
  }

  private async reply() {
    const token = this.turnToken, s = this.main;
    this.thinking = true; this.hooks.render();
    const started = performance.now();
    const key = await this.engine.bestMove(this.kind, s.game.position(), this.level);
    // a brief pause keeps the easy levels from answering before the piece has settled
    const rest = 420 - (performance.now() - started);
    if (rest > 0) await pause(rest);
    if (token !== this.turnToken) { return; }
    this.thinking = false;
    if (this.preview || !this.live) { this.pendingReply = key; this.hooks.render(); return; }
    if (key) await this.commit(key); else this.hooks.render();
  }
  /** a reply computed while the person was looking at something else */
  private pendingReply: string | null = null;
  private resume() {
    if (this.preview || !this.live || this.outcome.over || this.opponent !== 'ai' || this.main.game.turn() === this.human) return;
    const k = this.pendingReply; this.pendingReply = null;
    if (k) void this.commit(k); else if (!this.thinking) void this.reply();
  }

  private conclude() {
    const o = this.outcome, { game } = this.main;
    this.sound.play('end');
    if (o.reason === 'Checkmate') {
      const k = game.snapshots[game.plies.length].find((p) => p.type === 'k' && p.side !== o.winner)!;
      this.stage.company.topple(k.id); this.stage.wake();
      if (this.settings.autocam) void this.stage.rig.finale(this.stage.board.pos(k.at!));
    }
    this.save();
    setTimeout(() => this.hooks.finished(o), o.reason === 'Checkmate' ? 2300 : 700);
  }

  // ---- commentary ------------------------------------------------------------------
  private announce(ply: Ply, at: number) {
    const g = this.main.game, out: Callout[] = [], notes: Note[] = [];
    let beams: Tactic | null = null;
    if (ply.mate) notes.push({ tone: 'check', label: 'Checkmate' });
    else if (ply.check) { this.sound.play('check'); }
    const hit = this.opening();
    if (hit && hit.ply === at && hit.name !== this.lastOpening) {
      this.lastOpening = hit.name;
      const gambit = /Gambit/.test(hit.name) && !/Declined/.test(hit.name);
      out.push({ tone: gambit ? 'sacrifice' : 'book', title: gambit && !/Accepted/.test(hit.name) ? 'Gambit offered' : 'Opening book', detail: hit.eco ? `${hit.eco} · ${hit.name}` : hit.name });
      notes.push({ tone: 'book', label: hit.name });
    } else if (g instanceof ChessGame && at > 2 && at < 34 && inBook(g.fens[at - 1]) && !inBook(g.fens[at])) {
      out.push({ tone: 'info', title: 'Out of book', detail: `${ply.text} leaves known theory.` });
    }
    if (g instanceof ChessGame) {
      const t = findTactics(g.fens[at - 1], g.fens[at], ply);
      const lead = t.find((x) => x.kind !== 'sacrifice');
      if (lead) { out.push({ tone: 'tactic', title: lead.title, detail: lead.detail }); notes.push({ tone: 'tactic', label: lead.title }); beams = lead; }
      const sac = t.find((x) => x.kind === 'sacrifice');
      // With evaluation on, wait and see whether it was sound before praising it.
      if (sac) { this.offers.set(at, sac); if (!this.settings.evaluation && (ply.check || ply.captures.length)) { out.push({ tone: 'sacrifice', title: sac.title, detail: sac.detail }); notes.push({ tone: 'sacrifice', label: 'Sacrifice' }); } }
      if (ply.check && !ply.mate && !lead) out.push({ tone: 'check', title: 'Check', detail: `${ply.text} attacks the king.` });
      if (ply.promoted) { out.push({ tone: 'crown', title: 'Promotion', detail: `The pawn becomes a ${NAME[ply.promoted]}.` }); notes.push({ tone: 'crown', label: 'Promotion' }); }
    } else {
      const n = ply.captures.length;
      if (n >= 2) { const w = ['', '', 'Double jump', 'Triple jump', 'Quadruple jump'][n] ?? `${n}-piece jump`; out.push({ tone: 'tactic', title: w, detail: `${ply.text} takes ${n} in one turn.` }); notes.push({ tone: 'tactic', label: w }); }
      if (ply.promoted) { out.push({ tone: 'crown', title: 'Crowned king', detail: `A ${ply.side === 'w' ? 'light' : 'dark'} man reaches the far row${g.kind === 'international' ? ' and may now fly' : ''}.` }); notes.push({ tone: 'crown', label: 'Crowned' }); }
    }
    this.notes[at] = notes;
    if (!this.settings.callouts) return;
    out.slice(0, 2).forEach((c) => this.hooks.toast(c));
    if (beams) { this.stage.marks.beam(beams.from, beams.targets, beams.kind === 'discovered' || beams.kind === 'double' ? 'red' : 'gold'); this.stage.wake(); }
  }
  private offers = new Map<number, Tactic>();

  /** Evaluates the position after ply `at` and, when it has just been played, grades the move. */
  private async appraise(at: number, fresh = false) {
    if (!this.settings.evaluation) return;
    const { game } = this.main, id = this.gameId;
    const still = () => id === this.gameId && game === this.main.game && at <= game.plies.length;
    const o = at === game.plies.length ? game.outcome() : { over: false };
    if (at > 0 && this.evals[at - 1] === undefined) this.evals[at - 1] = await this.engine.evaluate(game.kind, game.position(at - 1), () => !still());
    if (!still()) return;
    if (o.over) { const w = (o as Outcome).winner; this.evals[at] = { cp: w === 'w' ? 30000 : w === 'b' ? -30000 : 0, mate: w ? (w === 'w' ? 1 : -1) : undefined, best: null, pv: [], depth: 0 }; }
    else this.evals[at] ??= await this.engine.evaluate(game.kind, game.position(at), () => !still());
    if (!still()) return;
    const a = this.evals[at - 1], b = this.evals[at], ply = game.plies[at - 1];
    if (a && b && ply && this.grades[at] === undefined) {
      const g = gradeMove(a, b, ply.side, ply.key);
      this.grades[at] = g.grade;
      if (fresh) this.verdict(at, ply, g.grade, a, b);
      this.save();
    }
    this.hooks.render();
  }
  private verdict(at: number, ply: Ply, grade: Grade, before: Evaluation, after: Evaluation) {
    const add = (n: Note) => (this.notes[at] = [...(this.notes[at] ?? []), n]);
    const sac = this.offers.get(at);
    if (sac && grade !== 'blunder' && grade !== 'mistake' && !ply.mate) {
      add({ tone: 'sacrifice', label: 'Sacrifice' });
      if (this.settings.callouts) this.hooks.toast({ tone: 'sacrifice', title: grade === 'best' ? 'Sound sacrifice' : 'Sacrifice', detail: sac.detail });
      return;
    }
    if (grade !== 'blunder' && grade !== 'mistake' && grade !== 'inaccuracy') return;
    add({ tone: grade === 'blunder' ? 'bad' : 'warn', label: grade[0].toUpperCase() + grade.slice(1) });
    // Coaching is for people; the engine's own slips are only marked in the list.
    if (!this.settings.callouts || (this.opponent === 'ai' && ply.side !== this.human)) return;
    const best = before.best ? this.spell(at - 1, before.best) : null, mine = ply.side === 'w' ? 1 : -1;
    const was = winChance(before) * mine + (mine < 0 ? 1 : 0);
    const cost = after.mate !== undefined && after.mate * mine < 0
      ? this.main.game.kind === 'chess' ? `allows mate in ${Math.abs(after.mate)}` : 'gives a lost position'
      : was > 0.6 ? 'lets the advantage slip' : was > 0.4 ? 'hands over the advantage' : 'makes a hard position harder';
    this.hooks.toast({ tone: grade === 'blunder' ? 'bad' : 'warn', title: { blunder: 'Blunder', mistake: 'Mistake', inaccuracy: 'Inaccuracy' }[grade], detail: `${ply.text} ${cost}.${best ? ` ${best} was stronger.` : ''}` });
  }
  /** Engine move to the notation a person reads */
  spell(at: number, key: string): string {
    if (this.main.game.kind !== 'chess') return key;
    return new ChessGame(this.main.game.position(at)).play(key)?.text ?? key;
  }

  async hint() {
    if (!this.humansTurn || this.busy || this.thinking) return;
    const g = this.main.game, at = this.main.cursor;
    const e = await this.engine.evaluate(g.kind, g.position());
    if (!e?.best || at !== this.main.cursor || !this.live) return;
    const o = g.options().find((x) => x.key === e.best); if (!o) return;
    this.select(null);
    const p = g.snapshots[at].find((q) => sameSq(q.at, o.from))!;
    this.stage.company.ghost([{ id: p.id, to: o.to }]);
    this.marks([{ sq: o.from, kind: 'hint' }, { sq: o.to, kind: 'hint' }]);
    this.hooks.toast({ tone: 'info', title: 'A strong move', detail: `${this.spell(at, e.best)}: tap the piece to play it yourself.` });
  }

  // ---- moving through time ------------------------------------------------------------
  async goTo(i: number, instant = false) {
    const s = this.view, n = Math.max(0, Math.min(s.game.plies.length, i)), from = s.cursor;
    if (n === from) return;
    this.selected = null; this.chain = []; this.stage.company.clearGhosts(); this.stage.marks.clearBeams();
    if (!this.preview && this.busy) { this.turnToken++; this.busy = false; }
    s.cursor = n;
    this.marks(); this.hooks.render();
    if (!this.preview) void this.appraise(n);
    if (instant) this.stage.place(s.game.snapshots[n]);
    else if (n === from + 1) await this.stage.perform(s.game.plies[from], s.game.snapshots[n]);
    else await this.stage.moveTo(s.game.snapshots[n]);
    if (!this.preview && this.live) this.resume();
  }
  step(d: number) { this.stopReplay(); if (this.preview) { this.preview.playing = false; this.playToken++; } return this.goTo(this.view.cursor + d); }

  async toggleReplay() {
    if (this.preview) return this.togglePreview();
    if (this.replaying) return this.stopReplay();
    const n = this.main.game.plies.length;
    if (!n) return;
    this.replaying = true; const token = ++this.playToken;
    this.hooks.render();
    if (this.main.cursor === n) await this.goTo(0);
    while (token === this.playToken && this.main.cursor < this.main.game.plies.length) {
      await pause(420); if (token !== this.playToken) return;
      await this.goTo(this.main.cursor + 1);
    }
    if (token === this.playToken) this.stopReplay();
  }
  stopReplay() { if (!this.replaying) return; this.replaying = false; this.playToken++; this.hooks.render(); }

  async undo() {
    if (this.preview) return;
    this.stopReplay();
    const s = this.main;
    if (!s.game.plies.length) return;
    this.turnToken++; this.thinking = false; this.busy = false; this.resigned = null; this.pendingReply = null;
    this.stage.rig.settleDown();
    s.game.undo();
    if (this.opponent === 'ai' && s.game.turn() !== this.human && s.game.plies.length) s.game.undo();
    await this.afterCut();
  }
  /** Drops everything after the position on screen and plays on from there. */
  async playFromHere() {
    if (this.preview || this.live) return;
    this.stopReplay(); this.turnToken++; this.thinking = false; this.busy = false; this.resigned = null; this.pendingReply = null;
    while (this.main.game.plies.length > this.main.cursor) this.main.game.undo();
    await this.afterCut();
  }
  private async afterCut() {
    const s = this.main, n = s.game.plies.length;
    s.cursor = n; this.selected = null; this.chain = [];
    this.evals.length = Math.min(this.evals.length, n + 1); this.grades.length = Math.min(this.grades.length, n + 1); this.notes.length = Math.min(this.notes.length, n + 1);
    this.offers.clear(); this.stage.company.clearGhosts(); this.stage.marks.clearBeams();
    this.lastOpening = this.opening()?.name ?? '';
    this.marks(); this.hooks.render(); this.save(); void this.appraise(n);
    await this.stage.moveTo(s.game.snapshots[n]);
    this.marks(); this.resume();
  }

  // ---- starting and restoring ------------------------------------------------------------
  private install(game: RulesGame, o: { opponent: 'local' | 'ai'; level: number; human: Side; id?: string }) {
    this.stopReplay(); this.turnToken++; this.playToken++;
    this.preview = null; this.thinking = this.busy = false; this.resigned = null; this.pendingReply = null;
    this.selected = null; this.chain = []; this.evals = []; this.grades = []; this.notes = []; this.offers.clear();
    this.opponent = o.opponent; this.level = o.level; this.human = o.human; this.gameId = o.id ?? uid();
    const kindChanged = game.size !== this.stage.board.n || (game.kind !== 'chess') !== this.numbered;
    this.main = { game, cursor: game.plies.length };
    if (kindChanged) { this.numbered = game.kind !== 'chess'; this.stage.mountBoard(game.size, this.numbered); }
    this.lastOpening = this.opening()?.name ?? '';
    this.stage.rig.settleDown();
    this.stage.place(game.snapshots[this.main.cursor]);
    this.flipped = this.opponent === 'ai' && this.human === 'b';
    this.stage.rig.flipped = this.flipped;
    this.marks(); this.hooks.render();
    if (game.kind === 'chess' && (this.opponent === 'ai' || this.settings.evaluation)) void this.engine.startChess();
    void this.appraise(this.main.cursor);
  }
  numbered = false;

  newGame(kind: GameKind, opponent = this.settings.opponent, level = this.settings.level, play = this.settings.play) {
    this.archive();
    const human: Side = play === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : play;
    this.install(createGame(kind), { opponent, level, human });
    void this.stage.view(this.homeView(), 1100);
    this.save(); this.resume();
  }
  homeView(): View {
    const v = this.stage.rig.view;
    if (v === 'white' || v === 'black') return this.flipped ? 'black' : 'white';
    return v;
  }
  restore(g: SavedGame): boolean {
    let game: RulesGame;
    try { game = createGame(g.kind, g.start); } catch { return false; }
    for (const m of g.moves) if (!game.play(m)) break;
    this.install(game, { opponent: g.opponent, level: g.level, human: g.human, id: g.id });
    this.stage.rig.snap(this.homeView());
    this.resume();
    return true;
  }
  /** PGN or FEN for chess. */
  importText(text: string): boolean {
    const g = ChessGame.fromText(text);
    if (!g) return false;
    this.archive();
    this.install(g, { opponent: 'local', level: this.level, human: 'w' });
    this.stage.rig.snap(this.homeView()); this.save();
    return true;
  }

  record(): SavedGame {
    const g = this.main.game, o = this.outcome, hit = detect(g.kind, g.plies, g.kind === 'chess' ? (g as ChessGame).fens : [], g.plies.length);
    const start = g.kind === 'chess' ? (g as ChessGame).fens[0] : g.position(0);
    const standard = createGame(g.kind).position(0) === start;
    return {
      id: this.gameId, kind: g.kind, moves: g.plies.map((p) => p.key), start: standard ? undefined : start, opponent: this.opponent, level: this.level, human: this.human, at: Date.now(),
      result: !o.over ? '*' : !o.winner ? '1/2-1/2' : o.winner === 'w' ? '1-0' : '0-1',
      title: hit?.name ?? (g.kind === 'chess' ? 'Chess' : g.kind === 'american' ? 'American checkers' : 'International draughts'),
    };
  }
  private save() { store.saveCurrent(this.record()); }
  /** Keeps any game worth keeping. Returns false if storage is unavailable. */
  archive(): boolean { return this.main.game.plies.length < 2 ? true : store.saveGame(this.record()); }
  exportText(): string {
    const r = this.record(), ai = `Sovereign (${LEVELS[this.level].name})`, d = new Date();
    const who = (s: Side) => (this.opponent === 'local' ? sideName(this.kind, s) : s === this.human ? 'You' : ai);
    const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    return this.main.game.exportText({ Event: 'Sovereign', Site: 'Private parlour', Date: date, White: who('w'), Black: who('b'), Result: r.result });
  }
  resign() {
    if (this.preview || this.outcome.over || !this.main.game.plies.length) return;
    this.turnToken++; this.thinking = false; this.busy = false;
    this.resigned = this.opponent === 'ai' ? this.human : this.main.game.turn();
    if (!this.live) void this.goTo(this.main.game.plies.length);
    this.select(null); this.conclude(); this.hooks.render();
  }

  // ---- opening preview ------------------------------------------------------------------------
  async startPreview(o: { name: string; eco: string; moves: string; about: string }) {
    this.stopReplay(); this.playToken++;
    if (this.busy) { this.turnToken++; this.busy = false; }
    this.selected = null; this.chain = [];
    const kind = this.kind === 'international' ? 'american' : this.kind;
    this.preview = { name: o.name, eco: o.eco, about: o.about, line: o.moves.split(' ').slice(0, 16), game: createGame(kind), cursor: 0, playing: true, done: false };
    this.stage.rig.settleDown(); this.stage.marks.clearBeams();
    this.marks(); this.hooks.render();
    await this.stage.moveTo(this.preview.game.snapshots[0], 600);
    void this.runPreview();
  }
  private async runPreview() {
    const p = this.preview; if (!p) return;
    p.playing = true; p.done = false; const token = ++this.playToken;
    const on = () => token === this.playToken && this.preview === p;
    this.hooks.render();
    while (on() && p.cursor < p.line.length) {
      await pause(360); if (!on()) return;
      if (p.cursor === p.game.plies.length && !p.game.play(p.line[p.cursor])) break;
      const ply = p.game.plies[p.cursor];
      this.stage.company.ghost([{ id: ply.pieceId, to: ply.to }, ...(ply.escort ? [{ id: ply.escort.id, to: ply.escort.to }] : [])]);
      this.marks([{ sq: ply.to, kind: 'focus' }]);
      await pause(620); if (!on()) { this.stage.company.clearGhosts(); return; }
      this.stage.company.clearGhosts();
      p.cursor++; this.marks(); this.hooks.render();
      await this.stage.perform(ply, p.game.snapshots[p.cursor]);
    }
    if (on()) { p.playing = false; p.done = p.cursor >= p.line.length; this.hooks.render(); }
  }
  async togglePreview() {
    const p = this.preview; if (!p) return;
    if (p.playing) { p.playing = false; this.playToken++; this.stage.company.clearGhosts(); this.marks(); this.hooks.render(); return; }
    if (p.cursor >= p.line.length) await this.goTo(0);
    void this.runPreview();
  }
  async endPreview(keep: boolean) {
    const p = this.preview; if (!p) return;
    this.playToken++; this.stage.company.clearGhosts();
    if (keep) {
      const kind = p.game.kind, moves = p.game.plies.slice(0, p.cursor).map((m) => m.key);
      this.preview = null; this.archive();
      const g = createGame(kind); for (const m of moves) g.play(m);
      this.install(g, { opponent: this.settings.opponent, level: this.settings.level, human: this.settings.play === 'random' ? 'w' : this.settings.play });
      void this.stage.view(this.homeView()); this.save(); this.resume();
      return;
    }
    this.preview = null; this.marks(); this.hooks.render();
    await this.stage.moveTo(this.main.game.snapshots[this.main.cursor], 600);
    this.marks(); this.resume();
  }

  // ---- room ---------------------------------------------------------------------------------------
  set<K extends keyof Settings>(k: K, v: Settings[K]) {
    this.settings[k] = v; store.saveSettings(this.settings);
    switch (k) {
      case 'set': this.stage.setSet(v as SetId); this.sound.voice = SETS.find((s) => s.id === v)!.voice; break;
      case 'sound': this.sound.muted = !v; break;
      case 'volume': this.sound.volume = v as number; break;
      case 'dof': this.stage.setDof(v as boolean); break;
      case 'coords': this.stage.setCoords(v as boolean); break;
      case 'pace': this.stage.anim.pace = v as number; break;
      case 'quality': this.stage.setQuality(resolveQuality(v as Settings['quality'])); break;
      case 'evaluation': if (v) void this.appraise(this.main.cursor); break;
    }
    this.hooks.render();
  }
  flip() {
    this.flipped = !this.flipped; this.stage.rig.flipped = this.flipped;
    const v = this.stage.rig.view;
    void this.stage.view(v === 'white' ? 'black' : v === 'black' ? 'white' : v);
    this.hooks.render();
  }
  look(v: View) {
    if (v === 'white' || v === 'black') this.flipped = v === 'black';
    this.stage.rig.flipped = this.flipped;
    void this.stage.view(v); this.hooks.render();
  }
}

export function resolveQuality(q: Settings['quality']): Quality {
  if (q !== 'auto') return q;
  const small = Math.min(screen.width, screen.height) < 820 && matchMedia('(pointer:coarse)').matches;
  return small || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'balanced' : 'high';
}

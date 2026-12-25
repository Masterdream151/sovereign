import '@fontsource/marcellus/latin-400.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './ui/style.css';
import { Controller, resolveQuality } from './app/controller';
import { store } from './app/store';
import { Stage } from './scene/stage';
import type { Insets } from './scene/camera';
import type { Sq } from './rules/types';
import { UI } from './ui/ui';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const veil = $('#veil'), veilText = $('#veil span');
const progress = async (p: number, text?: string) => { veil.style.setProperty('--p', String(p)); if (text) veilText.textContent = text; await new Promise((r) => setTimeout(r, 30)); };

function insets(): Insets {
  const w = innerWidth, bar = $('#bar').getBoundingClientRect(), rail = $('#rail').getBoundingClientRect(), min = document.body.classList.contains('min');
  const top = bar.bottom + 6;
  if (min) return { top, right: 0, bottom: 0, left: 0 };
  const side = rail.width < w * 0.6 && rail.height > innerHeight * 0.5;
  if (side) return { top, right: w - rail.left, bottom: 0, left: 0 };
  // an opened dock covers the board for a moment; it should not make the camera back away
  if (!$('#rail').classList.contains('open') || !dock) dock = innerHeight - rail.top;
  return { top, right: 0, bottom: dock, left: 0 };
}
let dock = 0;

async function boot() {
  await progress(0.15);
  await Promise.race([Promise.all([document.fonts.load('400 40px Marcellus', 'abc123'), document.fonts.load('400 16px "Instrument Sans Variable"')]), new Promise((r) => setTimeout(r, 2500))]);
  await progress(0.35, 'Polishing the wood and stone');

  const c = new Controller(), s = c.settings, ui = new UI(c);
  const canvas = $<HTMLCanvasElement>('#room');
  let stage: Stage;
  try {
    stage = new Stage(canvas, { set: s.set, quality: resolveQuality(s.quality), dof: s.dof, coords: s.coords, n: 8, numbered: false, cue: c.cue });
  } catch (e) {
    console.error(e);
    veil.querySelector('i')!.remove();
    veilText.textContent = 'This room needs 3D graphics (WebGL 2), which this browser is not providing. Try another browser, or turn on hardware acceleration.';
    return;
  }
  c.attach(stage, {
    render: () => ui.render(), toast: (t) => ui.toast(t), say: (t) => ui.say(t),
    choosePromotion: (side) => ui.choosePromotion(side), finished: (o) => ui.finished(o),
  });
  await progress(0.75, 'Lighting the gallery');

  // ---- layout ----
  let seen = '';
  const fit = () => {
    const i = insets(), key = [innerWidth, innerHeight, devicePixelRatio, Math.round(i.top), Math.round(i.right), Math.round(i.bottom)].join();
    if (key === seen) return;
    const first = !seen; seen = key;
    document.documentElement.style.setProperty('--shift', `${i.right / 2}px`);
    if (first || !stage) stage.resize(innerWidth, innerHeight, i); else pending = i;
  };
  let pending: Insets | null = null;
  setInterval(() => { if (pending) { const i = pending; pending = null; stage.resize(innerWidth, innerHeight, i); } }, 120);
  ui.onLayout = () => requestAnimationFrame(fit);
  addEventListener('resize', fit);
  new ResizeObserver(fit).observe($('#rail'));
  $('#rail').addEventListener('transitionend', fit);
  document.body.classList.toggle('plain', resolveQuality(s.quality) === 'light');

  const last = store.current();
  if (!last || !c.restore(last)) c.newGame('chess');
  ui.render();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  fit(); stage.rig.snap();

  // ---- hands on the board ----
  let down: { x: number; y: number; t: number; id: number; lift: number | null; from: Sq | null; dragging: boolean; hits: ReturnType<Stage['probe']>['hits']; plane: Sq | null } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    c.sound.unlock();
    if (down || e.button > 0) return;
    const p = stage.probe(e.clientX, e.clientY);
    const wasTarget = c.isTarget(p.sq) || p.hits.some((h) => c.isTarget(h.piece.at));
    const from = wasTarget ? null : c.meant(p.hits, p.sq), lift = from ? c.canLift(from) : null;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, lift, from, dragging: false, hits: p.hits, plane: p.sq };
    if (lift !== null) { stage.rig.ctl.enabled = false; canvas.setPointerCapture(e.pointerId); }
  }, { capture: true });
  canvas.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) { if (e.pointerType === 'mouse' && !e.buttons) hover(e); return; }
    if (down.lift === null) return;
    if (!down.dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > (e.pointerType === 'mouse' ? 6 : 11)) {
      c.lift(down.from!);
      if (!c.selected) { down.lift = null; return; }
      down.dragging = true; canvas.style.cursor = 'grabbing';
    }
    if (down.dragging) { const v = stage.planeAt(e.clientX, e.clientY); if (v) { stage.company.drag(down.lift, v.x, v.z); stage.wake(); } }
  });
  const up = async (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; stage.rig.ctl.enabled = true; canvas.style.cursor = '';
    if (d.dragging) {
      const v = stage.planeAt(e.clientX, e.clientY), sq = v && e.type !== 'pointercancel' ? stage.board.at(v.x, v.z) : null;
      if (!sq || !c.isTarget(sq) || !(await c.aim(sq))) { stage.company.release(d.lift!); stage.wake(); }
      return;
    }
    if (e.type === 'pointercancel' || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || performance.now() - d.t > 700) return;
    if (matchMedia('(max-width:979px)').matches && $('#sheet').hidden === false) { ui.close(); return; }
    void c.tap(d.hits, d.plane);
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  let hoverAt = 0;
  const hover = (e: PointerEvent) => {
    if (performance.now() - hoverAt < 40) return; hoverAt = performance.now();
    const p = stage.probe(e.clientX, e.clientY);
    canvas.style.cursor = c.isTarget(p.sq) || p.hits.some((h) => c.isTarget(h.piece.at)) || c.meant(p.hits, p.sq) ? 'pointer' : 'grab';
  };

  // ---- steadier picture on slower devices ----
  if (s.quality === 'auto') {
    const spans: number[] = []; let prev = 0, tier = resolveQuality('auto');
    const watch = (t: number) => {
      requestAnimationFrame(watch);
      if (prev && stage.anim.busy && !document.hidden && c.settings.quality === 'auto') spans.push(t - prev);
      prev = t;
      if (spans.length < 70) return;
      const mid = spans.sort((a, b) => a - b)[35]; spans.length = 0;
      if (mid > 38 && tier !== 'light') { tier = tier === 'high' ? 'balanced' : 'light'; stage.setQuality(tier); document.body.classList.toggle('plain', tier === 'light'); }
    };
    requestAnimationFrame(watch);
  }

  await progress(1, 'Your table is ready');
  veil.classList.add('gone');
  document.documentElement.dataset.ready = '1';
  (window as any).sovereign = { c, stage, ui };
  const claude = (window as any).claude;
  if (claude?.use) claude.use('downloads').then((d: any) => { ui.downloads = d; }, () => undefined);
}
void boot();

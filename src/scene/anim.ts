/** A tiny tween scheduler. Everything that moves in the room goes through here. */
export type Ease = (t: number) => number;
export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  soft: (t: number) => t * t * (3 - 2 * t),
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const step = (a: number, b: number, t: number) => ease.soft(Math.min(1, Math.max(0, (t - a) / (b - a))));

interface Job { at: number; delay: number; dur: number; run: (t: number) => void; done: () => void; tag?: string }

export class Animator {
  private jobs: Job[] = [];
  /** 1 = normal; lower is quicker */
  pace = 1;
  get busy() { return this.jobs.length > 0; }

  tween(ms: number, run: (t: number) => void, o: { delay?: number; ease?: Ease; tag?: string; fixed?: boolean } = {}): Promise<void> {
    const k = o.fixed ? 1 : this.pace, e = o.ease ?? ease.linear;
    return new Promise((done) => this.jobs.push({ at: 0, delay: (o.delay ?? 0) * k, dur: Math.max(1, ms * k), run: (t) => run(e(t)), done, tag: o.tag }));
  }
  wait(ms: number, tag?: string) { return this.tween(ms, () => undefined, { tag }); }

  tick(dt: number) {
    const live = this.jobs;
    this.jobs = [];
    const keep: Job[] = [];
    for (const j of live) {
      j.at += dt;
      const t = (j.at - j.delay) / j.dur;
      if (t >= 1) { j.run(1); j.done(); } else { if (t >= 0) j.run(t); keep.push(j); }
    }
    this.jobs = keep.concat(this.jobs);
  }
  /** Drops tweens with this tag without finishing them. */
  cancel(tag: string) {
    const gone = this.jobs.filter((j) => j.tag === tag);
    this.jobs = this.jobs.filter((j) => j.tag !== tag);
    gone.forEach((j) => j.done());
  }
}

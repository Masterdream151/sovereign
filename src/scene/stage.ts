import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { PieceState, Ply, Snapshot, Sq } from '../rules/types';
import { Animator } from './anim';
import { BoardModel, TABLE_Y, Trays } from './board';
import { CameraRig, type Insets, type View } from './camera';
import { Company, type Cue } from './actors';
import { Markers, type MarkKind } from './markers';
import { SETS, buildSet, disposeSet, type SetId, type SetMaterials } from './sets';
import { TextureStudio } from './textures';
import { turn, Profile } from './geometry';

export type Quality = 'high' | 'balanced' | 'light';
export interface StageOptions { set: SetId; quality: Quality; dof: boolean; coords: boolean; n: number; numbered: boolean; cue: Cue }

const FLOOR_Y = -13;

/** Owns the renderer and the room. The app hands it snapshots and plies; it never decides anything about the game. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly anim = new Animator();
  readonly rig: CameraRig;
  private scene = new THREE.Scene();
  private studio: TextureStudio;
  private key: THREE.SpotLight; private rim: THREE.DirectionalLight; private fill: THREE.HemisphereLight;
  private mats!: SetMaterials;
  board!: BoardModel; trays!: Trays; company!: Company; marks!: Markers;
  private table: THREE.Mesh; private floor: THREE.Mesh; private wall: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private composer: EffectComposer | null = null; private bloom!: UnrealBloomPass; private bokeh!: BokehPass;
  private envs = new Map<SetId, THREE.Texture>();
  private awake = 4;
  private last = 0;
  private lost = false;
  private size = { w: 1, h: 1 };
  /** set by tests to drive the clock by hand */
  manual = false;
  frames = 0;

  constructor(readonly canvas: HTMLCanvasElement, private o: StageOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.06;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.transmissionResolutionScale = o.quality === 'high' ? 0.75 : 0.5;
    this.studio = new TextureStudio(r, o.quality === 'light' ? 0.5 : 1);
    this.rig = new CameraRig(canvas, this.anim);
    this.rig.onWake = () => this.wake();
    this.scene.background = new THREE.Color('#070504');

    this.key = new THREE.SpotLight('#fff', 1, 0, 0.44, 0.75, 2);
    this.key.position.set(-8.5, 19, 7.5); this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(o.quality === 'high' ? 2048 : 1024);
    this.key.shadow.camera.near = 10; this.key.shadow.camera.far = 40; this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.018;
    this.rim = new THREE.DirectionalLight('#c9d6ee', 0.2); this.rim.position.set(7, 7, -11);
    this.fill = new THREE.HemisphereLight('#ffe7c9', '#1a100a', 0.16);
    this.scene.add(this.key, this.key.target, this.rim, this.fill);

    const top = turn(new Profile(0, TABLE_Y - 1.1).to(12.6, TABLE_Y - 1.1).to(13.1, TABLE_Y - 0.92).to(13.2, TABLE_Y - 0.6).to(13.55, TABLE_Y - 0.5).sweep(13.75, TABLE_Y - 0.25, 13.5, TABLE_Y - 0.06, 8).to(13.4, TABLE_Y - 0.02).to(13.2, TABLE_Y).to(0, TABLE_Y).eased(0.03), 96);
    const p = top.getAttribute('position'), uv = top.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.06 + 0.5, p.getZ(i) * 0.06 + 0.5);
    this.table = new THREE.Mesh(top); this.table.receiveShadow = true;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(92, 92).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.studio.paint('floor', 2048, 2048) }));
    this.floor.position.y = FLOOR_Y;
    // twelve-sided room; the wall painting wraps it once
    const w = new THREE.CylinderGeometry(44, 44, 31, 48, 1, true); w.scale(-1, 1, 1);
    this.wall = new THREE.Mesh(w, new THREE.MeshBasicMaterial());
    this.wall.position.y = FLOOR_Y + 15.5;
    this.scene.add(this.table, this.floor, this.wall);

    this.mountSet(o.set);
    this.mountBoard(o.n, o.numbered);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    requestAnimationFrame(this.loop);
  }

  // ---- composition -------------------------------------------------------
  private environment(id: SetId): THREE.Texture {
    const hit = this.envs.get(id);
    if (hit) return hit;
    const s = new THREE.Scene(), warm = id === 'marble' ? '#ffe9cf' : id === 'glass' ? '#ffe6c0' : '#ffd9a8';
    const room = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), new THREE.MeshBasicMaterial({ color: id === 'marble' ? '#16181a' : '#150d08', side: THREE.BackSide }));
    room.position.y = 3; s.add(room);
    const panel = (x: number, y: number, z: number, w: number, h: number, c: string, k: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
    };
    panel(-6, 8.5, 4, 7, 4, warm, 6.6);          // main soft box
    panel(5, 9, 1, 3, 5, '#fff4e4', 3.6);
    panel(9.5, 4, -6, 1.1, 7, '#cfe0ff', 5);   // tall window
    panel(6.6, 4, -9.4, 1.1, 7, '#cfe0ff', 4);
    panel(-10.5, 3.2, -3, 0.8, 5, warm, 6);
    for (const [x, z] of [[-6, -11], [0, -11.4], [-11, 6], [11, 5], [4, 11.4], [-4, 11.4]]) panel(x, 3.4, z, 2.2, 0.5, '#ffc987', 9); // picture lamps
    panel(0, -3.6, 0, 20, 20, id === 'marble' ? '#2a2b2c' : '#3a2415', 0.5);
    const g = new THREE.PMREMGenerator(this.renderer), t = g.fromScene(s, 0.025).texture;
    g.dispose(); s.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); });
    this.envs.set(id, t);
    return t;
  }

  private mountSet(id: SetId) {
    const old = this.mats;
    this.o.set = id;
    this.mats = buildSet(id, this.studio, this.o.quality !== 'light');
    if (this.o.quality === 'light') for (const m of [this.mats.piece.w, this.mats.piece.b]) if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.82; m.roughness = 0.14; }
    this.scene.environment = this.environment(id); this.scene.environmentIntensity = this.mats.env;
    this.table.material = this.mats.table;
    (this.floor.material as THREE.MeshBasicMaterial).color.set(this.mats.floor);
    this.wall.material.map = this.studio.paint('wall', 4096, 1024, 2, this.mats.wall); this.wall.material.needsUpdate = true;
    this.key.color.set(this.mats.key.color); this.key.intensity = 2150 * this.mats.key.power;
    if (this.company) {
      this.company.mats = this.mats; this.company.style = SETS.find((s) => s.id === id)!.style; this.company.redress();
      this.board.build(this.mats, this.o.coords); this.trays.build(this.mats, this.trays.tall);
    }
    if (old) disposeSet(old);
    this.wake(6);
  }

  mountBoard(n: number, numbered: boolean) {
    this.o.n = n; this.o.numbered = numbered;
    if (this.board) { this.company.dispose(); this.marks.reset(); this.board.clear(); this.trays.clear(); this.scene.remove(this.board.group, this.trays.group, this.company.group, this.company.blobs, this.company.ghosts, this.marks.group); }
    this.board = new BoardModel(n, numbered); this.trays = new Trays(this.board);
    this.board.build(this.mats, this.o.coords);
    this.trays.build(this.mats, this.tall());
    this.company = new Company(this.anim, this.board, this.trays, this.mats, SETS.find((s) => s.id === this.o.set)!.style, this.o.quality === 'high' ? 64 : 44, this.o.cue);
    this.marks = new Markers(this.anim, this.board); this.marks.gain = this.composer ? 0.72 : 0.42;
    this.scene.add(this.board.group, this.trays.group, this.company.group, this.company.blobs, this.company.ghosts, this.marks.group);
    this.extent();
    this.wake(6);
  }
  /** Trays go wherever they leave the board larger. */
  private tall() {
    if (!this.trays) return false;
    this.extent(false); const side = this.rig.measure();
    this.extent(true); const ends = this.rig.measure();
    return ends < side;
  }
  private extent(t = this.trays.tall) {
    const o = this.board.outer, reach = this.trays.reach;
    this.rig.extent = { x: o, z: o, h: this.o.numbered ? 0.4 : 1.45, trayX: t ? o : reach, trayZ: t ? reach : o * 0.94 };
  }

  setQuality(q: Quality) {
    if (q === this.o.quality) return;
    this.o.quality = q;
    this.key.shadow.mapSize.setScalar(q === 'high' ? 2048 : 1024); this.key.shadow.map?.dispose(); this.key.shadow.map = null;
    this.renderer.transmissionResolutionScale = q === 'high' ? 0.75 : 0.5;
    this.company.segs = q === 'high' ? 64 : 44;
    this.mountSet(this.o.set);
    this.resize(this.size.w, this.size.h, this.rig.insets);
  }
  setSet(id: SetId) { if (id !== this.o.set) this.mountSet(id); }
  setCoords(on: boolean) { this.o.coords = on; this.board.build(this.mats, on); this.wake(); }
  setDof(on: boolean) { this.o.dof = on; this.buildPost(); this.wake(); }

  private buildPost() {
    this.composer?.dispose(); this.composer = null;
    const { quality, dof } = this.o;
    if (quality !== 'light' || dof) {
      const { w, h } = this.size, pr = this.renderer.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
      this.composer.addPass(new RenderPass(this.scene, this.rig.cam));
      this.bokeh = new BokehPass(this.scene, this.rig.cam, { focus: 18, aperture: 0.0009, maxblur: 0.0065 });
      this.bokeh.enabled = dof; this.composer.addPass(this.bokeh);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.32, 0.6, 1.12);
      const full = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (x, y) => full(x / 2, y / 2); this.bloom.setSize(w * pr, h * pr);
      this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    }
    if (this.marks) this.marks.gain = this.composer ? 0.72 : 0.42;
  }

  resize(w: number, h: number, insets: Insets) {
    const cap = this.o.quality === 'high' ? 2 : this.o.quality === 'balanced' ? 1.6 : 1.25;
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap)); this.renderer.setSize(w, h, false);
    this.rig.insets = insets; this.rig.measureFor(w, h);
    const t = this.tall();
    if (t !== this.trays.tall) { this.trays.build(this.mats, t); this.company.redress(); }
    this.extent();
    this.rig.resize(w, h, insets);
    this.buildPost(); this.wake(4);
  }

  // ---- pointer ------------------------------------------------------------
  private ray(x: number, y: number): THREE.Ray {
    const r = this.canvas.getBoundingClientRect(), c = new THREE.Raycaster();
    c.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.rig.cam);
    return c.ray;
  }
  /** What lies under a screen point: every piece it touches, nearest first, and the square on the board plane. */
  probe(x: number, y: number): { hits: { piece: PieceState; near: number; off: number }[]; sq: Sq | null } {
    const ray = this.ray(x, y), p = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return { hits: this.company.pick(ray), sq: p ? this.board.at(p.x, p.z) : null };
  }
  planeAt(x: number, y: number, height = 0.42) { return this.ray(x, y).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), new THREE.Vector3()); }
  /** Screen position of a square, for placing interface elements and for tests. */
  project(s: Sq, y = 0) { const v = this.board.pos(s, y).project(this.rig.cam); return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h }; }

  // ---- passthroughs -------------------------------------------------------
  place(s: Snapshot) { this.company.place(s); this.wake(); }
  perform(p: Ply, after: Snapshot) { this.wake(); return this.company.perform(p, after); }
  moveTo(s: Snapshot, ms?: number) { this.wake(); return this.company.moveTo(s, ms); }
  mark(list: { sq: Sq; kind: MarkKind }[]) { this.marks.set(list); this.wake(); }
  view(v: View, ms?: number) { this.wake(); return this.rig.go(v, ms); }

  // ---- loop ---------------------------------------------------------------
  /** Rendering stops when nothing moves, which keeps phones cool. */
  wake(frames = 2) { this.awake = Math.max(this.awake, frames); }
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(50, now - this.last); this.last = now;
    if (!this.manual) this.frame(dt);
  };
  frame(dt: number) {
    if (this.lost || this.size.w < 2) return;
    if (this.anim.busy) { this.anim.tick(dt); this.wake(2); }
    if (this.rig.update()) this.wake(2);
    if (this.awake <= 0) return;
    this.awake--; this.draw();
  }
  draw() {
    this.frames++;
    if (this.composer) {
      if (this.bokeh.enabled) (this.bokeh.uniforms as any).focus.value = this.rig.cam.position.distanceTo(this.rig.ctl.target);
      this.composer.render();
    } else this.renderer.render(this.scene, this.rig.cam);
  }
}

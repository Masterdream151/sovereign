import * as THREE from 'three';
import type { Side } from '../rules/types';
import type { PieceStyle } from './pieces';
import type { Paint, TextureStudio } from './textures';

export type SetId = 'burl' | 'marble' | 'glass';
export interface SetInfo { id: SetId; name: string; blurb: string; voice: 'wood' | 'stone' | 'glass'; style: PieceStyle; accent: string; swatch: [string, string, string] }

export const SETS: SetInfo[] = [
  { id: 'burl', name: 'Staunton Burl & Ivory', blurb: 'Burr walnut and ebony, brass inlay, lathe-turned pieces', voice: 'wood', style: 'staunton', accent: '#d8b67e', swatch: ['#c08d54', '#3a2417', '#d8b67e'] },
  { id: 'marble', name: 'Carrara Marble & Obsidian', blurb: 'Honed stone, champagne brass, bevelled forms', voice: 'stone', style: 'architect', accent: '#d9c7a3', swatch: ['#e9e7e2', '#25272b', '#cdb48a'] },
  { id: 'glass', name: 'Gilded Glass & Smoked Quartz', blurb: 'Frosted and smoked glass with gilt edges', voice: 'glass', style: 'gilded', accent: '#e3c98f', swatch: ['#d5dcd9', '#4a3a2b', '#e0bd6c'] },
];

export interface SetMaterials {
  light: THREE.Material; dark: THREE.Material; bed: THREE.Material; frame: THREE.Material; inlay: THREE.MeshStandardMaterial;
  piece: Record<Side, THREE.MeshPhysicalMaterial>; trim: Record<Side, THREE.MeshStandardMaterial>;
  felt: THREE.Material; table: THREE.MeshPhysicalMaterial;
  /** gap between squares, showing the bed underneath */
  gap: number;
  wall: { wallA: THREE.Color; lampC: THREE.Color; artC: THREE.Color; vaseC: THREE.Color };
  key: { color: string; power: number }; env: number; floor: string;
}

const C = (h: string) => new THREE.Color(h);
const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);

export function buildSet(id: SetId, tx: TextureStudio, rich: boolean): SetMaterials {
  const map = (k: Paint, w = 1024, h = w, seed = 1, repeat = 1) => tx.paint(k, w, h, seed, {}, repeat);
  const metal = (color: string, roughness = 0.28, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, ...extra });
  // flat inlay is mostly seen edge-on, so it carries a little of its own colour
  const inlay = (color: string) => metal(color, 0.44, { metalness: 0.72, envMapIntensity: 1.5, emissive: color, emissiveIntensity: 0.05 });
  /** Gilding on pieces: a trace of its own light, so flat faces never go black in shadow. */
  const gilt = (color: string, roughness: number) => metal(color, roughness, { envMapIntensity: 1.5, emissive: color, emissiveIntensity: 0.11 });
  const none = 0;

  if (id === 'burl') return {
    light: phys({ map: map('burl', 1024, 1024, 2), roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.16 }),
    dark: phys({ map: map('ebony', 1024, 1024, 5), roughness: 0.48, clearcoat: 0.55, clearcoatRoughness: 0.16 }),
    bed: phys({ color: '#120b07', roughness: 0.7 }),
    frame: phys({ map: map('walnut', 1024, 1024, 3), color: '#d9b9a0', roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.15 }),
    inlay: inlay('#e9bd72'),
    piece: {
      w: phys({ map: map('boxwood', 512, 1024, 4), color: '#fff1de', roughness: 0.38, clearcoat: 0.75, clearcoatRoughness: 0.12 }),
      b: phys({ map: map('rosewood', 512, 1024, 7), roughness: 0.34, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    },
    trim: { w: gilt('#d9a653', 0.34), b: gilt('#e6b765', 0.34) },
    felt: phys({ map: map('velvet', 256), color: '#3b1a18', roughness: 1, sheen: 1, sheenColor: C('#a8574c'), sheenRoughness: 0.45 }),
    table: phys({ map: map('walnut', 1024, 1024, 11, 2.2), color: '#8c7a66', roughness: 0.5, clearcoat: rich ? 0.22 : none, clearcoatRoughness: 0.4 }),
    gap: 0.005,
    wall: { wallA: C('#493324'), lampC: C('#ffd3a2'), artC: C('#7a3a24'), vaseC: C('#c9b18a') },
    key: { color: '#ffe2bd', power: 1 }, env: 0.66, floor: '#d8c4b4',
  };

  if (id === 'marble') return {
    light: phys({ map: map('carrara', 1024, 1024, 3), color: '#c9c6c0', roughness: 0.36, clearcoat: 0.25, clearcoatRoughness: 0.3 }),
    dark: phys({ map: map('nero', 1024, 1024, 6), roughness: 0.34, clearcoat: 0.3, clearcoatRoughness: 0.28 }),
    bed: metal('#cdb083', 0.36, { roughnessMap: map('brushed', 512, 512, 1, 3) }),
    frame: phys({ map: map('nero', 1024, 1024, 9), roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.2 }),
    inlay: inlay('#e2c89c'),
    piece: {
      w: phys({ map: map('statuario', 512, 512, 2), color: '#f0ebe2', roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.2, sheen: 0.15, sheenColor: C('#fff3df') }),
      b: phys({ map: map('obsidian', 512, 512, 2), roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    },
    trim: { w: gilt('#d3ab69', 0.36), b: gilt('#e3c793', 0.32) },
    felt: phys({ map: map('velvet', 256), color: '#22262a', roughness: 1, sheen: 1, sheenColor: C('#7d8a94'), sheenRoughness: 0.45 }),
    table: phys({ map: map('slate', 1024, 1024, 2, 1.6), color: '#fff6ea', roughness: 0.5, clearcoat: rich ? 0.3 : none, clearcoatRoughness: 0.4 }),
    gap: 0.022,
    wall: { wallA: C('#3a3d40'), lampC: C('#ffe0b8'), artC: C('#55636b'), vaseC: C('#d8d4cc') },
    key: { color: '#fff1de', power: 0.8 }, env: 0.86, floor: '#7f8894',
  };

  const glass = (p: THREE.MeshPhysicalMaterialParameters) => phys({ transmission: 1, thickness: 0.42, ior: 1.46, specularIntensity: 1, clearcoat: 0.5, clearcoatRoughness: 0.08, ...p });
  return {
    light: phys({ map: map('frost', 1024, 1024, 2), color: '#a9b5b1', roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    dark: phys({ map: map('smoke', 1024, 1024, 4), roughness: 0.26, clearcoat: 0.9, clearcoatRoughness: 0.08 }),
    bed: metal('#e2b75f', 0.28),
    frame: phys({ map: map('bronze', 1024, 1024, 3), roughness: 0.3, metalness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.15 }),
    inlay: inlay('#f2cd83'),
    piece: {
      w: glass({ color: '#edf6f1', transmission: 0.84, thickness: 0.3, roughness: 0.26, attenuationColor: C('#d5ebe4'), attenuationDistance: 1.8 }),
      b: glass({ color: '#9a7755', transmission: 0.95, thickness: 0.34, roughness: 0.12, attenuationColor: C('#6a401f'), attenuationDistance: 0.85 }),
    },
    trim: { w: gilt('#e0ae52', 0.26), b: gilt('#eebd66', 0.26) },
    felt: phys({ map: map('velvet', 256), color: '#1d2a26', roughness: 1, sheen: 1, sheenColor: C('#6f9484'), sheenRoughness: 0.45 }),
    table: phys({ map: map('bronze', 1024, 1024, 8, 1.5), color: '#ffe9cc', roughness: 0.52, clearcoat: rich ? 0.18 : none, clearcoatRoughness: 0.42 }),
    gap: 0.024,
    wall: { wallA: C('#3c3126'), lampC: C('#ffd7a0'), artC: C('#4e6a60'), vaseC: C('#b9cfc6') },
    key: { color: '#fff0d8', power: 0.9 }, env: 0.82, floor: '#a8988a',
  };
}

export function disposeSet(m: SetMaterials) {
  for (const x of [m.light, m.dark, m.bed, m.frame, m.inlay, m.piece.w, m.piece.b, m.trim.w, m.trim.b, m.felt, m.table]) x.dispose();
}

import type { GameKind, Side } from '../rules/types';
import type { SetId } from '../scene/sets';

export interface Settings {
  set: SetId; sound: boolean; volume: number; quality: 'auto' | 'high' | 'balanced' | 'light';
  dof: boolean; coords: boolean; autocam: boolean; callouts: boolean; evaluation: boolean; pace: number;
  opponent: 'local' | 'ai'; level: number; play: Side | 'random'; variant: 'american' | 'international';
  repertoire: string[]; hud: boolean;
}
export const DEFAULTS: Settings = {
  set: 'burl', sound: true, volume: 0.7, quality: 'auto', dof: false, coords: true, autocam: true, callouts: true, evaluation: true, pace: 1,
  opponent: 'ai', level: 2, play: 'w', variant: 'american', repertoire: [], hud: true,
};
export interface SavedGame {
  id: string; kind: GameKind; moves: string[]; start?: string; opponent: 'local' | 'ai'; level: number; human: Side; at: number; result: string; title: string;
}

const K = { settings: 'sovereign.settings.v1', games: 'sovereign.games.v1', current: 'sovereign.current.v1' };
const read = <T>(k: string): T | null => { try { const s = localStorage.getItem(k); return s ? (JSON.parse(s) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown): boolean => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const store = {
  settings: (): Settings => ({ ...DEFAULTS, ...(read<Partial<Settings>>(K.settings) ?? {}) }),
  saveSettings: (s: Settings) => write(K.settings, s),
  games: (): SavedGame[] => (read<SavedGame[]>(K.games) ?? []).filter((g) => g && Array.isArray(g.moves)),
  /** false when the browser refused to store it */
  saveGame(g: SavedGame): boolean { return write(K.games, [g, ...store.games().filter((x) => x.id !== g.id)].slice(0, 60)); },
  dropGame(id: string) { return write(K.games, store.games().filter((x) => x.id !== id)); },
  current: () => read<SavedGame>(K.current),
  saveCurrent: (g: SavedGame) => write(K.current, g),
};

import type { LayerName } from './layers.ts';
export type PelvisState = 'flaccid' | 'erect';
export const PELVIS_STATES = [['flaccid', 'Flaccid'], ['erect', 'Erect']] as const;
export interface PelvisSelection {
  pelvis: PelvisState;
  onPelvis: (value: PelvisState) => void;
}

/** How one part of the body moves: which of its points, how far each goes in every step, and which way its skin faces there. */
interface Change { points: Uint16Array; moves: Int16Array; normals: Int16Array | null }
export interface Presets { steps: number; scale: number; scanned: boolean; parts: Map<string, Change> }

const key = (layer: LayerName, part: number) => `${layer} ${part}`;

/** Written by scripts/body/presets.py. */
export function readPresets(buffer: ArrayBuffer): Presets {
  const size = new DataView(buffer).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
    steps: number; scale: number; scanned: boolean; parts: [LayerName, number, number, boolean][];
  };
  let at = 4 + size;
  const parts = new Map<string, Change>();
  for (const [layer, part, count, turns] of h.parts) {
    const points = new Uint16Array(buffer, at, count);
    at += count * 2;
    const moves = new Int16Array(buffer, at, h.steps * count * 3);
    at += moves.byteLength;
    const normals = turns ? new Int16Array(buffer, at, h.steps * count * 3) : null;
    at += normals?.byteLength ?? 0;
    parts.set(key(layer, part), { points, moves, normals });
  }
  return { steps: h.steps, scale: h.scale, scanned: h.scanned, parts };
}

/** Puts the points of a part where they are between the Flaccid preset, at 0, and the Erect preset, at 1. `built` is where the body was built. Says whether anything moved. */
export function applyPreset(p: Presets, layer: LayerName, part: number, t: number, built: Float32Array, positions: Float32Array, normals: Int16Array | null): boolean {
  const change = p.parts.get(key(layer, part));
  if (!change) return false;
  const place = Math.min(1, Math.max(0, t)) * (p.steps - 1);
  const step = Math.min(p.steps - 2, Math.floor(place));
  const f = place - step;
  const { points, moves, normals: turns } = change;
  const [a, b] = [step * points.length * 3, (step + 1) * points.length * 3];
  points.forEach((point, i) => {
    for (let k = 0; k < 3; k++) {
      const [from, to] = [a + i * 3 + k, b + i * 3 + k];
      positions[point * 3 + k] = built[point * 3 + k] + p.scale * (moves[from] * (1 - f) + moves[to] * f);
      if (turns && normals) normals[point * 3 + k] = turns[from] * (1 - f) + turns[to] * f;
    }
  });
  return true;
}

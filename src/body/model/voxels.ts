import { OUTSIDE, cutLayer, type Layer, type Patient } from './anatomy.ts';
import { AIR } from './materials.ts';

export interface Grid { nx: number; ny: number; nz: number; d: number; x0: number; y0: number; z0: number }

export interface Volume { grid: Grid; material: Uint8Array; organ: Uint8Array }

export function voxelize(patient: Patient, grid: Grid): Volume {
  const { nx, ny, nz, d, x0, y0, z0 } = grid;
  const { d: fine, dz: thick } = patient.anatomy;
  const material = new Uint8Array(nx * ny * nz).fill(AIR);
  const organ = new Uint8Array(nx * ny * nz).fill(OUTSIDE);
  const across = Math.max(1, Math.round(d / fine));
  const deep = Math.max(1, Math.round(d / thick));
  const column = Int32Array.from({ length: nx * across }, (_, i) => Math.floor((x0 + ((i + 0.5) * d) / across - patient.anatomy.x0) / fine));
  const row = Int32Array.from({ length: ny * across }, (_, j) => Math.floor((y0 + ((j + 0.5) * d) / across - patient.anatomy.y0) / fine));
  const votes = new Uint16Array(1 << 16);
  const seen = new Uint16Array(across * across * deep);
  let last: { k: number; layer: Layer } | null = null;
  const at = (z: number): Layer => {
    const k = Math.floor((z - patient.anatomy.z0) / thick);
    if (last?.k !== k) last = { k, layer: cutLayer(patient, patient.anatomy.z0 + (k + 0.5) * thick) };
    return last.layer;
  };
  for (let k = 0; k < nz; k++) {
    const layers = Array.from({ length: deep }, (_, s) => at(z0 + (k + (s + 0.5) / deep) * d));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let count = 0;
      let best = (OUTSIDE << 8) | AIR;
      let most = 0;
      for (const l of layers) for (let b = 0; b < across; b++) {
        const q = row[j * across + b];
        for (let a = 0; a < across; a++) {
          const p = column[i * across + a];
          const v = q * l.nx + p;
          const code = p < 0 || q < 0 || p >= l.nx || q >= l.ny ? (OUTSIDE << 8) | AIR : (l.organ[v] << 8) | l.material[v];
          if (votes[code]++ === 0) seen[count++] = code;
          if (votes[code] > most) { most = votes[code]; best = code; }
        }
      }
      while (count > 0) votes[seen[--count]] = 0;
      const v = i + nx * (j + ny * k);
      material[v] = best & 255;
      organ[v] = best >> 8;
    }
  }
  return { grid, material, organ };
}

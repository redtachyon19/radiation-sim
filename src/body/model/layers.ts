import type { OrganId } from './organs.ts';

export type LayerName = 'skin' | 'shorts' | 'muscles' | 'skeleton' | 'organs' | 'vessels';

export interface Piece { organ: OrganId; title: string; positions: Float32Array; indices: Uint16Array; colors: Uint8Array | null }

export function readLayer(buffer: ArrayBuffer): Piece[] {
  const size = new DataView(buffer).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
    origin: number[]; scale: number; vertices: number; indices: number; painted: boolean; parts: [OrganId, string, number, number, number, number][];
  };
  const start = 4 + size;
  const packed = new Uint16Array(buffer, start, h.vertices * 3);
  const indices = new Uint16Array(buffer, start + h.vertices * 6, h.indices);
  const colors = h.painted ? new Uint8Array(buffer, start + h.vertices * 6 + h.indices * 2, h.vertices * 3) : null;
  return h.parts.map(([organ, title, v, n, i, m]) => ({
    organ, title, indices: indices.subarray(i, i + m), colors: colors && colors.subarray(v * 3, (v + n) * 3),
    positions: Float32Array.from(packed.subarray(v * 3, (v + n) * 3), (q, k) => h.origin[k % 3] + q * h.scale),
  }));
}

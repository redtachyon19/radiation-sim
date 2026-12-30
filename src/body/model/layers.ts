import type { OrganId } from './organs.ts';

export type LayerName = 'skin' | 'fat' | 'muscles' | 'skeleton' | 'organs' | 'vessels';

export interface Piece { organ: OrganId; title: string; positions: Float32Array; indices: Uint16Array; colors: Uint8Array | null; texture: string | null; uv: Float32Array | null; normals: Int16Array | null; fibers: Float32Array | null }

export function readLayer(buffer: ArrayBuffer): Piece[] {
  const size = new DataView(buffer).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
    origin: number[]; scale: number; vertices: number; indices: number; painted: boolean; fibers?: boolean; uv?: [number, number, number]; pictures?: [number, string, number, number, number][]; parts: [OrganId, string, number, number, number, number, string?][];
  };
  const start = 4 + size;
  const packed = new Uint16Array(buffer, start, h.vertices * 3);
  const indices = new Uint16Array(buffer, start + h.vertices * 6, h.indices);
  const colors = h.painted ? new Uint8Array(buffer, start + h.vertices * 6 + h.indices * 2, h.vertices * 3) : null;
  const after = start + h.vertices * 6 + h.indices * 2;
  const places = h.uv ? new Uint16Array(buffer, after, h.vertices * 2) : null;
  const normals = h.uv ? new Int16Array(buffer, after + h.vertices * 4, h.vertices * 3) : null;
  const lines = h.fibers ? new Uint16Array(buffer, after + (h.painted ? h.vertices * 3 : 0), h.vertices * 4) : null;
  // Single parts of a layer can show a picture of the skin: which part, which picture, and where its points lie in it.
  const pictures = new Map<number, { texture: string; uv: Float32Array }>();
  let at = after;
  for (const [part, picture, left, low, size] of h.pictures ?? []) {
    const count = h.parts[part][3] * 2;
    pictures.set(part, { texture: picture, uv: Float32Array.from(new Uint16Array(buffer, at, count), (q, k) => (k % 2 ? low : left) + q * size) });
    at += count * 2;
  }
  return h.parts.map(([organ, title, v, n, i, m, texture], part) => ({
    texture: texture ?? pictures.get(part)?.texture ?? null, normals: normals && normals.subarray(v * 3, (v + n) * 3),
    // Where each point sits among the fibers of its muscle, and how much of it is tendon.
    fibers: lines && Float32Array.from(lines.subarray(v * 4, (v + n) * 4), (q, k) => (k % 4 === 3 ? q / 65535 : h.origin[k % 4] + q * h.scale)),
    uv: places ? Float32Array.from(places.subarray(v * 2, (v + n) * 2), (q, k) => h.uv![k % 2] + q * h.uv![2]) : pictures.get(part)?.uv ?? null,
    organ, title, indices: indices.subarray(i, i + m), colors: colors && colors.subarray(v * 3, (v + n) * 3),
    positions: Float32Array.from(packed.subarray(v * 3, (v + n) * 3), (q, k) => h.origin[k % 3] + q * h.scale),
  }));
}

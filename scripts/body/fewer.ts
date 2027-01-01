import { readFileSync, writeSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
const raw = readFileSync(0);
const data = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
const [points, corners, goal] = new Uint32Array(data, 0, 3);
const [kept] = MeshoptSimplifier.simplify(new Uint32Array(data, 12 + points * 12, corners), new Float32Array(data, 12, points * 3), 3, goal, 1, ['LockBorder']);
const out = Buffer.from(kept.buffer, kept.byteOffset, kept.byteLength);
for (let at = 0; at < out.length;) at += writeSync(1, out, at);

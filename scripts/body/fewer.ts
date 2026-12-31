// Makes a surface lighter without moving its edges, so pieces that meet still meet. Called by light.py.
// In: the number of points, corners and corners to aim for, then the points and corners. Out: the corners that stay.
import { readFileSync, writeSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
const raw = readFileSync(0);
const data = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
const [points, corners, goal] = new Uint32Array(data, 0, 3);
const [kept] = MeshoptSimplifier.simplify(new Uint32Array(data, 12 + points * 12, corners), new Float32Array(data, 12, points * 3), 3, goal, 1, ['LockBorder']);
const out = Buffer.from(kept.buffer, kept.byteOffset, kept.byteLength);
for (let at = 0; at < out.length;) at += writeSync(1, out, at);

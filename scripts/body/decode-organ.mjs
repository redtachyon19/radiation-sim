// Decode the single-surface, quantized GLBs in thebuggeddev/anatomy.
// Keep UV seams and the original images. Run with a GLB and a scratch directory.
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const [, , file, out] = process.argv;
const src = readFileSync(file);
const end = 20 + src.readUInt32LE(12);
const model = JSON.parse(src.subarray(20, end));
const bin = src.subarray(end + 8);
const [mesh] = model.meshes;
const [primitive] = mesh.primitives;
await MeshoptDecoder.ready;
mkdirSync(out, {recursive:true});
for (const [key, id] of Object.entries({pos:primitive.attributes.POSITION, uv:primitive.attributes.TEXCOORD_0, faces:primitive.indices})) {
  const a = model.accessors[id];
  const e = model.bufferViews[a.bufferView].extensions.EXT_meshopt_compression;
  if (a.componentType !== {pos:5122,uv:5123,faces:5125}[key] || a.byteOffset || a.count !== e.count) throw Error('Unexpected accessor layout');
  const data = Buffer.alloc(e.count * e.byteStride);
  MeshoptDecoder.decodeGltfBuffer(data,e.count,e.byteStride,bin.subarray(e.byteOffset,e.byteOffset+e.byteLength),e.mode,e.filter);
  writeFileSync(join(out,key),data);
}
const mat = model.materials[primitive.material];
const pbr = mat.pbrMetallicRoughness;
for (const [key, slot] of Object.entries({color:pbr.baseColorTexture, normal:mat.normalTexture, rm:pbr.metallicRoughnessTexture})) {
  if (!slot) continue;
  const tex = model.textures[slot.index];
  const img = model.images[tex.source ?? tex.extensions.EXT_texture_webp.source];
  const v = model.bufferViews[img.bufferView];
  const start = v.byteOffset ?? 0;
  writeFileSync(join(out,key+'.'+img.mimeType.split('/')[1]),bin.subarray(start,start+v.byteLength));
}

// Limit the cost in the full-body viewer. Retain UV islands and boundaries.
const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js');
await MeshoptSimplifier.ready;
const pos = Float32Array.from(new Int16Array(readFileSync(join(out,'pos')).buffer), x=>x/32767);
const uv = Float32Array.from(new Uint16Array(readFileSync(join(out,'uv')).buffer), x=>x/65535);
const indices = new Uint32Array(readFileSync(join(out,'faces')).buffer);
const [simplified] = MeshoptSimplifier.simplifyWithAttributes(indices,pos,4,uv,2,[.35,.35],null,84000*3,.003,[]);
console.log(file,indices.length/3,'to',simplified.length/3);
writeFileSync(join(out,'reduced'),Buffer.from(simplified.buffer,simplified.byteOffset,simplified.byteLength));

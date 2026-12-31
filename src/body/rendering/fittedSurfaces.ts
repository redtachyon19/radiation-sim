import { BufferAttribute, BufferGeometry, type MeshStandardMaterial } from 'three';
import heart from '../data/female/heart-detail.bin?url';
import liver from '../data/female/liver-detail.bin?url';
import lungs from '../data/female/lungs-detail.bin?url';
import kidneys from '../data/female/kidneys-detail.bin?url';

const urls = {heart, liver, lungs, kidneys};
export type FittedOrgan = keyof typeof urls;
export const isFittedOrgan = (key: string): key is FittedOrgan => Object.hasOwn(urls,key);
type Surface = { positions: Float32Array; indices: Uint16Array; samples: Uint8Array; gap?: Float32Array };
type Header = [string, number, number, number[], number][];

// See scripts/body/fit_surfaces.py. Use a separate geometry per scene so
// previews and the main renderer can release their GPU buffers independently.
export function readSurfaces(organ: FittedOrgan, buffer: ArrayBuffer) {
  const size = new DataView(buffer).getUint32(0,true);
  const header: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
  let at = 4 + size;
  const result = new Map<string,Surface>();
  for (const [title,n,m,origin,scale] of header) {
    const packed = new Uint16Array(buffer,at,n*3);
    const positions = Float32Array.from(packed,(v,i) => origin[i%3]+scale*v);
    at += n*6;
    const indices = new Uint16Array(buffer,at,m);
    at += m*2;
    const samples = new Uint8Array(buffer,at,n*4);
    at += n*4;
    const gap = organ === 'heart' ? new Float32Array(buffer.slice(at,at+n*4)) : undefined;
    at += gap?.byteLength ?? 0;
    result.set(title,{positions,indices,samples,gap});
  }
  if (at !== buffer.byteLength) throw Error('Unexpected surface data for '+organ);
  return result;
}

const loaded = new Map<FittedOrgan, Promise<Map<string,Surface>>>();
export function loadSurfaces(id: FittedOrgan) {
  const cached = loaded.get(id);
  if (cached) return cached;
  const request = fetch(urls[id]).then(async response => {
    if (!response.ok || !response.body) throw Error('Surface unavailable for '+id);
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return readSurfaces(id,bytes);
  }).catch(error => { loaded.delete(id); throw error; });
  loaded.set(id, request);
  return request;
}

export function surfaceGeometry(data: Surface) {
  const g = new BufferGeometry();
  g.setAttribute('position',new BufferAttribute(data.positions,3));
  g.setIndex(new BufferAttribute(data.indices,1));
  g.setAttribute('surfaceSample',new BufferAttribute(data.samples,4,true));
  if (data.gap) g.setAttribute('gap',new BufferAttribute(data.gap,1));
  g.computeVertexNormals();
  // Smooth highlights within each shell without moving its CT boundary.
  const normal = g.getAttribute('normal');
  const source = normal.array.slice();
  const idx = data.indices;
  for (let i = 0; i < idx.length; i++) {
    const a = idx[i]*3;
    const b = idx[i-i%3+(i+1)%3]*3;
    const dot = source[a]*source[b]+source[a+1]*source[b+1]+source[a+2]*source[b+2];
    if (dot < .65) continue;
    for (let j = 0; j < 3; j++) {
      normal.array[a+j] += .25*source[b+j];
      normal.array[b+j] += .25*source[a+j];
    }
  }
  g.normalizeNormals();
  return g;
}

// Mix the source albedo with fine tissue detail before lighting. Leave the
// epicardial fat driven by Panam's coronary paths.
export function applySurface(id: FittedOrgan, m: MeshStandardMaterial) {
  const base = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey()+'-fitted-'+id;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader, renderer) => {
    base(shader,renderer);
    shader.vertexShader = 'attribute vec4 surfaceSample; varying vec4 vSurface;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface=surfaceSample;');
    shader.fragmentShader = 'varying vec4 vSurface;\n' + shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      vec3 transferred = sRGBTransferEOTF(vSurface).rgb;
      float coverage = ${id === 'heart' ? '.68 * (1. - cushion*.94)' : '.67'};
      diffuseColor.rgb = mix(diffuseColor.rgb,transferred,coverage);
      roughnessFactor = clamp(roughnessFactor + .24*(vSurface.a-.55),.28,.65);`);
  };
  m.needsUpdate = true;
}

import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshPhysicalMaterial, SRGBColorSpace, TextureLoader } from 'three';
import detailURL from '../data/female/pancreas-detail.bin?url';

// Fitted from thebuggeddev/anatomy. See scripts/body/organ_detail.py for the layout.
export function readPancreas(buffer: ArrayBuffer) {
  const data = new DataView(buffer);
  const count = data.getUint32(0, true);
  const indices = data.getUint32(4, true);
  const positions = new Float32Array(buffer, 8, 3*count);
  const normals = new Int16Array(buffer, 8+12*count, 3*count);
  const uv = new Uint16Array(buffer, 8+18*count, 2*count);
  const faces = new Uint16Array(buffer, 8+22*count, indices);
  let start = 8+22*count+2*indices;
  const images = Array.from({length: 3}, () => {
    const bytes = data.getUint32(start, true);
    start += 4;
    const image = new Blob([new Uint8Array(buffer, start, bytes)], {type: 'image/jpeg'});
    start += bytes;
    return image;
  });
  if (start !== buffer.byteLength || !count || indices%3) throw Error('Invalid pancreatic surface');
  return { positions, normals, uv, faces, images };
}

let pending: Promise<ReturnType<typeof readPancreas>> | undefined;

// Average shading directions over a small physical neighbourhood. UV
// duplicates share the same result. Keep the fitted positions unchanged.
export function tissueNormals(points: Float32Array, source: Int16Array) {
  const result = new Float32Array(points.length);
  const bins = new Map<number, Float32Array>();
  const key = (x: number, y: number, z: number) => x + 256*y + 65536*z;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i]/.15, y = points[i+1]/.15, z = points[i+2]/.15;
      const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z);
      for (let j = 0; j < 8; j++) {
        const u = a+(j&1), v = b+((j>>1)&1), w = c+(j>>2);
        const weight = (1-Math.abs(x-u))*(1-Math.abs(y-v))*(1-Math.abs(z-w));
        const cell = key(u,v,w);
        let sum = bins.get(cell);
        if (!sum) { sum = new Float32Array(3); bins.set(cell,sum); }
        if (!pass) {
          for (let k = 0; k < 3; k++) sum[k] += weight*source[i+k];
        } else {
          const scale = weight/Math.max(1,Math.hypot(...sum));
          for (let k = 0; k < 3; k++) result[i+k] += scale*sum[k];
        }
      }
      if (pass) {
        for (let k = 0; k < 3; k++) result[i+k] += .33*source[i+k]/32767;
        const length = Math.hypot(result[i],result[i+1],result[i+2]) || 1;
        for (let k = 0; k < 3; k++) result[i+k] /= length;
      }
    }
  }
  return result;
}

export async function fittedPancreas() {
  pending ??= fetch(detailURL).then(async response => {
    if (!response.ok || !response.body) throw Error('Pancreatic surface unavailable');
    return readPancreas(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }).catch(error => { pending = undefined; throw error; });
  const {positions, normals, uv, faces, images} = await pending;
  const urls = images.map(image => URL.createObjectURL(image));
  try {
    const loader = new TextureLoader();
    // Preserve the original glTF orientation and shared UV islands for all three maps.
    const [map, normalMap, roughnessMap] = await Promise.all(urls.map(url => loader.loadAsync(url)));
    for (const texture of [map, normalMap, roughnessMap]) texture.flipY = false;
    map.colorSpace = SRGBColorSpace;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('normal', new BufferAttribute(tissueNormals(positions, normals), 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2, true));
    g.setIndex(new BufferAttribute(faces, 1));
    const material = new MeshPhysicalMaterial({
      map, normalMap, roughnessMap, roughness: .72, clearcoat: .19,
      clearcoatRoughness: .36, side: DoubleSide, envMapIntensity: .3,
    });
    material.normalScale.setScalar(.48);
    const mesh = new Mesh(g, material);
    mesh.name = 'pancreas';
    mesh.userData = {title: 'Pancreas', wet: true, fitted: true};
    return mesh;
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

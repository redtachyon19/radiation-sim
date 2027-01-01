import { download } from '../download.ts';
import { Texture } from 'three';

export function loadTexture(url: string, done: () => void, failed?: () => void): Texture {
  const map = new Texture();
  map.flipY = false;
  let closed = false;
  let bitmap: ImageBitmap | null = null;
  map.addEventListener('dispose', () => { closed = true; bitmap?.close(); });
  download(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); })
    .then((blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .then((decoded) => {
      if (closed) { decoded.close(); return; }
      bitmap = decoded;
      map.image = decoded;
      map.needsUpdate = true;
      done();
    }).catch(() => failed?.());
  return map;
}

import { existsSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { readLayer } from '../../src/body/model/layers.ts';
import { sampleFor, SKIN } from '../../src/body/model/textureNames.ts';

// The opening animation also needs the muscles beneath the skin.
export function startupAssets(assembly = false, light = false) {
  const prefix = light ? 'light-' : '';
  const directory = new URL('../../src/body/data/', import.meta.url);
  const paths = new Set<string>();
  const layers = ['skin', 'skeleton', 'organs', 'vessels'];
  if (assembly) layers.push('muscles');
  for (const layer of layers) {
    const path = `female/${prefix}${layer}.bin`;
    paths.add(path);
    const file = gunzipSync(readFileSync(new URL(path, directory)));
    const pieces = readLayer(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
    for (const piece of pieces) {
      if (piece.texture && piece.uv) {
        const kinds = SKIN.has(piece.texture) ? ['color', 'rough', 'relief'] : ['color'];
        for (const kind of kinds) {
          const map = `female/textures/${prefix}${piece.texture}-${kind}.webp`;
          // Skin materials use their base color when there is no image.
          if (existsSync(new URL(map, directory))) paths.add(map);
        }
      } else if (!light) {
        const sample = sampleFor(piece);
        if (sample) paths.add(`organ-textures/${sample[0]}.jpg`);
      }
    }
  }
  return Object.fromEntries([...paths].map((path) => [path, statSync(new URL(path, directory)).size]));
}

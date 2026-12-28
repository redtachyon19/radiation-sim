import { organSurface, shapeSurface, type Mesh } from '../model/mesh.ts';
import { ORGAN_IDS } from '../model/organs.ts';
import { PLACEHOLDER_LIMBS, buildBody, type TumorSite } from '../model/phantom.ts';

export interface NamedMesh extends Mesh { id: string; limb: boolean }

const post = (m: NamedMesh) => (self as unknown as Worker).postMessage(m, [m.positions.buffer, m.indices.buffer]);

self.onmessage = (e: MessageEvent<TumorSite>) => {
  const shapes = buildBody(e.data);
  for (const { name, slicer } of PLACEHOLDER_LIMBS) post({ id: name, limb: true, ...shapeSurface([slicer], 0.6) });
  for (const id of ORGAN_IDS) if (shapes.some((s) => s.organ === id)) post({ id, limb: false, ...organSurface(shapes, id) });
};

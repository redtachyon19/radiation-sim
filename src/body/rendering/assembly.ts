import { Box3, CustomBlending, MathUtils, Mesh, OneFactor, Vector3, type Group, type MeshStandardMaterial } from 'three';
import type { LayerName } from '../model/layers.ts';

const duration = 2400;
const ease = MathUtils.smoothstep;

// Model coordinates are in centimetres, with the feet at z = 0.
const masks = {
  organs: 'smoothstep(0.30, 1.00, assemblyTime)',
  vessels: '1.0 - smoothstep(-6.0, 6.0, distance(anatomyPoint, heartCenter) - mix(-6.0, 150.0, smoothstep(0.60, 1.30, assemblyTime)))',
  muscles: 'smoothstep(0.94, 1.47, assemblyTime)',
  skin: 'smoothstep(-8.0, 8.0, anatomyPoint.z - mix(188.0, -9.0, smoothstep(1.43, 2.17, assemblyTime)))',
};

export function createAssembly(body: Group, host: HTMLElement, cards: (opacity: number) => void) {
  const time = { value: duration / 1000 };
  const heart = new Box3();
  const center = { value: new Vector3() };
  const restore: (() => void)[] = [];
  let elapsed = 0;
  let previous = 0;
  let running = false;

  // Compile the masks along with each material during startup. During the
  // reveal only uniforms and blend state change, never the mesh buffers.
  function prepare(mesh: Mesh, layer: LayerName) {
    if (mesh.name === 'heart') {
      mesh.geometry.computeBoundingBox();
      heart.union(mesh.geometry.boundingBox!);
    }
    if (layer !== 'skin' && layer !== 'organs' && layer !== 'vessels' && layer !== 'muscles') return;
    mesh.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const material = part.material as MeshStandardMaterial;
      const base = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey() + '-assembly-' + layer;
      material.customProgramCacheKey = () => key;
      material.onBeforeCompile = (shader, renderer) => {
        base(shader, renderer);
        shader.uniforms.assemblyTime = time;
        shader.uniforms.heartCenter = center;
        shader.vertexShader = 'varying vec3 anatomyPoint;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nanatomyPoint = position;');
        shader.fragmentShader = 'varying vec3 anatomyPoint; uniform float assemblyTime; uniform vec3 heartCenter;\n' +
          shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            float revealAmount = ${masks[layer]};
            if (revealAmount <= 0.0) discard;`)
            .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= revealAmount;');
      };
    });
  }

  function start() {
    heart.getCenter(center.value);
    running = true;
    time.value = 0;
    body.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const material = part.material as MeshStandardMaterial;
      const { blending, blendSrcAlpha } = material;
      const order = part.renderOrder;
      const layer = part.userData.layer ?? part.parent?.userData.layer;
      // Blend over previously drawn layers while retaining depth occlusion.
      part.renderOrder = layer === 'skin' ? 5 : layer === 'muscles' ? 4 : layer === 'vessels' ? 3 : layer === 'organs' ? 2 : 1;
      if (layer !== 'skeleton' && !material.transparent) {
        material.blending = CustomBlending;
        material.blendSrcAlpha = OneFactor;
      }
      restore.push(() => {
        part.renderOrder = order;
        material.blending = blending;
        material.blendSrcAlpha = blendSrcAlpha;
      });
    });
  }

  function finish() {
    if (!running) return false;
    running = false;
    time.value = duration / 1000;
    body.rotation.z = 0;
    for (const reset of restore) reset();
    restore.length = 0;
    host.style.setProperty('--bones', '1');
    cards(1);
    return true;
  }

  function advance(now: number) {
    if (!running) return false;
    if (previous) elapsed += Math.min(now - previous, 80);
    previous = now;
    if (elapsed >= duration || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return false;
    }
    const seconds = elapsed / 1000;
    time.value = seconds;
    body.rotation.z = Math.PI / 12 * (1 - ease(elapsed, 0, duration));
    host.style.setProperty('--bones', String(ease(seconds, 0, 0.6)));
    cards(ease(elapsed, 1660, duration));
    return true;
  }

  return { prepare, start, advance, finish };
}

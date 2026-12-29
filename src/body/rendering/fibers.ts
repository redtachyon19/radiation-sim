import type { MeshStandardMaterial } from 'three';

/** Draws muscle fibers and tendons. The fiber attribute holds a place that stays the same along each fiber, and how much of the spot is tendon. */
export function drawFibers(m: MeshStandardMaterial): void {
  m.customProgramCacheKey = () => 'fibers';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 fiber;\nvarying vec4 vFiber;\nvarying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFiber = fiber;\nvSpot = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vFiber;
varying vec3 vSpot;
float fiberHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fiberNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fiberHash(i), fiberHash(i + vec3(1, 0, 0)), f.x), mix(fiberHash(i + vec3(0, 1, 0)), fiberHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(fiberHash(i + vec3(0, 0, 1)), fiberHash(i + vec3(1, 0, 1)), f.x), mix(fiberHash(i + vec3(0, 1, 1)), fiberHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Fades a pattern out before it gets finer than the pixels.
float fiberLayer(float fine, float drift) {
  vec3 p = vFiber.xyz * fine + vSpot * drift;
  return (fiberNoise(p) - 0.5) * (1.0 - smoothstep(0.35, 1.0, length(fwidth(p))));
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float bundles = fiberLayer(3.2, 0.12);
float strands = fiberLayer(9.0, 0.3);
float threads = fiberLayer(24.0, 0.8);
float grain = bundles * 0.7 + strands * 0.75 + threads * 0.45;
float sinew = smoothstep(0.3, 0.7, vFiber.w + (bundles + strands) * 0.7 * step(0.02, vFiber.w));
vec3 flesh = diffuseColor.rgb * (1.0 + grain * 0.95);
flesh = mix(flesh, vec3(0.62, 0.36, 0.3), 0.2 * smoothstep(0.18, 0.5, strands + threads * 0.6));
float tone = dot(diffuseColor.rgb, vec3(0.6, 0.3, 0.1));
diffuseColor.rgb = mix(flesh, vec3(0.74, 0.67, 0.60) * (0.75 + 0.8 * tone) * (1.0 + grain * 0.35), sinew);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor - grain * 0.25, 0.36, sinew);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float height = (bundles * 0.055 + strands * 0.022 + threads * 0.007) * (1.0 - 0.6 * sinew);
  vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition);
  vec3 r1 = cross(down, normal), r2 = cross(normal, across);
  float size = dot(across, r1);
  normal = normalize(abs(size) * normal - sign(size) * (dFdx(height) * r1 + dFdy(height) * r2));
}`);
  };
}

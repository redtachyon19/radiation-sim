import type { MeshStandardMaterial } from 'three';

/** Draws fat as small soft lobules with thin paler tissue between them. */
export function drawLobules(m: MeshStandardMaterial): void {
  m.customProgramCacheKey = () => 'lobules';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSpot;
vec3 lobuleHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// How far a spot is from the edge of its lobule, and a random shade for that lobule.
vec2 lobule(vec3 p) {
  vec3 cell = floor(p), f = fract(p);
  float first = 9.0, second = 9.0, shade = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 at = vec3(float(i), float(j), float(k));
    vec3 h = lobuleHash(cell + at);
    float d = length(at + 0.15 + 0.7 * h - f);
    if (d < first) { second = first; first = d; shade = h.x; } else if (d < second) second = d;
  }
  return vec2(second - first, shade);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 lobulePlace = vSpot * 1.5;
vec2 lump = lobule(lobulePlace);
// Fades the pattern out before it gets finer than the pixels.
float lumpClear = 1.0 - smoothstep(0.25, 0.8, length(fwidth(lobulePlace)));
float lumpBody = smoothstep(0.0, 0.32, lump.x);
diffuseColor.rgb *= 1.0 + (lump.y - 0.5) * 0.16 * lumpClear;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.74, 0.5), (1.0 - lumpBody) * 0.45 * lumpClear);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float height = lumpBody * 0.05 * lumpClear;
  vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition);
  vec3 r1 = cross(down, normal), r2 = cross(normal, across);
  float size = dot(across, r1);
  normal = normalize(abs(size) * normal - sign(size) * (dFdx(height) * r1 + dFdy(height) * r2));
}`);
  };
}

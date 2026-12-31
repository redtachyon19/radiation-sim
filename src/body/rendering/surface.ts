import { MeshPhysicalMaterial, Vector2, Vector4 } from 'three';
import type { OrganId } from '../model/organs.ts';

/**
 * How the surface of a tissue looks. Sizes are per cm. `cells` is how much it is divided into small lobules,
 * `threads` how clearly fine blood vessels show on it, and `coat` how wet it is.
 */
interface Look { size: number; bump: number; mottle: number; cells?: number; threads?: number; coat: number; rough: number }

const BONE: Look = { size: 5, bump: 0.012, mottle: 0.16, coat: 0.08, rough: 0.62 };
const TUBE: Look = { size: 4, bump: 0.006, mottle: 0.1, coat: 0.55, rough: 0.42 };
const LOOKS: Partial<Record<OrganId, Look>> = {
  skull: BONE, spine: BONE, ribs: BONE, pelvis: BONE, femurs: BONE, legs: BONE, arms: BONE,
  cartilage: { size: 3, bump: 0.005, mottle: 0.08, coat: 0.6, rough: 0.35 },
  ligaments: { size: 6, bump: 0.01, mottle: 0.12, coat: 0.35, rough: 0.48 },
  brain: { size: 5, bump: 0.012, mottle: 0.12, threads: 0.5, coat: 0.6, rough: 0.45 },
  brainstem: { size: 5, bump: 0.008, mottle: 0.1, threads: 0.25, coat: 0.55, rough: 0.45 },
  cord: { size: 5, bump: 0.008, mottle: 0.1, threads: 0.3, coat: 0.55, rough: 0.45 },
  airway: { size: 4, bump: 0.01, mottle: 0.12, coat: 0.5, rough: 0.45 },
  esophagus: { size: 4, bump: 0.014, mottle: 0.16, threads: 0.25, coat: 0.6, rough: 0.42 },
  lungs: { size: 1.5, bump: 0.02, mottle: 0.2, cells: 1, coat: 0.45, rough: 0.5 },
  heart: { size: 3, bump: 0.02, mottle: 0.24, threads: 0.3, coat: 0.75, rough: 0.38 },
  liver: { size: 7, bump: 0.008, mottle: 0.16, coat: 0.85, rough: 0.34 },
  gallbladder: { size: 4, bump: 0.008, mottle: 0.16, threads: 0.3, coat: 0.85, rough: 0.32 },
  stomach: { size: 2.5, bump: 0.018, mottle: 0.16, threads: 0.55, coat: 0.75, rough: 0.38 },
  spleen: { size: 5, bump: 0.012, mottle: 0.22, coat: 0.8, rough: 0.36 },
  pancreas: { size: 3, bump: 0.04, mottle: 0.16, cells: 1, coat: 0.6, rough: 0.42 },
  kidneys: { size: 4, bump: 0.008, mottle: 0.16, threads: 0.2, coat: 0.8, rough: 0.35 },
  glands: { size: 3.5, bump: 0.03, mottle: 0.14, cells: 0.8, coat: 0.55, rough: 0.45 },
  thyroid: { size: 4, bump: 0.024, mottle: 0.16, cells: 0.8, threads: 0.3, coat: 0.7, rough: 0.4 },
  salivary: { size: 4, bump: 0.035, mottle: 0.14, cells: 1, coat: 0.55, rough: 0.45 },
  breasts: { size: 5, bump: 0.02, mottle: 0.12, cells: 0.6, coat: 0.5, rough: 0.45 },
  tongue: { size: 9, bump: 0.022, mottle: 0.14, cells: 0.7, coat: 0.7, rough: 0.42 },
  throat: { size: 4, bump: 0.012, mottle: 0.16, threads: 0.35, coat: 0.8, rough: 0.36 },
  bowel: { size: 2.5, bump: 0.018, mottle: 0.16, threads: 0.6, coat: 0.75, rough: 0.38 },
  bladder: { size: 3, bump: 0.012, mottle: 0.14, threads: 0.5, coat: 0.75, rough: 0.38 },
  rectum: { size: 3, bump: 0.016, mottle: 0.16, threads: 0.4, coat: 0.7, rough: 0.4 },
  uterus: { size: 3, bump: 0.012, mottle: 0.16, threads: 0.4, coat: 0.75, rough: 0.38 },
  cervix: { size: 3, bump: 0.01, mottle: 0.14, threads: 0.3, coat: 0.75, rough: 0.38 },
  ovaries: { size: 5, bump: 0.02, mottle: 0.14, coat: 0.7, rough: 0.4 },
  vagina: { size: 3, bump: 0.014, mottle: 0.14, threads: 0.3, coat: 0.7, rough: 0.4 },
  prostate: { size: 4, bump: 0.014, mottle: 0.14, coat: 0.65, rough: 0.42 },
  arteries: TUBE, veins: TUBE, lymph: { size: 6, bump: 0.012, mottle: 0.16, coat: 0.6, rough: 0.42 }, nerves: { ...TUBE, bump: 0.008, coat: 0.4 },
};

export const tissueNoise = `
varying vec3 vSpot;
uniform vec4 tissue;
uniform vec2 tissueMore;
float spotHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 spotHash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float spotNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(spotHash(i), spotHash(i + vec3(1, 0, 0)), f.x), mix(spotHash(i + vec3(0, 1, 0)), spotHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(spotHash(i + vec3(0, 0, 1)), spotHash(i + vec3(1, 0, 1)), f.x), mix(spotHash(i + vec3(0, 1, 1)), spotHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// How far a spot is from the edge of its lobule.
float spotCell(vec3 p) {
  vec3 cell = floor(p), f = fract(p);
  float first = 9.0, second = 9.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 at = vec3(float(i), float(j), float(k));
    float d = length(at + 0.15 + 0.7 * spotHash3(cell + at) - f);
    if (d < first) { second = first; first = d; } else if (d < second) second = d;
  }
  return second - first;
}`;

/** Draws a living, moist surface: small bumps, uneven color, lobules or fine vessels, and a wet film on top. */
export function surfaceMaterial(organ: OrganId): MeshPhysicalMaterial | null {
  const look = LOOKS[organ];
  if (!look) return null;
  const m = new MeshPhysicalMaterial({ roughness: look.rough, clearcoat: look.coat, clearcoatRoughness: 0.28 });
  const tissue = { value: new Vector4(look.size, look.bump, look.mottle, look.cells ?? 0) };
  const more = { value: new Vector2(look.threads ?? 0, 0) };
  m.customProgramCacheKey = () => 'tissue';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.tissue = tissue;
    shader.uniforms.tissueMore = more;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${tissueNoise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 spotPlace = vSpot * tissue.x;
// Fades each pattern out before it gets finer than the pixels.
float spotWide = length(fwidth(spotPlace));
float spotClear = 1.0 - smoothstep(0.3, 1.0, spotWide), spotFine = 1.0 - smoothstep(0.12, 0.4, spotWide);
float broad = spotNoise(vSpot * 0.9 + 7.0), medium = spotNoise(spotPlace), fine = spotNoise(spotPlace * 2.7 + 3.0);
float spotHeight = (medium - 0.5) * 0.7 * spotClear + (fine - 0.5) * 0.45 * spotFine;
float spotTone = (broad - 0.5) * 1.1 + (medium - 0.5) * 0.7 * spotClear + (fine - 0.5) * 0.4 * spotFine;
if (tissue.w > 0.0) {
  float body = smoothstep(0.0, 0.3, spotCell(spotPlace));
  spotHeight = mix(spotHeight, body * 0.8 + spotHeight * 0.3, tissue.w * spotClear);
  spotTone += (body - 0.85) * tissue.w * spotClear;
}
diffuseColor.rgb *= 0.88 + spotTone * tissue.z * 1.6;
if (tissueMore.x > 0.0) {
  // Thin branching lines where a slowly varying field crosses its middle.
  vec3 bent = vSpot * 0.85 + 0.35 * vec3(spotNoise(vSpot * 2.3), spotNoise(vSpot * 2.3 + 11.0), spotNoise(vSpot * 2.3 + 23.0));
  float large = abs(spotNoise(bent) - 0.5), small = abs(spotNoise(bent * 2.6 + 5.0) - 0.5);
  float edge = length(fwidth(vSpot));
  float thread = (1.0 - smoothstep(0.012, 0.03 + edge * 0.6, large)) + 0.55 * (1.0 - smoothstep(0.012, 0.04 + edge, small)) * (1.0 - smoothstep(0.05, 0.16, edge));
  thread = clamp(thread, 0.0, 1.0) * (1.0 - smoothstep(0.1, 0.3, edge));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.34, 0.34), thread * tissueMore.x);
  spotHeight += thread * 0.5 * tissueMore.x;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float height = spotHeight * tissue.y;
  vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition);
  vec3 r1 = cross(down, normal), r2 = cross(normal, across);
  float size = dot(across, r1);
  normal = normalize(abs(size) * normal - sign(size) * (dFdx(height) * r1 + dFdy(height) * r2));
}`);
  };
  return m;
}

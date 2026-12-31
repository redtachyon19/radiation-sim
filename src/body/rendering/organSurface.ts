import { BufferAttribute, MeshPhysicalMaterial, type BufferGeometry } from 'three';
import type { Piece } from '../model/layers.ts';
import { tissueNoise } from './surface.ts';

// Positions are anatomical centimetres before the scene rotates into camera space.
// Use the vessel layer as a guide for epicardial fat, including when it is hidden.
const distanceCache = new WeakMap<Float32Array, BufferAttribute>();
export function coronaryDistance(points: Float32Array, vessels: Piece[]): BufferAttribute {
  const cached = distanceCache.get(points);
  if (cached) return cached;
  const branches = vessels.filter(p => /coronary artery|cardiac vein/i.test(p.title) && !/septal/i.test(p.title));
  const distance = new Float32Array(points.length / 3).fill(2);
  for (const { positions: v } of branches) {
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i + 1], z = points[i + 2];
      let best = distance[i / 3] ** 2;
      for (let j = 0; j < v.length; j += 3) {
        const dx = x - v[j], dy = y - v[j + 1], dz = z - v[j + 2];
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      distance[i / 3] = Math.sqrt(best);
    }
  }
  const attribute = new BufferAttribute(distance, 1);
  distanceCache.set(points, attribute);
  return attribute;
}

// Filter the smallest structures as the camera pulls away. Noise is continuous
// across triangle boundaries and does not require a UV atlas or texture seams.
const common = `
float detailAt(float pitch, float footprint) {
  return 1.0 - smoothstep(0.24 * pitch, 0.85 * pitch, footprint);
}
float veinlet(vec3 p, float width) {
  float d = abs(spotNoise(p) - 0.5);
  return 1.0 - smoothstep(0.0, width + 0.0001, d);
}
`;
const base = `
vec3 p = vSpot - vec3(0.,0.,130.);
float px = max(length(fwidth(p)), 0.00001);
float haze = spotNoise(p * 0.49 + 9.7);
float mottling = spotNoise(p * 1.83 + 4.9) - 0.5;
vec3 q = p + 0.17 * vec3(mottling, spotNoise(p * 1.1 + 12.0), spotNoise(p * 1.3 + 3.1));
float fleck = (spotNoise(q * 7.5) - 0.5) * detailAt(0.14, px);
float grain = (spotNoise(p * 26.0) - 0.5) * detailAt(0.04, px);
float relief = 0.002 * grain + 0.004 * fleck;
float glossShift = 0.065 * mottling + 0.08 * fleck;
vec3 pigment;
`;

const muscle = `
// Curved bundles sweep obliquely from the cardiac base towards the apex.
float course = dot(q, vec3(0.51,0.39,0.75)) + 0.035*q.x*q.z + 0.35*haze;
float strands = (spotNoise(vec3(course*13.,p.y*2.,p.x*1.5))-0.5)*detailAt(0.08,px);
pigment = mix(vec3(.117,.011,.019), vec3(.37,.064,.046), clamp(haze+.45*mottling,0.,1.));
pigment *= 1. + .54*strands + .24*fleck;
relief += .005*strands + .009*mottling;
`;

const wall = muscle + `
float cushion = 1. - smoothstep(.035,.34, coronaryGap + .21*mottling + .15*fleck);
float lobule = smoothstep(.01,.34,spotCell(q*4.8 + .39*fleck));
float bead = mix(.65,lobule,detailAt(.3,px));
vec3 lipid = mix(vec3(.46,.197,.072),vec3(.86,.58,.265),.29+.26*bead+.29*haze+.19*fleck);
pigment = mix(pigment,lipid,cushion*.86);
relief += cushion*(.023+.006*bead+.008*fleck);
glossShift += .055*cushion;
`;

const patterns = {
  wall, muscle,
  valve: `
    pigment = mix(vec3(.53,.265,.18),vec3(.87,.64,.46),haze+.24*mottling);
    relief += .004*mottling;
  `,
  liver: `
    // The smooth capsule carries the highlight above finer, granular tissue.
    float tone = clamp(.23+.51*haze+.32*mottling+.24*fleck,0.,1.);
    pigment = mix(vec3(.103,.021,.013),vec3(.263,.063,.033),tone);
    float stipple = (spotNoise(p*15.7)-.5)*detailAt(.067,px);
    pigment *= 1. + .18*grain + .24*stipple;
    relief = .004*mottling + .0012*stipple + .0007*grain;
    glossShift += .05*(haze-.5);
  `,
  lung: `
    // Irregular septal boundaries and sparse pigment under a moist pleura.
    vec3 lobes = q * vec3(.84,.97,.78) + .29*mottling + .07*fleck;
    float gap = spotCell(lobes);
    float seams = (1.-smoothstep(.012,.085,gap))*detailAt(.72,px);
    float dust = smoothstep(.47,.83,spotNoise(q*2.7+17.)+.28*fleck);
    float stipple = smoothstep(.21,.43,fleck+.65*grain);
    float pink = clamp(haze+.41*mottling+.22*fleck,0.,1.);
    pigment = mix(vec3(.255,.091,.123),vec3(.72,.38,.334),pink);
    pigment = mix(pigment,vec3(.056,.042,.063),clamp(seams*(.045+.46*dust)+.61*stipple*dust,0.,.78));
    pigment *= 1.+.32*grain+.32*fleck;
    relief += .015*mottling-.004*seams+.003*grain+.008*fleck;
    glossShift += .05*seams;
  `,
  kidney: `
    float marbling = clamp(.12+.76*haze+.38*mottling+.19*fleck,0.,1.);
    pigment = mix(vec3(.113,.012,.022),vec3(.34,.068,.051),marbling);
    float vessels = veinlet(q*1.47,.036)*smoothstep(.26,.75,spotNoise(q*.83))*detailAt(.16,px);
    pigment *= vec3(1.) - vec3(.17,.49,.34)*vessels;
    pigment *= 1.+.17*grain;
    relief += .003*vessels+.005*mottling;
  `,
  pyramid: `
    vec3 radial = p-vec3(sign(p.x)*4.45,-1.,-9.5);
    float striae = spotNoise(normalize(radial+.0001)*29.+.32*mottling)-.5;
    pigment = mix(vec3(.25,.058,.052),vec3(.53,.20,.14),haze+.28*mottling);
    pigment *= 1.+.39*striae*detailAt(.12,px);
  `,
  collecting: `
    pigment = mix(vec3(.43,.20,.14),vec3(.78,.49,.32),haze+.32*mottling);
    pigment *= 1.+.12*fleck;
  `,
};

type Profile = keyof typeof patterns;
export function profile(piece: Pick<Piece, 'organ' | 'title'>): Profile | null {
  const { organ, title } = piece;
  if (organ === 'heart') return /valve/i.test(title) ? 'valve' : /papillary/i.test(title) ? 'muscle' : 'wall';
  if (organ === 'lungs') return 'lung';
  if (organ === 'liver') return 'liver';
  if (organ === 'kidneys') {
    if (/ureter/i.test(title)) return null;
    if (/pyramid/i.test(title)) return 'pyramid';
    if (/pelvis|caly/i.test(title)) return 'collecting';
    if (/kidney/i.test(title)) return 'kidney';
  }
  return null;
}

const finish: Record<Profile, [number, number, number]> = {
  wall: [.46,.61,.255], muscle: [.51,.39,.32], valve: [.44,.56,.24],
  lung: [.52,.48,.31], liver: [.445,.65,.235], kidney: [.425,.61,.26],
  pyramid: [.53,.28,.34], collecting: [.48,.48,.27],
};

export function organSurface(piece: Piece, geometry: BufferGeometry) {
  const kind = profile(piece);
  if (!kind) return null;
  if (kind === 'wall') geometry.setAttribute('gap', new BufferAttribute(new Float32Array(piece.positions.length/3).fill(2), 1));
  const [roughness, clearcoat, clearcoatRoughness] = finish[kind];
  const m = new MeshPhysicalMaterial({ roughness, clearcoat, clearcoatRoughness });
  m.customProgramCacheKey = () => 'organ-'+kind;
  m.onBeforeCompile = shader => {
    const heart = kind === 'wall';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;'+(heart?'attribute float gap; varying float coronaryGap;':''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;'+(heart?'coronaryGap = gap;':''));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n'+tissueNoise+common+(heart?'varying float coronaryGap;':''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n'+base+patterns[kind]+'\ndiffuseColor.rgb = pigment;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor+glossShift,.24,.68);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 ds = dFdx(-vViewPosition), dt = dFdy(-vViewPosition);
        vec3 u = cross(dt,normal), v = cross(normal,ds);
        float det = dot(ds,u);
        vec3 slope = (dFdx(relief)*u + dFdy(relief)*v) * sign(det)/max(abs(det),1e-10);
        normal = normalize(normal - slope);
      `)
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
        clearcoatNormal = normalize(clearcoatNormal - .32*slope);
      `);
  };
  return m;
}

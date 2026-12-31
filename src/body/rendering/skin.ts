import { DoubleSide, MeshPhysicalMaterial, RepeatWrapping, SRGBColorSpace, ShaderChunk, TextureLoader, Vector2, type Texture, type WebGLRenderer } from 'three';
import type { Sex } from '../model/anatomy.ts';

/**
 * Materials for skin, eyes and hair. The woman's come from the Panam Palmer model by Kenjjoo (@KenjjooNSFW), used with permission.
 * The man's come from the Jason Duval model.
 */
const FILES = import.meta.glob<string>('../data/*/textures/*.webp', { eager: true, query: '?url', import: 'default' });
const urlOf = (sex: Sex, name: string) => FILES[`../data/${sex}/textures/${name}.webp`];

/** Shares of red, green and blue light that the skin keeps. It deepens the models' own colors to a warm brown, the same for both bodies. */
const TONE = [0.77, 0.76, 0.76] as const;

const SKIN = new Set(['head', 'torso', 'legs', 'arms', 'groin']);
const HAIR = new Set(['hair', 'strands', 'brows', 'lashes']);
export const isStrands = (texture: string | null) => !!texture && HAIR.has(texture);

/**
 * Light enters skin and leaves it a little further on, red light furthest. So the edge of a shadow on skin is soft and reddish,
 * and skin without this looks like plastic. Here the light wraps past the edge by a different amount for each color.
 */
const SOFT_LIGHT = ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
  `vec3 wrap = vec3( 0.24, 0.16, 0.13 );
	vec3 softened = clamp( ( dot( geometryNormal, directLight.direction ) + wrap ) / ( ( 1.0 + wrap ) * ( 1.0 + wrap ) ), 0.0, 1.0 );
	reflectedLight.directDiffuse += softened * directLight.color * diffuseBRDF * ( 1.0 - F );`,
);
if (SOFT_LIGHT === ShaderChunk.lights_physical_pars_fragment) throw new Error('three.js changed its lighting code, so the soft skin light no longer applies');

/** Where a shadow falls on skin its edge glows red for the same reason. */
const SOFT_SHADOW = ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap.*: 1\.0);/,
  'directLight.color *= pow( vec3( $1 ), vec3( 0.94, 1.0, 1.02 ) );',
);
if (SOFT_SHADOW === ShaderChunk.lights_fragment_begin) throw new Error('three.js changed its shadow code, so the soft skin shadow no longer applies');

export type Sweat = 'dry' | 'light' | 'wet';
const SWEAT: Record<Sweat, number> = { dry: 0, light: 0.45, wet: 1 };

/** Drops tilt the surface, which is what makes each one catch the light. The tilt comes from how the height changes between pixels. */
const DROPS = `
uniform sampler2D sweatMap;
uniform float sweat;
vec3 overDrops( vec3 normal, vec3 position, float height ) {
	vec3 across = dFdx( position ), up = dFdy( position );
	vec3 a = cross( up, normal ), b = cross( normal, across );
	float size = dot( across, a );
	vec3 slope = sign( size ) * ( dFdx( height ) * a + dFdy( height ) * b );
	return normalize( max( abs( size ), 1e-9 ) * normal - slope );
}
`;

export function setSweat(material: MeshPhysicalMaterial, sweat: Sweat, done: () => void) {
  const wet = material.userData.sweat as { amount: { value: number }; map: { value: Texture | null }; load: (done: () => void) => Texture | null } | undefined;
  if (!wet) return;
  if (sweat !== 'dry') wet.map.value ??= wet.load(done);
  wet.amount.value = SWEAT[sweat];
}

export function texturedMaterial(sex: Sex, texture: string, renderer: WebGLRenderer, environment: Texture, done: () => void, light = false): MeshPhysicalMaterial {
  const loader = new TextureLoader();
  const load = (kind: string, color = false) => {
    const url = urlOf(sex, `${light && kind !== 'sweat' ? 'light-' : ''}${texture}-${kind}`);
    if (!url) return null;
    const map = loader.load(url, done);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (color) map.colorSpace = SRGBColorSpace;
    return map;
  };
  const material = new MeshPhysicalMaterial({ side: DoubleSide, envMap: environment, map: load('color', true) });
  if (SKIN.has(texture)) {
    material.color.setRGB(...TONE);
    material.normalMap = load('relief');
    material.normalScale = new Vector2(0.9, 0.9);
    material.roughnessMap = load('rough');
    material.roughness = 1;
    material.specularIntensity = 0.85;
    // Skin shines twice: broadly from its rough surface, and more sharply from the thin film of oil on it.
    material.clearcoat = 0.22;
    material.clearcoatRoughness = 0.36;
    material.clearcoatNormalMap = material.normalMap;
    material.clearcoatNormalScale = new Vector2(0.7, 0.7);
    material.envMapIntensity = 0.22;
    const wet = { amount: { value: 0 }, map: { value: null as Texture | null }, load: () => load('sweat') };
    material.userData.sweat = wet;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.sweatMap = wet.map;
      shader.uniforms.sweat = wet.amount;
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', SOFT_LIGHT)
        .replace('#include <lights_fragment_begin>', SOFT_SHADOW)
        .replace('void main() {', `${DROPS}\nvoid main() {`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
	vec2 water = sweat > 0.0 ? texture2D( sweatMap, vRoughnessMapUv ).rg : vec2( 0.0 );
	float film = sweat * clamp( 0.3 * sweat + 1.6 * water.r, 0.0, 1.0 );
	roughnessFactor = mix( roughnessFactor, 0.24, 0.7 * film );
	diffuseColor.rgb *= 1.0 - 0.1 * film;`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
	if ( sweat > 0.0 ) {
		normal = overDrops( normal, -vViewPosition, 0.05 * sweat * water.g );
		clearcoatNormal = overDrops( clearcoatNormal, -vViewPosition, 0.09 * sweat * water.g );
	}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
	material.clearcoat = mix( material.clearcoat, 1.0, 0.75 * film );
	material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.13, film );`);
    };
    material.customProgramCacheKey = () => 'soft-skin';
  } else if (HAIR.has(texture)) {
    const long = texture === 'hair' || texture === 'strands';
    material.roughness = long ? 0.5 : 0.9;
    material.specularIntensity = long ? 0.4 : 0;
    material.specularColor.set('#c9a284');
    material.envMapIntensity = 0.25;
    // Smooths the cut edge of each strand with the same samples that smooth the edges of the body.
    material.alphaToCoverage = true;
    material.userData.cut = long ? 0.3 : 0.8;
    material.alphaTest = material.userData.cut;
  } else if (texture === 'eyes') {
    material.roughness = 0.6;
    material.specularIntensity = 0.2;
    material.clearcoat = 0.6;
    material.clearcoatRoughness = 0.05;
    material.envMapIntensity = 0.2;
  } else if (texture.startsWith('section')) {
    // The cut ends of the man's pelvis.
    material.roughness = 0.55;
    material.envMapIntensity = 0.2;
  } else if (texture === 'curls') {
    if (!material.map) material.color.set('#1d140e');
    material.roughness = 0.7;
    material.envMapIntensity = 0.2;
  } else {
    material.color.set('#3a1a18');
    material.roughness = 0.5;
  }
  return material;
}

/** The thin, half see-through edges of the strands, blended over the solid part that the first pass draws. */
export function wispyMaterial(solid: MeshPhysicalMaterial): MeshPhysicalMaterial {
  const wisps = solid.clone();
  wisps.alphaToCoverage = false;
  wisps.alphaTest = 0.02;
  wisps.transparent = true;
  wisps.depthWrite = false;
  return wisps;
}

export function disposeMaterial(material: MeshPhysicalMaterial) {
  material.userData.sweat?.map.value?.dispose();
  material.map?.dispose();
  material.normalMap?.dispose();
  material.roughnessMap?.dispose();
  material.dispose();
}

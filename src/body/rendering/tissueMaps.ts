import { DoubleSide, MeshPhysicalMaterial, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader, type MeshStandardMaterial, type Texture } from 'three';
import type { Piece } from '../model/layers.ts';
import { ORGANS, type OrganId } from '../model/organs.ts';

const files = import.meta.glob<string>('../data/organ-textures/*.jpg', { eager: true, query: '?url', import: 'default' });

// Studio albedos are independent of the high-contrast planning legend.
const natural: Partial<Record<OrganId,string>> = {
  muscle:'#862f2b', fat:'#dfb46f', cartilage:'#d6c9b9', ligaments:'#d9c5a7',
  brain:'#cca8a0', brainstem:'#d6bda8', cord:'#dfcdb1', csf:'#e2d7bd',
  salivary:'#bb8169', tongue:'#ab5855', throat:'#a65a50', thyroid:'#8a4335',
  airway:'#d6b8a3', esophagus:'#b47262', lungs:'#ae7976', heart:'#7b3229',
  liver:'#69271e', gallbladder:'#6c6439', stomach:'#bb7a6c', spleen:'#552332',
  pancreas:'#d7a560', kidneys:'#752926', glands:'#c18a58', bowel:'#bd8271',
  bladder:'#bc8275', rectum:'#995f56', prostate:'#ac7566', testes:'#d1b6a3',
  reproductive:'#955b54', uterus:'#a86056', cervix:'#ba776a', ovaries:'#d7af94',
  vagina:'#a35d56', breasts:'#d2a77c', arteries:'#953e33', veins:'#632e40',
  nerves:'#e1caa4', lymph:'#b68a67', linings:'#d2aa88',
};

export function tissueColor(organ: OrganId) {
  return natural[organ] ?? ORGANS[organ].color;
}

// Map name, physical span in cm, color contribution.
type Sample = readonly [string, number, number];
const bone = ['bone', 5, .43] as const;
const gland = ['gland', 4, .47] as const;
const lining = ['membrane', 5, .58] as const;
const duct = ['mucosa', 3, .38] as const;
const nerve = ['nerve', 6, .52] as const;
const tendon = ['tendon', 5, .55] as const;
const tissues: Partial<Record<OrganId, Sample>> = {
  heart: ['heart', 6, .73], liver: ['liver', 7, .81], lungs: ['lung', 9, .81], kidneys: ['kidney', 5, .52],
  stomach: ['stomach', 7, .77], bowel: ['intestine', 5, .7], rectum: ['colon', 6, .72],
  pancreas: ['pancreas', 5, .85], spleen: ['spleen', 7, .75], gallbladder: ['bile', 5, .77],
  bladder: ['bladder', 6, .74], uterus: ['uterus', 6, .74], cervix: ['uterus', 4, .57],
  brain: ['cortex', 7, .72], brainstem: nerve, cord: nerve, nerves: nerve, glands: gland,
  thyroid: gland, salivary: gland, breasts: gland, cartilage: ['cartilage', 5, .59],
  skull: bone, arms: bone, legs: bone, ribs: bone, femurs: bone, spine: bone, pelvis: bone,
  ligaments: tendon, fat: ['fat', 5, .55], muscle: ['muscle', 6, .46], linings: lining,
  ovaries: ['ovary', 3, .69], prostate: ['prostate', 4, .72], testes: ['tunica', 4, .72],
  reproductive: ['membrane', 4, .48], airway: duct, esophagus: duct, throat: duct, vagina: duct,
  tongue: ['tongue', 3, .66], arteries: ['vessel', 2.6, .8], veins: ['vascular', 2.6, .8],
  lymph: ['membrane', 3, .46],
};

export type BoneFinish = 'bone' | 'titanium';
const osseous = new Set<OrganId>(['skull','spine','ribs','pelvis','femurs','legs','arms']);
export function isBone(organ: OrganId, title: string) {
  if (organ === 'eyes') return /\b(incus|malleus|stapes)\b/i.test(title);
  return osseous.has(organ) && !/tooth|teeth|cartilage|ligament|dis[ck]|meniscus|tendon/i.test(title);
}

export function sampleFor({ organ, title, texture }: Pick<Piece,'organ'|'title'|'texture'>): Sample | undefined {
  if (texture) return;
  // Vessel names include the organ they supply, e.g. colon arteries.
  if (organ === 'arteries' || organ === 'veins') return tissues[organ];
  if (organ === 'eyes') {
    if (isBone(organ,title)) return bone;
    if (/optic/i.test(title)) return ['optic', 6, .52];
    if (/cochlea|semicircular/i.test(title)) return tissues.cartilage;
    return;
  }
  if (/intervertebral dis[ck]/i.test(title)) return tissues.cartilage;
  if (/tooth/i.test(title)) return ['cartilage', 3, .15];
  if (/ligament/i.test(title)) return tendon;
  if (/ureter|urethra|duct|fallopian tube|calyces|cavity of uterus/i.test(title)) return duct;
  if (/valve|pericardium/i.test(title)) return lining;
  if (/renal pyramids/i.test(title)) return ['kidney', 3, .36];
  if (/colon|taenia|appendix/i.test(title)) return ['colon', 6, .68];
  if (/white matter|commissure|fornix|internal capsule|corpus callosum|stria /i.test(title)) return nerve;
  if (organ === 'brain' && !/gyr|lob|cerebellum|insula|precuneus|cortex/i.test(title)) return ['cortex', 5, .29];
  if (/omentum/i.test(title)) return ['fat', 6, .68];
  if (/epididymis|seminal vesicle|tonsil/i.test(title)) return gland;
  return tissues[organ];
}

// The exported organs do not have UVs. Blend three orthogonal projections
// using smooth object-space normals. Reflected repeats prevent hard tile seams.
const projection = `
varying vec3 tissuePosition;
varying vec3 tissueNormal;
uniform sampler2D tissuePhoto;
uniform vec2 photoSettings;
uniform float photoRelief;
vec3 projectTissue() {
  vec3 w = abs(tissueNormal);
  w *= w;
  w *= w;
  w /= max(dot(w,vec3(1.)),.0001);
  vec3 p = tissuePosition / photoSettings.x;
  p += .055*sin(p.zxy*3.3 + .66*sin(p.yzx*4.5));
  return texture2D(tissuePhoto, p.yz).rgb*w.x
       + texture2D(tissuePhoto, p.xz + vec2(.31,.76)).rgb*w.y
       + texture2D(tissuePhoto, p.xy + vec2(.81,.17)).rgb*w.z;
}
`;

// One texture per tissue per scene, even for layers with hundreds of parts.
export class TissueMaps {
  private loader = new TextureLoader();
  private maps = new Map<string, { texture: Texture; ready: boolean; uniforms: Set<Float32Array> }>();
  private closed = false;
  private draw: () => void;
  constructor(draw: () => void) { this.draw = draw; }

  private load(name: string) {
    const existing = this.maps.get(name);
    if (existing) return existing;
    const url = files['../data/organ-textures/'+name+'.jpg'];
    const texture = this.loader.load(url, () => {
      if (this.closed) return;
      entry.ready = true;
      for (const value of entry.uniforms) value[0] = Math.abs(value[0]);
      entry.uniforms.clear();
      this.draw();
    }, undefined, () => console.warn('Using base tissue material for', name));
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = texture.wrapT = MirroredRepeatWrapping;
    texture.anisotropy = 4;
    const entry = { texture, ready: false, uniforms: new Set<Float32Array>() };
    this.maps.set(name, entry);
    return entry;
  }

  apply(piece: Piece, material: MeshStandardMaterial) {
    const sample = sampleFor(piece);
    if (!sample) return;
    const vessel = piece.organ === 'arteries' || piece.organ === 'veins';
    const relief = piece.organ === 'eyes' ? 0 : vessel ? .004 :
      /bone|pancreas|fat|muscle|lung/.test(sample[0]) ? .024 : .012;
    this.bind(material, sample, piece.organ === 'heart' && /wall/i.test(piece.title), !!piece.fibers, relief);
  }

  titanium() {
    const material = new MeshPhysicalMaterial({
      side: DoubleSide, color: '#b6bbc2', metalness: .96, roughness: .32, envMapIntensity: 1.05,
    });
    this.bind(material, ['titanium', 4, .58], false, false);
    return material;
  }

  private bind(material: MeshStandardMaterial, sample: Sample, heart: boolean, fibers: boolean, relief = 0) {
    const [name, span, strength] = sample;
    const entry = this.load(name);
    const vessel = name === 'vessel' || name === 'vascular';
    const settings = new Float32Array([entry.ready ? span : -span, strength]);
    if (!entry.ready) entry.uniforms.add(settings);
    const base = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey() + (vessel ? '-'+name+'-' : '-mapped-') + (heart ? 'epicardium' : fibers ? 'fiber' : 'plain');
    material.customProgramCacheKey = () => cacheKey;
    material.onBeforeCompile = (shader, renderer) => {
      base(shader, renderer);
      // Soften the old synthetic cell pattern under the image-based lobules.
      if (shader.uniforms.tissue) {
        const tissue = shader.uniforms.tissue.value.clone();
        tissue.w *= .36;
        tissue.y *= .72;
        shader.uniforms.tissue = { value: tissue };
      }
      shader.uniforms.photoRelief = { value: relief };
      shader.uniforms.tissuePhoto = { value: entry.texture };
      shader.uniforms.photoSettings = { value: settings };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 tissuePosition; varying vec3 tissueNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntissuePosition = position; tissueNormal = normal;');
      // Apply after the organ shader has supplied pigment and before lighting.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + projection)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float photoHeight = 0.;
          if (photoSettings.x > 0.) {
            vec3 albedo = projectTissue();
            float influence = photoSettings.y${heart ? ' * (1. - cushion*.97)' : fibers ? ' * (1. - sinew)' : ''};
            float value = dot(albedo, vec3(.299,.587,.114));
            // Vessel textures supply local variation, without washing
            // out the underlying venous or arterial pigment.
            ${vessel ? `albedo = diffuseColor.rgb * clamp(albedo / ${name === 'vascular' ? 'vec3(.127,.019,.034)' : 'vec3(.376,.080,.078)'}, .42, 2.1);` : ''}
            diffuseColor.rgb = mix(diffuseColor.rgb, albedo, influence);
            photoHeight = photoRelief * influence * log2(.07 + value);
            roughnessFactor = clamp(roughnessFactor + influence * (value-.25)*.17, .2, .9);
          }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (photoRelief > 0.) {
            vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
            vec3 uPhoto = cross(dy, normal), vPhoto = cross(normal, dx);
            float detPhoto = dot(dx, uPhoto);
            vec3 grad = dFdx(photoHeight)*uPhoto + dFdy(photoHeight)*vPhoto;
            normal = normalize(normal - grad*sign(detPhoto)/max(abs(detPhoto),1.e-9));
          }`);
    };
  }

  dispose() {
    this.closed = true;
    for (const { texture } of this.maps.values()) texture.dispose();
    this.maps.clear();
  }
}

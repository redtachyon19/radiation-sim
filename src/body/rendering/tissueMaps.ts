import { DoubleSide, MeshPhysicalMaterial, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader, type MeshStandardMaterial, type Texture } from 'three';
import type { Piece } from '../model/layers.ts';
import type { OrganId } from '../model/organs.ts';

const files = import.meta.glob<string>('../data/organ-textures/*.jpg', { eager: true, query: '?url', import: 'default' });

// Map name, span in cm, color contribution. Preserve the instructional colors
// on the vascular tree and the underlying fiber fields on skeletal muscle.
type Sample = readonly [string, number, number];
const bone = ['bone', 5, .43] as const;
const gland = ['gland', 4, .47] as const;
const lining = ['membrane', 5, .58] as const;
const duct = ['mucosa', 3, .38] as const;
const nerve = ['nerve', 6, .52] as const;
const tendon = ['tendon', 5, .55] as const;
const tissues: Partial<Record<OrganId, Sample>> = {
  heart: ['heart', 6, .73], liver: ['liver', 7, .81], lungs: ['lung', 9, .81], kidneys: ['kidney', 5, .76],
  stomach: ['stomach', 7, .77], bowel: ['intestine', 5, .7], rectum: ['colon', 6, .72],
  pancreas: ['pancreas', 5, .74], spleen: ['spleen', 7, .75], gallbladder: ['bile', 5, .77],
  bladder: ['bladder', 6, .74], uterus: ['uterus', 6, .74], cervix: ['uterus', 4, .57],
  brain: ['cortex', 7, .72], brainstem: nerve, cord: nerve, nerves: nerve, glands: gland,
  thyroid: gland, salivary: gland, breasts: gland, cartilage: ['cartilage', 5, .59],
  skull: bone, arms: bone, legs: bone, ribs: bone, femurs: bone, spine: bone, pelvis: bone,
  ligaments: tendon, fat: ['fat', 5, .55], muscle: ['muscle', 7, .34], linings: lining,
  ovaries: ['ovary', 3, .69], prostate: ['prostate', 4, .72], testes: ['tunica', 4, .72],
  reproductive: ['vascular', 4, .52], airway: duct, esophagus: duct, throat: duct, vagina: duct,
  tongue: ['tongue', 3, .66], arteries: ['vessel', 4, .24], veins: ['vessel', 4, .19],
  lymph: ['membrane', 4, .22],
};

export type BoneFinish = 'bone' | 'titanium';
const osseous = new Set<OrganId>(['skull','spine','ribs','pelvis','femurs','legs','arms']);
export function isBone(organ: OrganId, title: string) {
  if (organ === 'eyes') return /\b(incus|malleus|stapes)\b/i.test(title);
  return osseous.has(organ) && !/tooth|teeth|cartilage|ligament|dis[ck]|meniscus|tendon/i.test(title);
}

export function sampleFor({ organ, title, texture }: Pick<Piece,'organ'|'title'|'texture'>): Sample | undefined {
  if (texture) return;
  if (organ === 'eyes') {
    if (isBone(organ,title)) return bone;
    if (/optic/i.test(title)) return nerve;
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
    this.bind(material, sample, piece.organ === 'heart' && /wall/i.test(piece.title), !!piece.fibers);
  }

  titanium() {
    const material = new MeshPhysicalMaterial({
      side: DoubleSide, color: '#b6bbc2', metalness: .96, roughness: .32, envMapIntensity: 1.05,
    });
    this.bind(material, ['titanium', 4, .58], false, false);
    return material;
  }

  private bind(material: MeshStandardMaterial, sample: Sample, heart: boolean, fibers: boolean) {
    const [name, span, strength] = sample;
    const entry = this.load(name);
    const settings = new Float32Array([entry.ready ? span : -span, strength]);
    if (!entry.ready) entry.uniforms.add(settings);
    const base = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey() + '-mapped-' + (heart ? 'epicardium' : fibers ? 'fiber' : 'plain');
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
      shader.uniforms.tissuePhoto = { value: entry.texture };
      shader.uniforms.photoSettings = { value: settings };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 tissuePosition; varying vec3 tissueNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntissuePosition = position; tissueNormal = normal;');
      // Apply after the organ shader has supplied pigment and before lighting.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + projection)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          if (photoSettings.x > 0.) {
            vec3 albedo = projectTissue();
            float influence = photoSettings.y${heart ? ' * (1. - cushion*.97)' : fibers ? ' * (1. - sinew)' : ''};
            float value = dot(albedo, vec3(.299,.587,.114));
            diffuseColor.rgb = mix(diffuseColor.rgb, albedo, influence);
            roughnessFactor = clamp(roughnessFactor + influence * (value-.25)*.17, .2, .9);
          }`);
    };
  }

  dispose() {
    this.closed = true;
    for (const { texture } of this.maps.values()) texture.dispose();
    this.maps.clear();
  }
}

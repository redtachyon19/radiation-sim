import { DoubleSide, MeshPhysicalMaterial, MirroredRepeatWrapping, SRGBColorSpace, type MeshStandardMaterial, type Texture } from 'three';
import { loadTexture } from './loadTexture.ts';
import { sampleFor, type Sample } from '../model/textureNames.ts';
export { sampleFor, isBone } from '../model/textureNames.ts';
import type { Piece } from '../model/layers.ts';
import { ORGANS, type OrganId } from '../model/organs.ts';

const files = import.meta.glob<string>('../data/organ-textures/*.jpg', { eager: true, query: '?url', import: 'default' });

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

export type BoneFinish = 'bone' | 'titanium';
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

export class TissueMaps {
  private maps = new Map<string, { texture: Texture; ready: boolean; uniforms: Set<Float32Array> }>();
  private closed = false;
  private draw: () => void;
  private read: typeof loadTexture;
  constructor(draw: () => void, read = loadTexture) { this.draw = draw; this.read = read; }

  private load(name: string) {
    const existing = this.maps.get(name);
    if (existing) return existing;
    const url = files['../data/organ-textures/'+name+'.jpg'];
    const texture = this.read(url, () => {
      if (this.closed) return;
      entry.ready = true;
      for (const value of entry.uniforms) value[0] = Math.abs(value[0]);
      entry.uniforms.clear();
      this.draw();
    }, () => console.warn('Using base tissue material for', name));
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
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + projection)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float photoHeight = 0.;
          if (photoSettings.x > 0.) {
            vec3 albedo = projectTissue();
            float influence = photoSettings.y${heart ? ' * (1. - cushion*.97)' : fibers ? ' * (1. - sinew)' : ''};
            float value = dot(albedo, vec3(.299,.587,.114));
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

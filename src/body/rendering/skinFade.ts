import {
  ConstantAlphaFactor, CustomBlending, FramebufferTexture, MathUtils, OneMinusConstantAlphaFactor,
  NoBlending, ShaderMaterial, Vector2, type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SkinStyle } from './BodyScene.tsx';

export type Reveal = 'fade' | 'skin' | 'bones' | 'vessels';
const durations = { fade: 420, skin: 580, bones: 530, vessels: 630 };

export const FAINT_OPACITY = 0.14;

// Blend the last displayed frame over the live scene. Both endpoints use
// their normal depth, hair coverage and shadow settings throughout.
export function createSkinFade(renderer: WebGLRenderer) {
  let preview = false;
  let frame: FramebufferTexture | null = null;
  let previous: number | undefined;
  let amount = 0;
  let from = 0;
  let elapsed = 0;
  let duration = 0;
  const material = new ShaderMaterial({
    uniforms: { sourceFrame: { value: null } },
    depthTest: false, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendSrc: ConstantAlphaFactor, blendDst: OneMinusConstantAlphaFactor,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D sourceFrame;
      void main() { gl_FragColor = texelFetch(sourceFrame, ivec2(gl_FragCoord.xy), 0); }`,
  });
  const quad = new FullScreenQuad(material);

  // Use the same two rendered poses for every toggle. Unchanged anatomy
  // remains stationary and overlapping structures keep their normal depth.
  let reveal: Reveal | null = null;
  let destination: FramebufferTexture | null = null;
  const mask = new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: {
      before: material.uniforms.sourceFrame, after: { value: null },
      origin: { value: new Vector2() }, extent: { value: 1 },
      progress: { value: 0 }, direction: { value: 1 }, mode: { value: 0 },
    },
    vertexShader: material.vertexShader,
    fragmentShader: `uniform sampler2D before, after;
      uniform vec2 origin;
      uniform float extent, progress, direction;
      uniform int mode;
      void main() {
        vec2 delta = gl_FragCoord.xy - origin;
        float d = mode == 1 ? 0.5 - delta.x / extent :
                  mode == 2 ? 0.5 - delta.y / extent : length(delta) / extent;
        float edge = mode == 1 ? 0.035 : 0.22;
        float t = mix(-edge, 1.0 + edge, progress);
        d = clamp(direction > 0.0 ? d : 1.0 - d, 0.0, 1.0);
        float alpha = mode == 0 ? progress : smoothstep(d - edge, d + edge, t);
        ivec2 pixel = ivec2(gl_FragCoord.xy);
        gl_FragColor = mix(texelFetch(before, pixel, 0), texelFetch(after, pixel, 0), alpha);
      }`,
  });
  const masked = new FullScreenQuad(mask);

  function snapshot() {
    const { width, height } = renderer.domElement;
    frame ??= new FramebufferTexture(width, height);
    renderer.copyFramebufferToTexture(frame);
    material.uniforms.sourceFrame.value = frame;
    material.blendAlpha = 1;
    previous = undefined;
    elapsed = 0;
  }

  function toggle(kind: Reveal, showing: boolean, x: number, y: number, extent: number) {
    snapshot();
    reveal = kind;
    duration = durations[kind];
    mask.uniforms.origin.value.set(x, y);
    mask.uniforms.extent.value = extent;
    mask.uniforms.direction.value = showing ? 1 : -1;
    mask.uniforms.mode.value = kind === 'fade' ? 0 : kind === 'skin' ? 1 : kind === 'bones' ? 2 : 3;
  }

  function cancel() {
    reveal = null;
    destination?.dispose();
    destination = null;
    mask.uniforms.after.value = null;
    frame?.dispose();
    frame = null;
    material.uniforms.sourceFrame.value = null;
    previous = undefined;
    elapsed = 0;
  }

  function target(skin: SkinStyle, nextPreview: boolean, reducedMotion: boolean, exploring = false) {
    const sweep = skin === 'half' && !exploring;
    if (reducedMotion || sweep || reveal) cancel();
    if (preview === nextPreview) return;
    preview = nextPreview;
    if (reducedMotion || sweep || (!preview && skin === 'faint')) return;

    // On reversal, sample the current composite rather than either endpoint.
    from = frame ? amount : Number(!preview);
    const remaining = Math.abs(Number(preview) - from);
    amount = from;
    snapshot();
    duration = (preview ? 450 : 520) * Math.sqrt(remaining);
  }

  // A stationary toggle only needs two full 3D renders. Reuse them between
  // frames until a camera, texture or layer change invalidates the destination.
  function cached() {
    return !!reveal && !!destination;
  }

  function composite(now: number, waiting = false, rendered = true) {
    if (!frame) return false;
    if (previous !== undefined && !(waiting && reveal)) elapsed += Math.min(now - previous, 48);
    previous = now;
    if (elapsed >= duration) {
      cancel();
      return false;
    }
    const k = MathUtils.smootherstep(elapsed, 0, duration);
    if (!reveal) amount = MathUtils.lerp(from, Number(preview), k);
    if (reveal && rendered) {
      const { width, height } = renderer.domElement;
      destination ??= new FramebufferTexture(width, height);
      renderer.copyFramebufferToTexture(destination);
      mask.uniforms.after.value = destination;
    }
    mask.uniforms.progress.value = reveal === 'fade' ? k : MathUtils.smoothstep(elapsed, 0, duration);
    material.blendAlpha = 1 - k;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { (reveal ? masked : quad).render(renderer); } finally { renderer.autoClear = clear; }
    return true;
  }

  function dispose() {
    cancel();
    masked.dispose();
    mask.dispose();
    material.dispose();
    quad.dispose();
  }

  return { target, toggle, cached, composite, cancel, dispose };
}

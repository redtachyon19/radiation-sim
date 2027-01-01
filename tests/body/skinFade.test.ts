import { expect, it, vi } from 'vitest';
import type { Mesh, ShaderMaterial, WebGLRenderer } from 'three';
import { createSkinFade } from '../../src/body/rendering/skinFade.ts';

it('starts at the displayed frame, reverses without jumping and eases into full skin', () => {
  const blends: number[] = [];
  const renderer = {
    domElement: { width: 800, height: 600 },
    autoClear: true,
    copyFramebufferToTexture: vi.fn(),
    render: (quad: Mesh) => blends.push((quad.material as ShaderMaterial).blendAlpha),
  };
  const fade = createSkinFade(renderer as unknown as WebGLRenderer);
  fade.target('faint', true, false);
  for (let t = 1000; t <= 1225; t += 25) fade.composite(t);
  expect(blends[0]).toBe(1);
  expect(blends.at(-1)).toBeCloseTo(0.5);
  fade.target('solid', false, false);
  expect(renderer.copyFramebufferToTexture).toHaveBeenCalledTimes(2);
  fade.composite(1400);
  expect(blends.at(-1)).toBe(1);
  for (let t = 1425; t <= 1800; t += 25) fade.composite(t);
  expect(blends.at(-1)).toBeLessThan(0.01);
  expect(fade.composite(1825)).toBe(false);
  expect(renderer.autoClear).toBe(true);
  fade.target('faint', true, true);
  expect(fade.composite(1850)).toBe(false);
  fade.dispose();
});

it.each(['half', 'solid'] as const)('crossfades between Transparent and %s in Anatomy', (skin) => {
  const renderer = {
    domElement: { width: 800, height: 600 },
    autoClear: true,
    copyFramebufferToTexture: vi.fn(),
    render: vi.fn(),
  };
  const fade = createSkinFade(renderer as unknown as WebGLRenderer);
  fade.target(skin, false, false, true);
  fade.target('faint', true, false, true);
  expect(fade.composite(0)).toBe(true);
  for (let t = 25; t <= 500; t += 25) fade.composite(t);
  expect(fade.composite(525)).toBe(false);
  fade.target(skin, false, false, true);
  expect(fade.composite(550)).toBe(true);
  expect(renderer.copyFramebufferToTexture).toHaveBeenCalledTimes(2);
  fade.dispose();
});

it.each(['fade', 'skin', 'bones', 'vessels'] as const)('reverses a %s toggle from the visible frame', (kind) => {
  const renderer = {
    domElement: { width: 800, height: 600 },
    autoClear: true,
    copyFramebufferToTexture: vi.fn(),
    render: vi.fn(),
  };
  const fade = createSkinFade(renderer as unknown as WebGLRenderer);
  fade.toggle(kind, true, 400, 300, 500);
  expect(fade.composite(0)).toBe(true);
  expect(fade.cached()).toBe(true);
  for (let t = 30; t <= 750; t += 30) expect(fade.composite(t, true, false)).toBe(true);
  for (let t = 780; t <= 960; t += 30) fade.composite(t, false, false);
  expect(renderer.copyFramebufferToTexture).toHaveBeenCalledTimes(2);
  fade.toggle(kind, false, 400, 300, 500);
  expect(fade.composite(980)).toBe(true);
  expect(renderer.copyFramebufferToTexture).toHaveBeenCalledTimes(4);
  for (let t = 1000; t <= 1700; t += 25) fade.composite(t, false, false);
  expect(fade.cached()).toBe(false);
  expect(renderer.autoClear).toBe(true);
  fade.dispose();
});

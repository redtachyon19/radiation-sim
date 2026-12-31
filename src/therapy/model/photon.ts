import { AIR, MATERIALS, relativeElectronDensity } from '../../body/model/materials.ts';
import type { Volume } from '../../body/model/voxels.ts';
import {
  DENSITY, MEAN_MEV, SPECTRUM_6MV, pathToSource, projectPoint, sampleAperture, voxelCenter, waterAttenuation,
  type Aperture, type BeamFrame, type Vec3,
} from './beam.ts';
import kernel from './kernel.json' with { type: 'json' };

const ELECTRON_DENSITY = Float64Array.from(relativeElectronDensity);
const DEPTH_STEP = 0.1;

const releasedPerGram = Float64Array.from({ length: 2000 }, (_, i) => {
  const { mev, number } = SPECTRUM_6MV;
  const total = number.reduce((a, b) => a + b, 0);
  return mev.reduce((s, e, k) => {
    const mu = waterAttenuation(e);
    return s + (number[k] / total) * (e / MEAN_MEV) * mu * Math.exp(-mu * i * DEPTH_STEP);
  }, 0);
});

export function releasedEnergy(volume: Volume, frame: BeamFrame, aperture: Aperture): Float32Array {
  const out = new Float32Array(volume.material.length);
  const p = new Float64Array(3);
  const { nx, ny, nz } = volume.grid;
  for (let v = 0; v < nx * ny * nz; v++) {
    const [x, y, z] = voxelCenter(volume, v);
    projectPoint(frame, x, y, z, p);
    const open = sampleAperture(aperture.soft, p[0], p[1]);
    if (open < 1e-4) continue;
    const depth = pathToSource(volume, ELECTRON_DENSITY, frame.source, x, y, z) / DEPTH_STEP;
    const i = Math.floor(depth);
    const base = releasedPerGram[i] + (depth - i) * (releasedPerGram[i + 1] - releasedPerGram[i]);
    out[v] = open * base * (frame.distance / p[2]) ** 2 * ELECTRON_DENSITY[volume.material[v]];
  }
  return out;
}

interface Ray { direction: Vec3; near: number; far: number; nearEnergy: number; farEnergy: number }

const AROUND = [4, 6, 8, 8, 8, 8, 8, 6, 6, 6];

export function transportRays(frame: BeamFrame): Ray[] {
  const { axis: w, side: u } = frame;
  const t: Vec3 = [0, 0, 1];
  return kernel.cones.flatMap((c, p) => {
    const [a, b] = [Math.cos((c.from * Math.PI) / 180), Math.cos((c.to * Math.PI) / 180)];
    const cosine = (a + b) / 2;
    const sine = Math.sqrt(1 - cosine * cosine);
    const n = AROUND[p];
    return Array.from({ length: n }, (_, i): Ray => {
      const phi = (2 * Math.PI * (i + 0.37 + 0.5 * (p % 2))) / n;
      const direction = [0, 1, 2].map((k) => cosine * w[k] + sine * (Math.cos(phi) * u[k] + Math.sin(phi) * t[k])) as Vec3;
      return { direction, near: c.near, far: c.far, nearEnergy: c.nearEnergy / n, farEnergy: c.farEnergy / n };
    });
  });
}

function sweep(volume: Volume, source: Float32Array, energy: Float32Array, ray: Ray): void {
  const { nx, ny, nz, d } = volume.grid;
  const size = [nx, ny, nz];
  const stride = [1, nx, nx * ny];
  const order = [0, 1, 2].sort((a, b) => Math.abs(ray.direction[b]) - Math.abs(ray.direction[a]));
  const [m, a, b] = order[1] < order[2] ? order : [order[0], order[2], order[1]];
  const main = Math.abs(ray.direction[m]);
  const [sa, sb] = [ray.direction[a] / main, ray.direction[b] / main];
  const forward = ray.direction[m] > 0;
  const length = d / main;
  const [nm, na, nb] = [size[m], size[a], size[b]];
  const [reachA, reachB] = [Math.ceil(Math.abs(sa) * nm) + 1, Math.ceil(Math.abs(sb) * nm) + 1];
  const wide = na + 2 * reachA;
  const nearState = new Float32Array(wide * (nb + 2 * reachB));
  const farState = new Float32Array(nearState.length);
  const count = MATERIALS.length;
  const [nearPass, farPass, nearStay, farStay] = [0, 0, 0, 0].map(() => new Float32Array(count));
  for (let k = 0; k < count; k++) {
    const path = ELECTRON_DENSITY[k] * length;
    nearPass[k] = Math.exp(-ray.near * path);
    farPass[k] = Math.exp(-ray.far * path);
    nearStay[k] = (ray.nearEnergy * (1 - nearPass[k])) / (ray.near * path);
    farStay[k] = (ray.farEnergy * (1 - farPass[k])) / (ray.far * path);
  }
  const { material } = volume;
  for (let step = 0; step < nm; step++) {
    const layer = (forward ? step : nm - 1 - step) * stride[m];
    const shiftA = reachA - Math.round(step * sa);
    const shiftB = reachB - Math.round(step * sb);
    for (let j = 0; j < nb; j++) {
      let v = layer + j * stride[b];
      let line = (j + shiftB) * wide + shiftA;
      for (let i = 0; i < na; i++, v += stride[a], line++) {
        const released = source[v];
        const near = nearState[line];
        const far = farState[line];
        if (released === 0 && near + far < 1e-9) continue;
        const k = material[v];
        const nearOut = near * nearPass[k] + released * nearStay[k];
        const farOut = far * farPass[k] + released * farStay[k];
        energy[v] += near + far + released * (ray.nearEnergy + ray.farEnergy) - nearOut - farOut;
        nearState[line] = nearOut;
        farState[line] = farOut;
      }
    }
  }
}

export function photonDose(volume: Volume, frame: BeamFrame, aperture: Aperture): Float32Array {
  const released = releasedEnergy(volume, frame, aperture);
  const energy = new Float32Array(released.length);
  for (const ray of transportRays(frame)) sweep(volume, released, energy, ray);
  for (let v = 0; v < energy.length; v++) energy[v] = volume.material[v] === AIR ? 0 : energy[v] / DENSITY[volume.material[v]];
  return energy;
}

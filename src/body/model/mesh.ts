export interface Mesh { positions: Float32Array; indices: Uint32Array }

export function surface(values: Float32Array, size: [number, number, number], d: number, origin: [number, number, number]): Mesh {
  const [nx, ny, nz] = size;
  const slot = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = [1, nx, nx * ny];
  const corner = Array.from({ length: 8 }, (_, c) => (c & 1) + ((c >> 1) & 1) * nx + ((c >> 2) & 1) * nx * ny);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    let inside = 0;
    for (let c = 0; c < 8; c++) if (values[v + corner[c]] < 0) inside |= 1 << c;
    if (inside === 0 || inside === 255) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (let a = 0; a < 8; a++) for (let axis = 0; axis < 3; axis++) {
      const b = a | (1 << axis);
      if (b === a || ((inside >> a) & 1) === ((inside >> b) & 1)) continue;
      const [p, q] = [values[v + corner[a]], values[v + corner[b]]];
      const t = p / (p - q);
      for (let m = 0; m < 3; m++) sum[m] += ((a >> m) & 1) + (m === axis ? t : 0);
      n++;
    }
    slot[v] = positions.length / 3;
    positions.push(origin[0] + (i + sum[0] / n) * d, origin[1] + (j + sum[1] / n) * d, origin[2] + (k + sum[2] / n) * d);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    for (let axis = 0; axis < 3; axis++) {
      const p = values[v] < 0;
      if (p === values[v + stride[axis]] < 0) continue;
      const [s, t] = [stride[(axis + 1) % 3], stride[(axis + 2) % 3]];
      const quad = [slot[v], slot[v - s], slot[v - s - t], slot[v - t]];
      if (quad.some((q) => q < 0)) continue;
      const [a, b, c, e] = p ? quad : [quad[0], quad[3], quad[2], quad[1]];
      indices.push(a, b, c, a, c, e);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

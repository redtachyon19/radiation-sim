import { Group, DirectionalLight, HemisphereLight } from 'three';

/** One strong light from the side that casts shadows, a weak fill, and a rim light behind, as in a portrait studio. */
export function studioLights(middle: number): Group {
  const rig = new Group();
  const light = (color: string, strength: number, x: number, y: number, z: number) => {
    const l = new DirectionalLight(color, strength);
    l.position.set(x, middle + y, z);
    l.target.position.set(0, middle, 0);
    rig.add(l, l.target);
    return l;
  };
  const key = light('#fff0e0', 2.7, -215, 125, 120);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.25;
  Object.assign(key.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 100, far: 480 });
  light('#cfdcf0', 0.22, 200, 20, 150);
  light('#e6eeff', 1.8, 150, 90, -210);
  rig.add(new HemisphereLight('#dfe6f2', '#4a3630', 0.22));
  return rig;
}

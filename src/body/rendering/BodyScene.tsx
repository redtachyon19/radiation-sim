import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, Plane, PlaneGeometry, Raycaster, SRGBColorSpace, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ACCENT } from '../../shared/theme.ts';
import { loadLayer } from '../load.ts';
import { TUMORS, type TumorSite } from '../model/anatomy.ts';
import type { LayerName, Piece } from '../model/layers.ts';
import type { Mesh as Surface } from '../model/mesh.ts';
import { ORGANS, type OrganId } from '../model/organs.ts';

export interface Extra { id: string; surface: Surface; color: string; opacity: number }
export interface Picked { organ: OrganId; title: string }
export type SkinStyle = 'solid' | 'half' | 'faint';

interface Stage { body: Group; extras: Group; plane: Mesh; draw: () => void }

const COVER: ReadonlySet<OrganId> = new Set(['skin', 'hair', 'shorts']);
const GLOSS: Partial<Record<OrganId, number>> = { hair: 0.42, eyes: 0.2, shorts: 0.95, skin: 0.62, muscle: 0.55 };
const LAYER_OF: Partial<Record<OrganId, LayerName>> = {
  skin: 'skin', hair: 'skin', shorts: 'shorts', muscle: 'muscles', arteries: 'vessels', veins: 'vessels',
  skull: 'skeleton', spine: 'skeleton', ribs: 'skeleton', pelvis: 'skeleton', femurs: 'skeleton', legs: 'skeleton', arms: 'skeleton',
};
const layerOf = (organ: OrganId): LayerName => LAYER_OF[organ] ?? 'organs';
const LEFT_HALF = new Plane(new Vector3(1, 0, 0), 0);

const geometry = (positions: Float32Array, indices: Uint16Array | Uint32Array) => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setIndex(new BufferAttribute(indices, 1));
  g.computeVertexNormals();
  return g;
};

function pieceMesh(piece: Piece): Mesh {
  const g = geometry(piece.positions, piece.indices);
  const material = new MeshStandardMaterial({ roughness: GLOSS[piece.organ] ?? 0.6, side: DoubleSide });
  if (piece.colors) {
    const linear = new Float32Array(piece.colors.length);
    const c = new Color();
    for (let i = 0; i < linear.length; i += 3) {
      c.setRGB(piece.colors[i] / 255, piece.colors[i + 1] / 255, piece.colors[i + 2] / 255, SRGBColorSpace).toArray(linear, i);
    }
    g.setAttribute('color', new BufferAttribute(linear, 3));
    material.vertexColors = true;
  }
  const mesh = new Mesh(g, material);
  mesh.name = piece.organ;
  mesh.userData = { title: piece.title, painted: !!piece.colors };
  return mesh;
}

export function BodyScene({ tumor = null, visible, selected = null, colors, extras = [], cut = null, focus, skin = 'faint', onPick }: {
  tumor?: TumorSite | null; visible: ReadonlySet<OrganId>; selected?: Picked | null; colors?: Partial<Record<OrganId, string>>;
  extras?: Extra[]; cut?: number | null; focus: [number, number, number, number]; skin?: SkinStyle; onPick?: (p: Picked | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const asked = useRef(new Set<LayerName>());
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current!;
    let renderer: WebGLRenderer;
    try { renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch {
      setFailed('This browser could not start WebGL, which the 3D view needs. Every other view works without it.');
      return;
    }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.localClippingEnabled = true;
    el.prepend(renderer.domElement);
    const scene = new Scene();
    const body = new Group();
    const marks = new Group();
    for (const g of [body, marks]) { g.rotation.x = -Math.PI / 2; scene.add(g); }
    const plane = new Mesh(new PlaneGeometry(70, 34), new MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.22, side: DoubleSide, depthWrite: false }));
    plane.renderOrder = 5;
    marks.add(plane);
    const extraMarks = new Group();
    marks.add(extraMarks);
    const camera = new PerspectiveCamera(28, 1, 5, 1500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(focus[0], focus[2], -focus[1]);
    camera.position.set(focus[0] - focus[3] * 0.3, focus[2] + focus[3] * 0.08, -focus[1] + focus[3] * 0.95);
    controls.update();
    scene.add(new AmbientLight('#dfe8f2', 0.7), new HemisphereLight('#ffffff', '#5a4a44', 1.1));
    const key = new DirectionalLight('#fff4e8', 2.6);
    key.position.set(-70, 230, 190);
    const fill = new DirectionalLight('#cfe0f5', 0.9);
    fill.position.set(150, 90, 120);
    const back = new DirectionalLight('#7fb4e8', 1.2);
    back.position.set(-60, 120, -200);
    scene.add(key, fill, back);
    let id = 0;
    const paint = () => { id = 0; renderer.render(scene, camera); };
    const draw = () => { id ||= requestAnimationFrame(paint); };
    controls.addEventListener('change', draw);
    const observer = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      cancelAnimationFrame(id);
      paint();
    });
    observer.observe(el);
    let start = [0, 0];
    const down = (e: PointerEvent) => { start = [e.clientX, e.clientY]; };
    const up = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) return;
      const box = el.getBoundingClientRect();
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
      const hits = ray.intersectObjects(body.children.filter((c) => c.visible)).filter(({ object, point }) => {
        const clips = ((object as Mesh).material as MeshStandardMaterial).clippingPlanes;
        return !clips?.some((p) => p.distanceToPoint(point) < 0);
      });
      const hit = hits.find((h) => !((h.object as Mesh).material as MeshStandardMaterial).transparent) ?? hits[0];
      pick.current?.(hit ? { organ: hit.object.name as OrganId, title: hit.object.userData.title } : null);
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointerup', up);
    stage.current = { body, extras: extraMarks, plane, draw };
    return () => {
      observer.disconnect(); cancelAnimationFrame(id); controls.dispose();
      scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshStandardMaterial).dispose(); } });
      renderer.dispose(); renderer.domElement.remove(); stage.current = null; asked.current.clear();
    };
  }, []);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const wanted = new Set([...visible].filter((o) => o !== 'tumor').map(layerOf));
    if (visible.has('eyes')) wanted.add('skin');
    for (const name of wanted) {
      if (asked.current.has(name)) continue;
      asked.current.add(name);
      loadLayer(name).then((pieces) => {
        if (stage.current !== s) return;
        for (const piece of pieces) s.body.add(pieceMesh(piece));
        setReady((n) => n + 1);
      }, () => { asked.current.delete(name); if (stage.current === s) setFailed('The body could not be loaded. Check your connection and reload the page.'); });
    }
  }, [visible]);

  useEffect(() => {
    const s = stage.current;
    if (!s || !tumor) return;
    const { center, radii } = TUMORS[tumor];
    const mesh = new Mesh(new SphereGeometry(1, 40, 24), new MeshStandardMaterial({ roughness: 0.6 }));
    mesh.position.set(...center);
    mesh.scale.set(...radii);
    mesh.name = 'tumor';
    mesh.userData = { title: ORGANS.tumor.name, painted: false };
    s.body.add(mesh);
    setReady((n) => n + 1);
    return () => { s.body.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); };
  }, [tumor]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const mesh of s.body.children as Mesh[]) {
      const m = mesh.material as MeshStandardMaterial;
      const organ = mesh.name as OrganId;
      const { title, painted } = mesh.userData as { title: string; painted: boolean };
      const cover = COVER.has(organ);
      const eyeInSkin = organ === 'eyes' && painted;
      const chosen = !cover && selected?.organ === organ && (organ !== 'muscle' || selected.title === title);
      const dim = !!selected && !cover && !COVER.has(selected.organ) && !chosen;
      const faint = cover && skin === 'faint';
      mesh.visible = visible.has(organ) || (eyeInSkin && visible.has('skin') && skin !== 'faint');
      if (title === 'Under the shorts' && visible.has('shorts')) mesh.visible = false;
      if (!painted) m.color.set(colors?.[organ] ?? ORGANS[organ].color);
      m.opacity = faint ? 0.14 : dim ? 0.22 : 1;
      m.transparent = m.opacity < 1;
      m.depthWrite = !m.transparent;
      m.clippingPlanes = cover && skin === 'half' ? [LEFT_HALF] : null;
      m.emissive.set(chosen ? '#3a3020' : '#000000');
      m.needsUpdate = true;
      mesh.renderOrder = faint ? 3 : m.transparent ? 2 : 1;
    }
    s.plane.visible = cut != null;
    s.plane.position.z = cut ?? 0;
    s.draw();
  }, [visible, selected, colors, cut, skin, ready]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const m of [...s.extras.children] as Mesh[]) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); s.extras.remove(m); }
    for (const x of extras) {
      const mesh = new Mesh(geometry(x.surface.positions, x.surface.indices), new MeshStandardMaterial({
        color: x.color, transparent: true, opacity: x.opacity, side: DoubleSide, depthWrite: false, roughness: 0.8,
      }));
      mesh.renderOrder = 4;
      s.extras.add(mesh);
    }
    s.draw();
  }, [extras]);

  return (
    <div className="scene" ref={host} role="img" aria-label="Rotatable 3D model of the body" data-layers={ready}>
      {failed && <p className="notice">{failed}</p>}
      {!failed && ready === 0 && <p className="notice">Loading the body…</p>}
    </div>
  );
}

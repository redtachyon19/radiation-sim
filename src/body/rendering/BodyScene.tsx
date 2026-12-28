import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ACCENT } from '../../shared/theme.ts';
import type { Mesh as Surface } from '../model/mesh.ts';
import { ORGANS, type OrganId } from '../model/organs.ts';
import type { TumorSite } from '../model/phantom.ts';
import type { NamedMesh } from '../worker/meshes.ts';

export interface Extra { id: string; surface: Surface; color: string; opacity: number }

interface Stage { scene: Scene; body: Group; extras: Group; plane: Mesh; draw: () => void; controls: OrbitControls }

const geometry = (s: Surface) => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(s.positions, 3));
  g.setIndex(new BufferAttribute(s.indices, 1));
  g.computeVertexNormals();
  return g;
};

const LABELS = [
  { text: 'Arm: work in progress', at: new Vector3(27, 0, 20) },
  { text: 'Leg: work in progress', at: new Vector3(14, 0, -32) },
];

export function BodyScene({ tumor = null, visible, selected = null, colors, extras = [], cut = null, focus, whole, onPick }: {
  tumor?: TumorSite; visible: ReadonlySet<OrganId>; selected?: string | null; colors?: Partial<Record<OrganId, string>>;
  extras?: Extra[]; cut?: number | null; focus: [number, number, number, number]; whole?: boolean; onPick?: (id: string | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const stage = useRef<Stage | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let renderer: WebGLRenderer;
    try { renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { setFailed(true); return; }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    el.prepend(renderer.domElement);
    const scene = new Scene();
    const body = new Group();
    const marks = new Group();
    for (const g of [body, marks]) { g.rotation.x = -Math.PI / 2; scene.add(g); }
    const plane = new Mesh(new PlaneGeometry(46, 30), new MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.22, side: DoubleSide, depthWrite: false }));
    plane.renderOrder = 5;
    body.add(plane);
    const camera = new PerspectiveCamera(32, 1, 1, 900);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(focus[0], focus[2], -focus[1]);
    camera.position.set(focus[0] + focus[3] * 0.5, focus[2] + focus[3] * 0.16, -focus[1] + focus[3] * 0.92);
    controls.update();
    scene.add(new AmbientLight('#cfe0f2', 1.4));
    const key = new DirectionalLight('#ffffff', 2.4);
    key.position.set(40, 90, 120);
    const back = new DirectionalLight('#7fb4e8', 1.1);
    back.position.set(-60, 20, -100);
    scene.add(key, back);
    let id = 0;
    const paint = () => {
      id = 0;
      renderer.render(scene, camera);
      LABELS.forEach((l, i) => {
        const span = labels.current[i];
        if (!span) return;
        const p = new Vector3(l.at.x, l.at.z, -l.at.y).project(camera);
        span.style.transform = `translate(${((p.x + 1) / 2) * el.clientWidth}px, ${((1 - p.y) / 2) * el.clientHeight}px)`;
      });
    };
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
      const hits = ray.intersectObjects(body.children.filter((c) => c.visible && c.name));
      pick.current?.((hits.find((h) => h.object.name !== 'body') ?? hits[0])?.object.name ?? null);
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointerup', up);
    stage.current = { scene, body, extras: marks, plane, draw, controls };
    return () => {
      observer.disconnect(); cancelAnimationFrame(id); controls.dispose();
      scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshStandardMaterial).dispose(); } });
      renderer.dispose(); renderer.domElement.remove(); stage.current = null;
    };
  }, []);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const worker = new Worker(new URL('../worker/meshes.ts', import.meta.url), { type: 'module' });
    for (const c of s.body.children.filter((m) => m.name)) s.body.remove(c);
    setCount(0);
    worker.onmessage = (e: MessageEvent<NamedMesh>) => {
      const mesh = new Mesh(geometry(e.data), new MeshStandardMaterial({ roughness: 0.65, side: DoubleSide }));
      mesh.name = e.data.id;
      mesh.userData.limb = e.data.limb;
      s.body.add(mesh);
      setCount((n) => n + 1);
    };
    worker.postMessage(tumor);
    return () => worker.terminate();
  }, [tumor]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const mesh of s.body.children as Mesh[]) {
      if (!mesh.name) continue;
      const m = mesh.material as MeshStandardMaterial;
      const limb = mesh.userData.limb as boolean;
      const organ = mesh.name as OrganId;
      const skin = organ === 'body';
      mesh.visible = limb ? !!whole : visible.has(organ);
      m.color.set(limb ? '#6d7680' : colors?.[organ] ?? ORGANS[organ].color);
      const dim = selected && selected !== mesh.name && !skin;
      m.opacity = limb ? 0.32 : skin ? 0.16 : dim ? 0.3 : 1;
      m.transparent = m.opacity < 1;
      m.depthWrite = !m.transparent;
      m.emissive = new Color(selected === mesh.name ? '#2a2a2a' : '#000000');
      mesh.renderOrder = skin || limb ? 3 : m.transparent ? 2 : 1;
    }
    s.plane.visible = cut != null;
    s.plane.position.z = cut ?? 0;
    s.draw();
  }, [visible, selected, colors, cut, whole, count]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const m of [...s.extras.children] as Mesh[]) { m.geometry.dispose(); s.extras.remove(m); }
    for (const x of extras) {
      const mesh = new Mesh(geometry(x.surface), new MeshStandardMaterial({
        color: x.color, transparent: true, opacity: x.opacity, side: DoubleSide, depthWrite: false, roughness: 0.8,
      }));
      mesh.renderOrder = 4;
      s.extras.add(mesh);
    }
    s.draw();
  }, [extras]);

  return (
    <div className="scene" ref={host} role="img" aria-label="Rotatable 3D model of the body">
      {whole && LABELS.map((l, i) => <span key={l.text} className="limb-label" ref={(n) => { labels.current[i] = n; }}><b>{l.text}</b></span>)}
      {failed && <p className="notice">This browser could not start WebGL, which the 3D view needs. Every other view works without it.</p>}
    </div>
  );
}

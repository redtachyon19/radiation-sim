import { TissueMaps, tissueColor, isBone, type BoneFinish } from './tissueMaps.ts';
import { coronaryDistance, organSurface } from './organSurface.ts';
import { studioLights } from './studio';
import { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  NoToneMapping, OrthographicCamera, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, SRGBColorSpace, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer, type MeshPhysicalMaterial, type Texture,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { fit } from '../../shared/Canvas.tsx';
import { ACCENT } from '../../shared/theme.ts';
import { loadLayer, loadPresets } from '../load.ts';
import { tumorOf, type Sex, type TumorSite } from '../model/anatomy.ts';
import type { LayerName, Piece } from '../model/layers.ts';
import type { Mesh as Surface } from '../model/mesh.ts';
import { ORGANS, type OrganId } from '../model/organs.ts';
import { applyPreset, type Presets } from '../model/presets.ts';
import { drawLobules } from './fat.ts';
import { drawFibers } from './fibers.ts';
import { surfaceMaterial } from './surface.ts';
import { disposeMaterial, isStrands, setSweat, texturedMaterial, wispyMaterial, type Sweat } from './skin.ts';

export interface Extra { id: string; surface: Surface; color: string; opacity: number; /** Shown in exactly this color, whatever the light. */ plain?: boolean }
export interface Picked { organ: OrganId; title: string }
export type { Sweat };
export type SkinStyle = 'solid' | 'half' | 'faint';
/** What a small, flat view shows, in cm, and what a click in it does, at so many pixels from the top. */
export interface Flat { width: number; low: number; high: number; onClick: (y: number) => void }

interface Stage {
  sex: Sex; light: boolean; maps: TissueMaps; body: Group; extras: Group; plane: Mesh; draw: () => void; /** Draws once the materials are ready, without stopping the page. */ prepare: () => void; renderer: WebGLRenderer; environment: () => Texture }

const COVER: ReadonlySet<OrganId> = new Set(['skin', 'hair']);
const GLOSS: Partial<Record<OrganId, number>> = { hair: 0.42, eyes: 0.2, skin: 0.62, muscle: 0.55, fat: 0.5 };
const LAYER_OF: Partial<Record<OrganId, LayerName>> = {
  skin: 'skin', hair: 'skin', fat: 'fat', muscle: 'muscles', arteries: 'vessels', veins: 'vessels', nerves: 'vessels', lymph: 'vessels', ligaments: 'skeleton',
  skull: 'skeleton', spine: 'skeleton', ribs: 'skeleton', cartilage: 'skeleton', pelvis: 'skeleton', femurs: 'skeleton', legs: 'skeleton', arms: 'skeleton',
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

function pieceMesh(piece: Piece, s: Stage, natural: boolean): Mesh {
  if (piece.texture && piece.uv && piece.normals) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(piece.positions, 3));
    g.setAttribute('normal', new BufferAttribute(piece.normals, 3, true));
    g.setAttribute('uv', new BufferAttribute(piece.uv, 2));
    g.setIndex(new BufferAttribute(piece.indices, 1));
    const mesh = new Mesh(g, texturedMaterial(s.sex, piece.texture, s.renderer, s.environment(), s.draw, s.light));
    mesh.name = piece.organ;
    mesh.userData = { title: piece.title, painted: true, texture: piece.texture };
    if (isStrands(piece.texture)) {
      const wisps = new Mesh(g, wispyMaterial(mesh.material as MeshPhysicalMaterial));
      wisps.name = mesh.name;
      wisps.userData = mesh.userData;
      wisps.renderOrder = 2;
      mesh.add(wisps);
    }
    return mesh;
  }
  const g = geometry(piece.positions, piece.indices);
  if (piece.texture && piece.uv) {
    // An organ that is seen from outside as well, so it looks like the skin there.
    g.setAttribute('uv', new BufferAttribute(piece.uv, 2));
    const mesh = new Mesh(g, texturedMaterial(s.sex, piece.texture, s.renderer, s.environment(), s.draw, s.light));
    mesh.name = piece.organ;
    mesh.userData = { title: piece.title, painted: true, texture: piece.texture };
    return mesh;
  }
  // The light body leaves out the close-up detail of the tissues.
  const detailed = natural && !s.light && !piece.colors ? organSurface(piece, g) : null;
  const wet = piece.colors ? null : detailed ?? surfaceMaterial(piece.organ);
  const material: MeshStandardMaterial = wet ?? new MeshStandardMaterial({ roughness: GLOSS[piece.organ] ?? 0.6 });
  material.side = DoubleSide;
  if (piece.fibers) {
    g.setAttribute('fiber', new BufferAttribute(piece.fibers, 4));
    drawFibers(material);
  }
  if (piece.organ === 'fat') drawLobules(material);
  if (piece.colors) {
    const linear = new Float32Array(piece.colors.length);
    const c = new Color();
    for (let i = 0; i < linear.length; i += 3) {
      c.setRGB(piece.colors[i] / 255, piece.colors[i + 1] / 255, piece.colors[i + 2] / 255, SRGBColorSpace).toArray(linear, i);
    }
    g.setAttribute('color', new BufferAttribute(linear, 3));
    material.vertexColors = true;
  }
  if (natural && !s.light) s.maps.apply(piece, material);
  const mesh = new Mesh(g, material);
  mesh.name = piece.organ;
  mesh.userData = { title: piece.title, painted: !!piece.colors, wet: !!wet };
  if (natural && isBone(piece.organ, piece.title)) mesh.userData.bone = material;
  return mesh;
}

export function BodyScene({ sex, boneFinish = 'bone', tumor = null, visible, selected = null, colors, extras = [], cut = null, focus, skin: look, sweat = 'dry', preset = null, onPick, flat }: {
  sex: Sex; boneFinish?: BoneFinish; tumor?: TumorSite | null; visible: ReadonlySet<OrganId>; selected?: Picked | null; colors?: Partial<Record<OrganId, string>>;
  extras?: Extra[]; cut?: number | null; focus: [number, number, number, number]; sweat?: Sweat;
  /** Without a style the skin is faint and the light is plain. With one, the studio light is on, whatever is shown. */ skin?: SkinStyle;
  /** Where he is between his Flaccid and Erect presets, from 0 to 1. */ preset?: number | null; onPick?: (p: Picked | null) => void;
  /** Draws the light body without perspective, and it only turns left and right. So a height on the body is always at the same height on the screen. */ flat?: Flat;
}) {
  const skin = look ?? 'faint';
  const lit = look !== undefined;
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const click = useRef(flat?.onClick);
  click.current = flat?.onClick;
  const asked = useRef(new Set<LayerName>());
  const [ready, setReady] = useState(0);
  const [presets, setPresets] = useState<Presets | null>(null);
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
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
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
    const camera = flat ? new OrthographicCamera(-1, 1, 1, -1, 5, 1500) : new PerspectiveCamera(28, 1, 5, 1500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(focus[0], focus[2], -focus[1]);
    if (flat) {
      controls.target.set(0, (flat.low + flat.high) / 2, 0);
      camera.position.set(0, controls.target.y, 300);
      controls.minPolarAngle = controls.maxPolarAngle = Math.PI / 2;
      controls.enableZoom = controls.enablePan = false;
      renderer.domElement.style.touchAction = 'pan-y';
    } else camera.position.set(focus[0] - focus[3] * 0.3, focus[2] + focus[3] * 0.08, -focus[1] + focus[3] * 0.95);
    controls.update();
    const even = new Group();
    even.add(new AmbientLight('#dfe8f2', 0.7), new HemisphereLight('#ffffff', '#5a4a44', 1.1));
    const key = new DirectionalLight('#fff4e8', 2.6);
    key.position.set(-70, 230, 190);
    const fill = new DirectionalLight('#cfe0f5', 0.9);
    fill.position.set(150, 90, 120);
    const back = new DirectionalLight('#7fb4e8', 1.2);
    back.position.set(-60, 120, -200);
    even.add(key, fill, back);
    const rig = studioLights(focus[2]);
    // The light never depends on which parts are shown.
    even.visible = !lit;
    rig.visible = lit;
    renderer.toneMapping = lit ? ACESFilmicToneMapping : NoToneMapping;
    scene.add(even, rig);
    let id = 0;
    let busy = false;
    let again = false;
    const paint = () => {
      id = 0;
      // Drawing now would make the page wait for the graphics card.
      if (busy) return;
      // The studio turns with the camera, so she is lit from the side whichever way she is seen.
      rig.rotation.y = controls.getAzimuthalAngle();
      renderer.render(scene, camera);
    };
    const draw = () => { id ||= requestAnimationFrame(paint); };
    const prepare = () => {
      if (busy) { again = true; return; }
      busy = true;
      const done = () => {
        busy = false;
        if (!stage.current) return;
        if (again) { again = false; prepare(); } else draw();
      };
      renderer.compileAsync(scene, camera).then(done, done);
    };
    controls.addEventListener('change', draw);
    const observer = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      if (camera instanceof OrthographicCamera) {
        const { scale } = fit(el.clientWidth, el.clientHeight, flat!.width, flat!.high - flat!.low);
        [camera.left, camera.right, camera.top, camera.bottom] = [-el.clientWidth, el.clientWidth, el.clientHeight, -el.clientHeight].map((v) => v / 2 / Math.max(scale, 1e-3));
      } else camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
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
      if (click.current) { click.current(e.clientY - box.top); return; }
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
    let surroundings: Texture | null = null;
    const environment = () => {
      if (!surroundings) {
        const maker = new PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        surroundings = maker.fromScene(room, 0.04).texture;
        room.dispose();
        maker.dispose();
      }
      return surroundings;
    };
    const maps = new TissueMaps(draw);
    stage.current = { sex, light: !!flat, maps, body, extras: extraMarks, plane, draw, prepare, renderer, environment };
    return () => {
      observer.disconnect(); cancelAnimationFrame(id); controls.dispose();
      scene.traverse((o) => { if (o instanceof Mesh) {
        o.geometry.dispose();
        if (o.userData.bone) {
          disposeMaterial(o.userData.bone);
          o.userData.titanium?.dispose();
        } else disposeMaterial(o.material as MeshPhysicalMaterial);
      } });
      maps.dispose();
      surroundings?.dispose();
      (rig.children[0] as DirectionalLight).dispose();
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
      loadLayer(sex, name, s.light).then((pieces) => {
        if (stage.current !== s) return;
        pieces.forEach((piece, part) => {
          // The loaded points are shared between views, so a body that moves gets its own.
          const own = sex === 'male' ? { ...piece, positions: piece.positions.slice(), normals: piece.normals && piece.normals.slice() } : piece;
          const mesh = pieceMesh(own, s, lit);
          if (mesh.geometry.hasAttribute('gap')) {
            loadLayer(sex, 'vessels').then(vessels => {
              if (stage.current !== s) return;
              mesh.geometry.setAttribute('gap', coronaryDistance(own.positions, vessels));
              s.draw();
            }, () => { /* The myocardial material still works without the vessel layer. */ });
          }
          Object.assign(mesh.userData, { layer: name, part, built: piece.positions });
          s.body.add(mesh);
        });
        setReady((n) => n + 1);
      }, () => { asked.current.delete(name); if (stage.current === s) setFailed('The body could not be loaded. Check your connection and reload the page.'); });
    }
  }, [visible]);

  useEffect(() => {
    if (preset === null) return;
    let here = true;
    loadPresets().then((p) => { if (here) setPresets(p); }, () => { if (here) setFailed('The presets could not be loaded. Run: npm run data:pelvis'); });
    return () => { here = false; };
  }, [preset === null]);

  useEffect(() => {
    const s = stage.current;
    if (!s || !presets || preset === null) return;
    for (const mesh of s.body.children as Mesh[]) {
      const { layer, part, built } = mesh.userData;
      // Hidden parts wait until they are shown.
      if (!layer || !visible.has(mesh.name as OrganId)) continue;
      const { position, normal } = mesh.geometry.attributes;
      const turned = normal.array instanceof Int16Array ? normal.array : null;
      if (!applyPreset(presets, layer, part, preset, built, position.array as Float32Array, turned)) continue;
      position.needsUpdate = true;
      if (turned) normal.needsUpdate = true;
      else mesh.geometry.computeVertexNormals();
      mesh.geometry.boundingSphere = null;
    }
    s.draw();
  }, [preset, presets, ready, visible]);

  useEffect(() => {
    const s = stage.current;
    if (!s || !tumor) return;
    const { center, radii } = tumorOf(sex, tumor);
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
      const metal = mesh.userData.bone && boneFinish === 'titanium';
      if (mesh.userData.bone) {
        if (metal) mesh.userData.titanium ??= s.maps.titanium();
        mesh.material = metal ? mesh.userData.titanium : mesh.userData.bone;
      }
      const m = mesh.material as MeshStandardMaterial;
      const organ = mesh.name as OrganId;
      const { title, painted, wet = false, texture = null } = mesh.userData as { title: string; painted: boolean; wet?: boolean; texture?: string | null };
      const cover = COVER.has(organ);
      const eyeInSkin = organ === 'eyes' && painted;
      const chosen = !cover && selected?.organ === organ && (organ !== 'muscle' || selected.title === title);
      const dim = !!selected && !cover && !COVER.has(selected.organ) && !chosen;
      const faint = cover && skin === 'faint';
      mesh.visible = visible.has(organ) || (eyeInSkin && visible.has('skin') && skin !== 'faint');
      // The fat comes as two closed halves, so the half view leaves out one and shows how thick the other is.
      if (organ === 'fat' && skin === 'half') {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        mesh.visible &&= mesh.geometry.boundingSphere!.center.x > 0;
      }
      if (!painted && !metal) m.color.set(colors?.[organ] ?? (lit ? tissueColor(organ) : ORGANS[organ].color));
      m.opacity = faint ? 0.14 : dim ? 0.22 : 1;
      m.transparent = m.opacity < 1;
      m.depthWrite = !m.transparent;
      // In the half view the hidden half of the skin still casts its shadow, so the skin looks just as it does whole.
      // Only exposed anatomy receives contact shadows. The intact half-skin would shadow the cutaway.
      const inside = lit && !cover && !painted;
      mesh.receiveShadow = !m.transparent && (!inside || (organ !== 'eyes' && (skin === 'faint' || !visible.has('skin'))));
      if (!cover && !painted) {
        m.envMap = inside || wet ? s.environment() : null;
        m.envMapIntensity = metal ? 1.05 : !wet ? 0.2 : (m as MeshPhysicalMaterial).clearcoat < 0.2 ? 0.08 : 0.3;
      }
      // Single strands are thinner than the shadow map can draw, and would leave dots on her face.
      mesh.castShadow = !m.transparent && (!isStrands(texture) || texture === 'strands');
      if (isStrands(texture)) {
        m.alphaToCoverage = !m.transparent;
        m.alphaTest = m.transparent ? 0 : m.userData.cut;
        const wisps = mesh.children[0] as Mesh;
        wisps.visible = !m.transparent;
        (wisps.material as MeshStandardMaterial).clippingPlanes = cover && skin === 'half' ? [LEFT_HALF] : null;
      }
      m.clippingPlanes = cover && skin === 'half' ? [LEFT_HALF] : null;
      m.emissive.set(chosen ? '#3a3020' : '#000000');
      setSweat(m as MeshPhysicalMaterial, sweat, s.draw);
      m.needsUpdate = true;
      mesh.renderOrder = faint ? 3 : m.transparent ? 2 : 1;
    }
    s.plane.visible = cut != null;
    s.plane.position.z = cut ?? 0;
    s.prepare();
  }, [visible, selected, colors, cut, skin, sweat, ready, boneFinish]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const m of [...s.extras.children] as Mesh[]) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); s.extras.remove(m); }
    for (const x of extras) {
      const mesh = new Mesh(geometry(x.surface.positions, x.surface.indices), x.plain
        ? new MeshBasicMaterial({ color: x.color, transparent: true, opacity: x.opacity, depthWrite: false, toneMapped: false })
        : new MeshStandardMaterial({ color: x.color, transparent: true, opacity: x.opacity, side: DoubleSide, depthWrite: false, roughness: 0.8 }));
      // In the order given, so that what lies inside is drawn over what surrounds it.
      mesh.renderOrder = 4 + s.extras.children.length / 100;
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

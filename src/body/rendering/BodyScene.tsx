import { createAssembly } from './assembly.ts';
import { loadTexture } from './loadTexture.ts';
import { TissueMaps, tissueColor, isBone, type BoneFinish } from './tissueMaps.ts';
import { coronaryDistance, organSurface } from './organSurface.ts';
import { studioLights } from './studio';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  NoToneMapping, OrthographicCamera, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Plane, Raycaster, SRGBColorSpace, Scene, SphereGeometry, Spherical, Vector2, Vector3, WebGLRenderer, type MeshPhysicalMaterial, type Texture,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { fit } from '../../shared/Canvas.tsx';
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

export interface Extra { id: string; surface: Surface; color: string; opacity: number; plain?: boolean }
export interface Inset { left: number; height: number; distance: number; glide: boolean; down?: number; front?: boolean; homeLeft?: number; onFrame?: (progress: number) => void }
export interface Picked { organ: OrganId; title: string }
export type { Sweat };
export type SkinStyle = 'solid' | 'half' | 'faint';
export interface Flat { width: number; low: number; high: number; onClick: (y: number) => void }

interface Stage {
  intro?: ReturnType<typeof createAssembly>;
  cut: Plane;
  setCover: (half: boolean, animate: boolean) => void;
  sex: Sex; dock: (flat: Flat | undefined) => void; light: boolean; texture: typeof loadTexture; maps: TissueMaps; body: Group; extras: Group; draw: () => void; prepare: () => void; raise: (on: boolean) => void; shift: (inset: Inset) => void; renderer: WebGLRenderer; environment: () => Texture }

const COVER: ReadonlySet<OrganId> = new Set(['skin', 'hair']);
const GLOSS: Partial<Record<OrganId, number>> = { hair: 0.42, eyes: 0.2, skin: 0.62, muscle: 0.55, fat: 0.5 };
const LAYER_OF: Partial<Record<OrganId, LayerName>> = {
  skin: 'skin', hair: 'skin', fat: 'fat', muscle: 'muscles', arteries: 'vessels', veins: 'vessels', nerves: 'vessels', lymph: 'vessels', ligaments: 'skeleton',
  skull: 'skeleton', spine: 'skeleton', ribs: 'skeleton', cartilage: 'skeleton', pelvis: 'skeleton', femurs: 'skeleton', legs: 'skeleton', arms: 'skeleton',
};
const layerOf = (organ: OrganId): LayerName => LAYER_OF[organ] ?? 'organs';
const RAISED = 1.05;
const RAISE_MS = 900;
const GLIDE_MS = 900;
export const FOV = 28;
const GLIDE_TURN = 0.45;
const FULL_COVER = 40; // Outside the model in centimetres.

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
    const mesh = new Mesh(g, texturedMaterial(s.sex, piece.texture, s.renderer, s.environment(), s.draw, s.light, s.texture));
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
    g.setAttribute('uv', new BufferAttribute(piece.uv, 2));
    const mesh = new Mesh(g, texturedMaterial(s.sex, piece.texture, s.renderer, s.environment(), s.draw, s.light, s.texture));
    mesh.name = piece.organ;
    mesh.userData = { title: piece.title, painted: true, texture: piece.texture };
    return mesh;
  }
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

export function BodyScene({ sex, boneFinish = 'bone', tumor = null, visible, selected = null, colors, extras = [], focus, skin: look, sweat = 'dry', preset = null, raised = false, inset = null, onPick, onReady, onFailure, flat, assembly, shared = false }: {
  sex: Sex; boneFinish?: BoneFinish; tumor?: TumorSite | null; visible: ReadonlySet<OrganId>; selected?: Picked | null; colors?: Partial<Record<OrganId, string>>;
  extras?: Extra[]; focus: [number, number, number, number]; sweat?: Sweat;
  skin?: SkinStyle;
  preset?: number | null; onPick?: (p: Picked | null) => void; onReady?: (begin?: () => void) => void; assembly?: (opacity: number) => void; onFailure?: (message: string) => void; raised?: boolean; inset?: Inset | null;
  flat?: Flat; shared?: boolean;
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
  const applied = useRef(0);
  const readyCallback = useRef(onReady);
  readyCallback.current = onReady;
  const [ready, setReady] = useState(0);
  const [presets, setPresets] = useState<Presets | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => { if (failed) onFailure?.(failed); }, [failed, onFailure]);

  useLayoutEffect(() => {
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
    const intro = assembly ? createAssembly(body, el, assembly) : undefined;
    const marks = new Group();
    for (const g of [body, marks]) { g.rotation.x = -Math.PI / 2; scene.add(g); }
    const extraMarks = new Group();
    marks.add(extraMarks);
    const perspective = new PerspectiveCamera(FOV, 1, 5, 1500);
    const orthographic = new OrthographicCamera(-1, 1, 1, -1, 5, 1500);
    let card = flat;
    let camera = card ? orthographic : perspective;
    const controls = new OrbitControls(camera, renderer.domElement);
    const aim = () => {
      perspective.zoom = 1;
      perspective.far = 1500;
      camera = card ? orthographic : perspective;
      controls.object = camera;
      controls.minPolarAngle = card ? Math.PI / 2 : 0;
      controls.maxPolarAngle = card ? Math.PI / 2 : Math.PI;
      controls.enableZoom = controls.enablePan = !card;
      renderer.domElement.style.touchAction = card ? 'pan-y' : 'none';
      if (card) {
        controls.target.set(0, (card.low + card.high) / 2, 0);
        camera.position.set(0, controls.target.y, 300);
      } else {
        controls.target.set(focus[0], focus[2], -focus[1]);
        camera.position.set(focus[0] + focus[3] * (shared ? 0.3 : -0.3), focus[2] + focus[3] * 0.08, -focus[1] + focus[3] * 0.95);
      }
      controls.update();
    };
    aim();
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
    even.visible = !lit;
    rig.visible = lit;
    renderer.toneMapping = lit ? ACESFilmicToneMapping : NoToneMapping;
    scene.add(even, rig);
    let id = 0;
    let width = 0, height = 0;
    let busy = false;
    let again = false;
    let announced = false;
    let textures = 0;
    const texture: typeof loadTexture = (url, done, fallback) => {
      textures++;
      return loadTexture(url, () => {
        textures--;
        done();
      }, () => {
        if (stage.current?.renderer !== renderer) return;
        if (shared && !announced) {
          setFailed('A body texture could not load. Check your connection and try again.');
          return;
        }
        textures--;
        fallback?.();
        draw();
      });
    };
    // Keep the same clipping shader for skin and hair while the cut moves.
    const cut = new Plane(new Vector3(1, 0, 0), skin === 'half' ? 0 : FULL_COVER);
    let sweep: { from: number; to: number; start: number } | null = null;
    const setCover = (half: boolean, animate: boolean) => {
      const to = half ? 0 : FULL_COVER;
      sweep = null;
      if (cut.constant === to) return;
      if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        sweep = { from: cut.constant, to, start: performance.now() };
      } else cut.constant = to;
      draw();
    };
    let afterPaint: (() => void) | undefined;
    const paint = () => {
      id = 0;
      // A queued flight frame must replace the card-sized buffer immediately,
      // even if background shader preparation is still finishing.
      if ((busy && !afterPaint) || !el.clientWidth || !el.clientHeight) return;
      // Changing canvas dimensions clears its pixels. Resize only when the
      // replacement frame can be rendered in the same turn.
      if (width !== el.clientWidth || height !== el.clientHeight) {
        width = el.clientWidth;
        height = el.clientHeight;
        renderer.setSize(width, height);
      }
      const now = performance.now();
      const animating = intro?.advance(now);
      if (sweep) {
        const k = MathUtils.smoothstep(now - sweep.start, 0, 420);
        cut.constant = MathUtils.lerp(sweep.from, sweep.to, k);
        if (k === 1) sweep = null;
      }
      rig.rotation.y = controls.getAzimuthalAngle();
      renderer.render(scene, camera);
      if (animating || sweep) draw();
      if (!announced && !busy && !textures && applied.current > 0 && applied.current === asked.current.size) {
        announced = true;
        readyCallback.current?.(intro && (() => {
          if (stage.current?.intro !== intro) return;
          intro.start();
          draw();
        }));
      }
      const notify = afterPaint;
      afterPaint = undefined;
      notify?.();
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
    const skip = () => { if (intro?.finish()) draw(); };
    if (intro) {
      el.addEventListener('pointerdown', skip, true);
      window.addEventListener('keydown', skip);
    }
    controls.addEventListener('change', draw);
    let lift = 0;
    let rest: number | null = null;
    const settle = () => { cancelAnimationFrame(lift); rest = null; };
    controls.addEventListener('start', settle);
    const raise = (on: boolean) => {
      if (!on && rest === null) return;
      const from = controls.getPolarAngle();
      rest ??= from;
      const to = on ? Math.min(rest, RAISED) : rest;
      const offset = new Vector3();
      const turn = new Spherical();
      const begun = performance.now();
      cancelAnimationFrame(lift);
      const step = (now: number) => {
        const k = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, Math.max(0, now - begun) / RAISE_MS);
        turn.setFromVector3(offset.copy(camera.position).sub(controls.target));
        turn.phi = from + (to - from) * k * k * (3 - 2 * k);
        camera.position.copy(controls.target).add(offset.setFromSpherical(turn));
        controls.update();
        if (k < 1) lift = requestAnimationFrame(step); else if (!on) rest = null;
      };
      lift = requestAnimationFrame(step);
    };
    let left = 0;
    let down = 0;
    let gliding = 0;
    let cardAngle = 0;
    let spot = [focus[2], focus[3]];
    const frame = () => {
      if (!(camera instanceof PerspectiveCamera)) return;
      const [w, h] = [el.clientWidth, Math.max(1, el.clientHeight)];
      camera.aspect = w / h;
      if (left || down) camera.setViewOffset(w, h, -left / 2, -down / 2, w, h); else camera.clearViewOffset();
      camera.updateProjectionMatrix();
    };
    const shift = (next: Inset) => {
      afterPaint = undefined;
      cancelAnimationFrame(gliding);
      // Traverse the same home-to-card camera path backwards on return.
      const returning = next.homeLeft !== undefined;
      const [from, above] = [next.homeLeft ?? left, returning ? 0 : down];
      const initialCover = cut.constant;
      if (next.front) { settle(); sweep = null; }
      const offset = new Vector3();
      const way = new Spherical();
      const moved = next.front || next.height !== spot[0] || next.distance !== spot[1];
      const [low, near] = [controls.target.y, camera.position.distanceTo(controls.target) / perspective.zoom];
      const startZoom = perspective.zoom;
      const [aside, ahead, around, tilt] = [controls.target.x, controls.target.z, controls.getAzimuthalAngle(), controls.getPolarAngle()];
      const place = (progress: number, turn = 0) => {
        const k = returning ? 1 - progress : progress;
        way.setFromVector3(offset.copy(camera.position).sub(controls.target));
        if (next.front) {
          cut.constant = returning
            ? FULL_COVER * MathUtils.smoothstep(progress, 0.4, 1)
            : initialCover * (1 - progress);
          way.theta = around * (1 - k) + (returning ? cardAngle * k : 0);
          way.phi = tilt + (Math.PI / 2 - tilt) * k;
          controls.target.x = aside * (1 - k);
          controls.target.z = ahead * (1 - k);
        } else way.theta += turn;
        if (moved) {
          // Interpolate apparent size, which is proportional to inverse distance.
          // Pull back while zooming in to flatten perspective before docking.
          const zoom = 1 / ((1 - k) / startZoom + k / (next.front ? 24 : 1));
          perspective.zoom = zoom;
          perspective.far = 1500 * zoom;
          way.radius = zoom / ((1 - k) / near + k / next.distance);
          controls.target.y = low + (next.height - low) * k;
        }
        camera.position.copy(controls.target).add(offset.setFromSpherical(way));
        left = from + (next.left - from) * k;
        down = above + ((next.down ?? 0) - above) * k;
        controls.update();
        frame();
        if (next.onFrame) afterPaint = () => next.onFrame?.(progress);
        draw();
      };
      spot = returning ? [focus[2], focus[3]] : [next.height, next.distance];
      if (!next.glide || matchMedia('(prefers-reduced-motion: reduce)').matches) { place(1); return; }
      if (returning) {
        // Paint at the card bounds before the browser presents the larger canvas.
        place(0);
        cancelAnimationFrame(id);
        paint();
      }
      let previous: number | undefined;
      let elapsed = 0;
      let turned = 0;
      const step = (now: number) => {
        // A slow shader or lab setup must not skip the whole glide in one frame.
        const delta = now - (previous ?? now);
        previous = now;
        if (busy) { gliding = requestAnimationFrame(step); return; }
        elapsed += next.front ? Math.min(delta, GLIDE_MS / 5) : delta;
        const t = Math.min(1, elapsed / GLIDE_MS);
        const k = t * t * (3 - 2 * t);
        const turn = Math.sign(next.left - from) * GLIDE_TURN * Math.sin(Math.PI * k);
        place(k, turn - turned);
        turned = turn;
        if (t < 1) gliding = requestAnimationFrame(step);
      };
      gliding = requestAnimationFrame(step);
    };
    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      if (camera instanceof OrthographicCamera) {
        const { scale } = fit(el.clientWidth, el.clientHeight, card!.width, card!.high - card!.low);
        [camera.left, camera.right, camera.top, camera.bottom] = [-el.clientWidth, el.clientWidth, el.clientHeight, -el.clientHeight].map((v) => v / 2 / Math.max(scale, 1e-3));
        camera.updateProjectionMatrix();
      } else frame();
      cancelAnimationFrame(id);
      paint();
    };
    const dock = (next: Flat | undefined) => {
      if (card === next) return;
      cancelAnimationFrame(gliding);
      settle();
      afterPaint = undefined;
      if (card && !next) cardAngle = controls.getAzimuthalAngle();
      card = next;
      if (!card) announced = false;
      left = down = 0;
      spot = [focus[2], focus[3]];
      aim();
      if (card) resize();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    let start = [0, 0];
    const press = (e: PointerEvent) => { start = [e.clientX, e.clientY]; };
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
    renderer.domElement.addEventListener('pointerdown', press);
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
    const maps = new TissueMaps(draw, texture);
    stage.current = { intro, cut, setCover, sex, dock, texture, light: !!flat && !shared, maps, body, extras: extraMarks, draw, prepare, raise, shift, renderer, environment };
    return () => {
      el.removeEventListener('pointerdown', skip, true);
      window.removeEventListener('keydown', skip);
      observer.disconnect(); cancelAnimationFrame(id); cancelAnimationFrame(lift); cancelAnimationFrame(gliding); controls.dispose();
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
      renderer.dispose(); renderer.domElement.remove(); stage.current = null; asked.current.clear(); applied.current = 0;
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
          const own = sex === 'male' ? { ...piece, positions: piece.positions.slice(), normals: piece.normals && piece.normals.slice() } : piece;
          const mesh = pieceMesh(own, s, lit);
          s.intro?.prepare(mesh, name);
          if (mesh.geometry.hasAttribute('gap')) {
            loadLayer(sex, 'vessels').then(vessels => {
              if (stage.current !== s) return;
              mesh.geometry.setAttribute('gap', coronaryDistance(own.positions, vessels));
              s.draw();
            }, () => { });
          }
          Object.assign(mesh.userData, { layer: name, part, built: piece.positions });
          mesh.visible = false;
          s.body.add(mesh);
        });
        setReady((n) => n + 1);
      }).catch(() => { asked.current.delete(name); if (stage.current === s) setFailed('The body could not be loaded. Check your connection and reload the page.'); });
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
      if (organ === 'fat' && skin === 'half') {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        mesh.visible &&= mesh.geometry.boundingSphere!.center.x > 0;
      }
      if (!painted && !metal) m.color.set(colors?.[organ] ?? (lit ? tissueColor(organ) : ORGANS[organ].color));
      m.opacity = faint ? 0.14 : dim ? 0.22 : 1;
      m.transparent = m.opacity < 1;
      m.depthWrite = !m.transparent;
      const inside = lit && !cover && !painted;
      mesh.receiveShadow = !m.transparent && (!inside || (organ !== 'eyes' && (skin === 'faint' || !visible.has('skin'))));
      if (!cover && !painted) {
        m.envMap = inside || wet ? s.environment() : null;
        m.envMapIntensity = metal ? 1.05 : !wet ? 0.2 : (m as MeshPhysicalMaterial).clearcoat < 0.2 ? 0.08 : 0.3;
      }
      mesh.castShadow = !m.transparent && (!isStrands(texture) || texture === 'strands');
      if (isStrands(texture)) {
        m.alphaToCoverage = !m.transparent;
        m.alphaTest = m.transparent ? 0 : m.userData.cut;
        const wisps = mesh.children[0] as Mesh;
        wisps.visible = !m.transparent;
        (wisps.material as MeshStandardMaterial).clippingPlanes = cover && !faint ? [s.cut] : null;
      }
      m.clippingPlanes = cover && !faint ? [s.cut] : null;
      m.emissive.set(chosen ? '#3a3020' : '#000000');
      setSweat(m as MeshPhysicalMaterial, sweat, s.draw);
      m.needsUpdate = true;
      mesh.renderOrder = faint ? 3 : m.transparent ? 2 : 1;
    }
    applied.current = ready;
    s.prepare();
  }, [visible, selected, colors, skin, sweat, ready, boneFinish, tumor]);

  useLayoutEffect(() => { stage.current?.dock(flat); }, [!!flat]);
  useLayoutEffect(() => {
    stage.current?.setCover(skin === 'half', shared && !flat);
  }, [skin, !!flat]);

  useLayoutEffect(() => {
    if (!inset) return;
    if (failed && inset.onFrame) inset.onFrame(1);
    else stage.current?.shift(inset);
  }, [inset, failed]);

  useEffect(() => { stage.current?.raise(raised); }, [raised]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    for (const m of [...s.extras.children] as Mesh[]) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); s.extras.remove(m); }
    for (const x of extras) {
      const mesh = new Mesh(geometry(x.surface.positions, x.surface.indices), x.plain
        ? new MeshBasicMaterial({ color: x.color, transparent: true, opacity: x.opacity, depthWrite: false, toneMapped: false })
        : new MeshStandardMaterial({ color: x.color, transparent: true, opacity: x.opacity, side: DoubleSide, depthWrite: false, roughness: 0.8 }));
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

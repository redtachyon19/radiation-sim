import { readLayer } from '../../src/body/model/layers.ts';
import morphs from './panam-morphs.json' with { type: 'json' };
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export async function preview() {
  const main = document.querySelector('main');
  const aside = document.querySelector('aside');
  aside.innerHTML = `
    <h1>Vagina Editor</h1>
    <p>Drag to orbit, scroll to zoom and right-drag to pan.</p>
    <h2>Shape keys</h2>
    <label>pussyOpen<output></output><input type="range" min="0" max="100" value="19"></label>
    <label>anusOpen<output></output><input type="range" min="0" max="100" value="8"></label>
    <div class="row"><button id="reset">Reset</button><button id="wire" aria-pressed="false">Wireframe</button></div>
    <div class="row" style="margin-top:8px"><button class="main" id="savePreset">Save preset</button><button id="restorePreset">Restore preset</button></div>
    <p role="status" id="presetStatus"></p>`;
  const note = document.querySelector('#note');
  note.textContent = 'Loading mesh…';
  const response = await fetch('/panam-preset', { cache: 'no-store' });
  if (!response.ok) throw Error('Mesh file unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const pieces = readLayer(await new Response(stream).arrayBuffer())
    .filter(piece => piece.organ === 'skin' || piece.organ === 'eyes');
  const count = pieces.reduce((sum, piece) => sum + piece.positions.length / 3, 0);
  if (count !== morphs.count) throw Error('Editor shape keys do not match this mesh');
  const base = new Float32Array(count * 3);
  const indices = new Uint32Array(pieces.reduce((sum, piece) => sum + piece.indices.length, 0));
  // Convert simulator coordinates to the editor's camera space.
  let vertex = 0, index = 0;
  for (const piece of pieces) {
    for (const i of piece.indices) indices[index++] = vertex + i;
    piece.positions.forEach((x, i) => {
      base[vertex * 3 + i] = x * morphs.scale + morphs.offset[i % 3];
    });
    vertex += piece.positions.length / 3;
  }
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(base.slice(), 3);
  geo.setAttribute('position', pos);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.001, 20);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(0x14171b);
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  main.prepend(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  const mat = new THREE.MeshLambertMaterial({ color: 0x79b4d2, flatShading: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  const lamp = new THREE.DirectionalLight(0xffffff, 2.4);
  lamp.position.set(2, 3, 4);
  camera.add(lamp);
  scene.add(mesh, camera, new THREE.AmbientLight(0xffffff, 0.65));
  const draw = () => renderer.render(scene, camera);
  controls.addEventListener('change', draw);
  new ResizeObserver(() => {
    renderer.setSize(main.clientWidth, main.clientHeight);
    camera.aspect = main.clientWidth / main.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }).observe(main);
  const inputs = [...aside.querySelectorAll('input')];
  const storage = 'panam.mesh.weights.v2';
  const update = () => {
    const [u, v] = inputs.map(input => {
      input.previousElementSibling.textContent = input.value + '%';
      return input.valueAsNumber / 100;
    });
    for (const row of morphs.rows) {
      for (let axis = 0; axis < 3; axis++) {
        const i = row[0] * 3 + axis;
        pos.array[i] = base[i] + (u - 0.19) * row[1 + axis] + (v - 0.08) * row[4 + axis];
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    draw();
  };
  const status = aside.querySelector('#presetStatus');
  const restore = aside.querySelector('#restorePreset');
  const weights = () => inputs.map(x => x.value).join(',');
  const read = key => {
    try {
      const pair = localStorage.getItem(key)?.split(',');
      if (pair?.length === 2 && pair.every(x => /^(100|[0-9]{1,2})$/.test(x))) return pair;
    } catch {
      status.textContent = 'Browser storage unavailable.';
    }
  };
  const write = key => {
    try {
      localStorage.setItem(key, weights());
      return true;
    } catch {
      status.textContent = 'Could not save in this browser.';
      return false;
    }
  };
  let preset = response.headers.get('X-Panam-Weights')?.split(',') ?? read(storage + '.preset');
  const showPreset = () => {
    const pair = preset;
    restore.disabled = !pair;
    if (pair) status.textContent = 'Saved preset · ' + pair.join('% / ') + '%';
  };
  const apply = pair => {
    inputs.forEach((input, i) => input.value = pair[i]);
    update();
    write(storage);
  };
  const saved = read(storage);
  inputs.forEach((input, i) => {
    if (saved || preset) input.value = (saved ?? preset)[i];
    input.oninput = update;
    input.onchange = () => write(storage);
  });
  const save = aside.querySelector('#savePreset');
  save.onclick = async () => {
    const pair = inputs.map(input => input.valueAsNumber);
    save.disabled = true;
    status.textContent = 'Saving to simulator…';
    try {
      const result = await fetch('/panam-preset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pair),
      });
      if (!result.ok) throw Error(await result.text());
      preset = pair.map(String);
      showPreset();
      status.textContent = 'Saved to simulator. Reload the simulator to see the mesh.';
    } catch (error) {
      status.textContent = error.message || 'Save failed.';
    } finally {
      save.disabled = false;
    }
  };
  restore.onclick = () => {
    const pair = preset;
    if (pair) apply(pair);
    showPreset();
  };
  showPreset();
  aside.querySelector('#reset').onclick = () => apply(inputs.map(x => x.defaultValue));
  document.querySelector('#wire').onclick = e => {
    mat.wireframe = !mat.wireframe;
    e.currentTarget.setAttribute('aria-pressed', String(mat.wireframe));
    draw();
  };
  const views = document.querySelector('#views');
  for (const [name, y, z, target] of [['Below', -0.025, 0.62, 0.89], ['Front', -0.65, 0.86, 0.89], ['Back', 0.65, 0.86, 0.89], ['Full body', -3.5, 0.9, 0.9]]) {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => {
      camera.up.set(0, 0, 1);
      camera.position.set(0, y, z);
      controls.target.set(0, 0, target);
      controls.update();
      for (const b of views.children) b.setAttribute('aria-pressed', String(b === button));
      draw();
    };
    views.append(button);
  }
  update();
  views.firstElementChild.click();
  note.textContent = 'Save preset to update the simulator';
}

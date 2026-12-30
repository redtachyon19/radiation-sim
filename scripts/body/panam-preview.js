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
  const response = await fetch('/scripts/body/panam-preview.bin?v=19-8');
  if (!response.ok) throw Error('Mesh file unavailable');
  const data = await response.arrayBuffer();
  const [count, indices] = new Uint32Array(data, 0, 2);
  if (data.byteLength !== 8 + count * 36 + indices * 2) throw Error('Invalid mesh file');
  const field = i => new Float32Array(data, 8 + i * count * 12, count * 3);
  const [base, vaginal, anal] = [field(0), field(1), field(2)];
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(base.slice(), 3);
  geo.setAttribute('position', pos);
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(data, 8 + count * 36, indices), 1));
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
    // The source drivers use (scale - 1) and 1.5 * (scale - 1).
    // Each slider is normalized to the resulting key weight, clamped to [0,1].
    for (let i = 0; i < base.length; i++) pos.array[i] = base[i] + (u - 0.19) * vaginal[i] + (v - 0.08) * anal[i];
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    draw();
  };
  const presetKey = storage + '.preset';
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
  const showPreset = () => {
    const pair = read(presetKey);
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
    if (saved) input.value = saved[i];
    input.oninput = update;
    input.onchange = () => write(storage);
  });
  aside.querySelector('#savePreset').onclick = () => {
    if (write(presetKey)) showPreset();
  };
  restore.onclick = () => {
    const pair = read(presetKey);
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
  note.textContent = 'Untextured mesh · Preview only';
}

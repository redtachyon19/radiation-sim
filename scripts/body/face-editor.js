import { facialRig } from './face-rig.js';
import { studioLights } from '/src/body/rendering/studio.ts';
import { texturedMaterial, isStrands, wispyMaterial, setSweat } from '/src/body/rendering/skin.ts';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = s => document.querySelector(s);
async function start() {
  const data = await (await fetch('/scripts/body/face-data.json')).json();
  const {parts,keys}=data, rig=facialRig(data);
  const main = $('main'), scene = new T.Scene(), camera = new T.PerspectiveCamera(29,1,1,2000);
  const renderer = new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  main.prepend(renderer.domElement);
  const orbit = new OrbitControls(camera,renderer.domElement);
  orbit.minDistance=16.5;
  orbit.maxDistance=95;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  const studio=studioLights(0);
  scene.add(studio);
  const render = () => {
    studio.rotation.y=orbit.getAzimuthalAngle();
    renderer.render(scene,camera);
  };
  orbit.addEventListener('change',render);
  const view = angle => {
    orbit.target.set(0,1.3,0);
    const r = Math.max(68,52/camera.aspect);
    camera.position.set(r*Math.sin(angle),1.3,r*Math.cos(angle));
    orbit.update();
    render();
  };
  new ResizeObserver(()=>{
    camera.aspect=main.clientWidth/main.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(main.clientWidth,main.clientHeight);
    render();
  }).observe(main);
  $('#front').onclick=()=>view(0);
  $('#angle').onclick=()=>view(.65);
  $('#profile').onclick=()=>view(Math.PI/2);
  const maker=new T.PMREMGenerator(renderer), room=new RoomEnvironment();
  const environment=maker.fromScene(room,.04).texture;
  maker.dispose();
  room.dispose();
  const materials=[];
  $('#sweat').onchange=e=>{
    for(const m of materials)setSweat(m,e.target.value,render);
    render();
  };
  const hair=[];
  for(const part of parts) {
    const {p,uv,i,tex}=part;
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(i);
    const material=texturedMaterial('female',tex,renderer,environment,render);
    if(tex==='cornea'){
      material.color.set(0xffffff);
      material.transparent=true;
      material.opacity=.08;
      material.depthWrite=false;
      material.roughness=.08;
    }
    materials.push(material);
    const mesh=new T.Mesh(geo,material);
    mesh.receiveShadow=true;
    mesh.castShadow=!isStrands(tex)||tex==='strands';
    mesh.renderOrder=1;
    if(isStrands(tex)){
      material.alphaToCoverage=true;
      material.alphaTest=material.userData.cut;
      const wisps=new T.Mesh(geo,wispyMaterial(material));
      wisps.renderOrder=2;
      mesh.add(wisps);
    }
    mesh.scale.setScalar(.1);
    if(tex==='cornea'){
      mesh.visible=false;
      mesh.castShadow=false;
      mesh.renderOrder=3;
      part.overlay=mesh;
    }
    mesh.rotation.x=-Math.PI/2;
    scene.add(mesh);
    if(!part.ref.length) hair.push(mesh);
    geo.computeVertexNormals();
    part.geo=geo;
  }
  $('#hair').onclick=e=>{
    const on=!hair[0].visible;
    hair.forEach(m=>m.visible=on);
    e.currentTarget.setAttribute('aria-pressed',on);
    render();
  };
  const weights=new Map();
  let group='Expressions', visible=[], selected=null;
  function update(){
    const inputs=new Map([...weights].map(([key,value])=>[key[2],value/100]));
    rig.pose(inputs);
    for(const part of parts)if(part.overlay)part.overlay.visible=inputs.has('PHMEyesCorneaBulge');
    for(const {geo,p,ref} of parts){
      if(!ref.length)continue;
      const pos=geo.attributes.position;
      rig.skin(p,ref,pos.array);
      pos.needsUpdate=true;
      geo.computeVertexNormals();
    }
    $('#current').textContent=weights.size>1?weights.size+' shapes':weights.keys().next().value?.[1]||'Neutral';
    render();
  }
  function solo(key){
    if(!key)return;
    weights.clear();
    const prerequisite={
      'facs_bs_MouthClose_div2':'facs_jnt_JawOpen',
      'eCTRLLipsClosed-BareTeeth':'eCTRLMouthOpen'
    }[key[2]];
    if(prerequisite)weights.set(keys.find(k=>k[2]===prerequisite),50);
    weights.set(key,100);
    selected=key;
    update();
    list();
    $('#list [aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  function list(){
    const q=$('#search').value.trim().toLowerCase();
    visible=keys.filter(([g,label,id])=>q?(label+' '+id).toLowerCase().includes(q):g===group);
    for(const b of document.querySelectorAll('nav button')) b.setAttribute('aria-pressed',!q&&b.dataset.group===group);
    $('#list').textContent=visible.length?'':'No matching shapes';
    for(const key of visible){
      const row=document.createElement('div');
      row.className='row';
      row.innerHTML='<button></button><input type="range" min="0" max="100"><output></output>';
      const [b,s,o]=row.children;
      b.textContent=(q?key[0]+' · ':'')+key[1];
      b.title=key[2];
      if(['facs_bs_MouthClose_div2','eCTRLLipsClosed-BareTeeth'].includes(key[2]))
        b.title+=' · Solo opens jaw to 50%';
      b.onclick=()=>solo(key);
      s.setAttribute('aria-label',key[1]);
      s.min=key[3]; s.max=key[4];
      s.value=weights.get(key)||0;
      function mark(){
        o.textContent=s.value+'%';
        b.setAttribute('aria-pressed',s.valueAsNumber!==0);
      }
      mark();
      s.oninput=()=>{
        selected=key;
        if(s.valueAsNumber) weights.set(key,s.valueAsNumber);
        else weights.delete(key);
        mark();
        update();
      };
      $('#list').append(row);
    }
  }
  for(const g of ['Expressions','Love & Hate','Controls','FACS','Speech','Correctives']){
    const button=document.createElement('button');
    button.dataset.group=g;
    button.textContent=g+' '+keys.filter(k=>k[0]===g).length;
    button.onclick=()=>{group=g;$('#search').value='';list();$('#list').scrollTop=0};
    $('nav').append(button);
  }
  $('#search').oninput=list;
  $('#reset').onclick=()=>{weights.clear();selected=null;update();list()};
  $('#next').onclick=()=>solo(visible[(visible.indexOf(selected)+1)%visible.length]);
  $('#prev').onclick=()=>solo(visible[(Math.max(0,visible.indexOf(selected))+visible.length-1)%visible.length]);
  const save = $('#saveFace'), status = $('#faceStatus');
  const restore = $('#restoreFace');
  const response = await fetch('/face-preset', {cache:'no-store'});
  if (!response.ok) throw Error('Face preset service unavailable');
  let saved = await response.json();
  function applySaved() {
    weights.clear();
    for (const [index,value] of saved) weights.set(keys[index],value);
    selected = null;
    update();
    list();
  }
  restore.onclick = () => { applySaved(); status.textContent='Restored saved face.'; };
  save.onclick = async () => {
    const preset = [...weights].map(([key,value])=>[keys.indexOf(key),value]);
    save.disabled = true;
    status.textContent = 'Saving face…';
    try {
      const result = await fetch('/face-preset', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(preset)
      });
      if (!result.ok) throw Error(await result.text());
      saved = preset;
      status.textContent = 'Saved. Reload the simulator.';
    } catch (error) {
      status.textContent = error.message;
    } finally { save.disabled = false; }
  };
  applySaved();
  save.disabled = restore.disabled = false;
  view(0);
}
start().catch(error=>$('#list').textContent=error.message);

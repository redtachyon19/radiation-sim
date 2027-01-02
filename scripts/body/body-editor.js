import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { readLayer } from '../../src/body/model/layers.ts';

const $ = selector => document.querySelector(selector);
const status = $('#status');
async function unpack(path) {
  const response = await fetch(path, {cache:'no-store'});
  if (!response.ok) throw Error('Could not load mesh data.');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function start() {
  const [skin, data, response, library] = await Promise.all([
    unpack('/src/body/data/female/skin.bin'), unpack('/scripts/body/muscle-morphs.bin?v=3'),
    fetch('/body-preset', {cache:'no-store'}),
    unpack('/scripts/body/body-shapes.bin'),
  ]);
  if (!response.ok) throw Error('Preset service unavailable. Reload to retry.');
  const size = new DataView(data).getUint32(0,true);
  const {controls, count, scale} = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,size)));
  const shapes = controls.map((_,i)=>new Int16Array(data,4+size+i*count*6,count*3));
  // Keep the original 52 preset indices. New shapes store only affected vertices.
  const header = new DataView(library).getUint32(0,true);
  const rows = JSON.parse(new TextDecoder().decode(new Uint8Array(library,4,header)));
  let at=4+header;
  const extra=rows.map(([category,label,key,n,unit,aliases])=>{
    const ids=new Uint32Array(library,at,n);
    const moves=new Int16Array(library,at+4*n,n*3);
    if(!n || ids[n-1]>=count)throw Error('Incompatible shape data.');
    at+=10*n+2*(n%2);
    controls.push([category,label,key,...aliases]);
    return {ids,moves,unit};
  });
  if(at!==library.byteLength)throw Error('Incomplete shape data.');
  const pieces = readLayer(skin);
  if (pieces.reduce((sum,p)=>sum+p.positions.length,0)!==count*3) throw Error('Incompatible body mesh.');
  let saved = await response.json();
  const values = new Map(saved);
  const main = $('main'), scene = new T.Scene();
  const camera = new T.PerspectiveCamera(30,1,.5,2000);
  camera.up.set(0,0,1);
  const renderer = new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  main.prepend(renderer.domElement);
  const orbit = new OrbitControls(camera,renderer.domElement);
  orbit.minDistance=20; orbit.maxDistance=950;
  const draw = ()=>renderer.render(scene,camera);
  orbit.addEventListener('change',draw);
  const light = new T.DirectionalLight(0xfff6eb,2.35);
  light.position.set(-3,4,3);
  const rim = new T.DirectionalLight(0xc2edff,2.1);
  rim.position.set(3,2,-3);
  camera.add(light,rim);
  scene.add(camera,new T.HemisphereLight(0xf5faff,0xc3cfde,1.45));
  const clay = new T.MeshStandardMaterial({color:0x9facb5,roughness:.79,side:T.DoubleSide});
  const base = new Float32Array(count*3);
  let offset=0;
  const parts=[];
  for(const piece of pieces){
    base.set(piece.positions,offset);
    if(piece.organ!=='hair'){
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.BufferAttribute(piece.positions,3));
      geometry.setIndex(new T.BufferAttribute(piece.indices,1));
      const mesh=new T.Mesh(geometry,clay);
      mesh.frustumCulled=false;
      scene.add(mesh);
      parts.push({geometry,offset});
    }
    offset+=piece.positions.length;
  }
  function blend(target,entries,sign){
    for(const [index,amount] of entries){
      if(index>=shapes.length){
        const {ids,moves,unit}=extra[index-shapes.length];
        const factor=sign*unit*amount/100;
        for(let j=0;j<ids.length;j++){
          const v=3*ids[j],i=3*j;
          target[v]+=moves[i]*factor;
          target[v+1]+=moves[i+1]*factor;
          target[v+2]+=moves[i+2]*factor;
        }
        continue;
      }
      const shape=shapes[index], factor=sign*scale*amount/100;
      for(let j=0;j<target.length;j++)target[j]+=shape[j]*factor;
    }
  }
  // Remove the already baked slider contribution before applying a new mix.
  blend(base,saved,-1);
  let compare=false,frame=0,group=controls[0][0],angle=0;
  const work=base.slice();
  function update(){
    frame=0;
    work.set(base);
    if(!compare)blend(work,values,1);
    for(const {geometry,offset} of parts){
      const pos=geometry.attributes.position;
      pos.array.set(work.subarray(offset,offset+pos.array.length));
      pos.needsUpdate=true;
      geometry.computeVertexNormals();
    }
    draw();
  }
  function fit(degrees){
    angle=degrees;
    const theta=angle*Math.PI/180;
    const distance=Math.max(417,177/camera.aspect);
    camera.position.set(distance*Math.sin(theta),-distance*Math.cos(theta),89);
    orbit.target.set(0,0,89);
    orbit.update();
    draw();
  }
  new ResizeObserver(()=>{
    renderer.setSize(main.clientWidth,main.clientHeight,false);
    camera.aspect=main.clientWidth/main.clientHeight;
    camera.updateProjectionMatrix();
    fit(angle);
  }).observe(main);
  for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>fit(+button.dataset.view);
  $('#fit').onclick=()=>fit(angle);
  function comparison(on){
    compare=on;
    $('#compare').setAttribute('aria-pressed',String(on));
    $('#compare').textContent=on?'Show edits':'Compare original';
    if(!frame)frame=requestAnimationFrame(update);
  }
  $('#compare').onclick=()=>comparison(!compare);
  const search=$('#search'), menu=$('#group'), active=$('#active');
  let activeOnly=false;
  const normalize=text=>text.toLowerCase().replace(/[^a-z0-9]+/g,'');
  const catalog=controls.map(([category,label,key,...aliases],index)=>({
    category,label,key,index,terms:normalize([category,label,key,...aliases].join(' '))
  }));
  const groups=[...new Set(controls.map(c=>c[0]))];
  const order=['Overall','Physique','Proportions',...groups.filter(g=>!['Overall','Physique','Proportions'].includes(g)).sort()];
  for(const name of order){
    const count=catalog.filter(c=>c.category===name).length;
    menu.add(new Option(name+' ('+count+')',name));
  }
  function refreshCount(){
    active.textContent='Active ('+values.size+')';
    active.setAttribute('aria-pressed',String(activeOnly));
  }
  function list(){
    const box=$('#sliders');
    box.replaceChildren();
    refreshCount();
    const terms=search.value.toLowerCase().split(/\s+/).map(normalize).filter(Boolean);
    const global=activeOnly||terms.length>0;
    const visible=catalog.filter(c=>(global||c.category===group)&&
      (!activeOnly||values.has(c.index))&&terms.every(t=>c.terms.includes(t)));
    function note(text){
      const p=document.createElement('p');
      p.textContent=text;
      box.append(p);
    }
    if(!visible.length)note(activeOnly&&!terms.length?'No active sliders. Choose a region to start.':'No matching sliders.');
    if(!global&&group==='Pregnancy')note('Percentages control shape strength. Internal anatomy and CT scans stay unchanged.');
    if(!global&&group.endsWith('poses'))note('These poses move the surface mesh only. Internal anatomy stays in place.');
    if(!global&&group==='Correctives')note('These shapes were designed to accompany other poses. Adjust them in small steps.');
    for(const category of order){
      const matches=visible.filter(c=>c.category===category);
      if(!matches.length)continue;
      if(global){
        const heading=document.createElement('h2');
        heading.textContent=category;
        box.append(heading);
      }
      for(const {label,key,index:i} of matches){
        const row=document.createElement('label'),input=document.createElement('input');
        const out=document.createElement('output'),clear=document.createElement('button');
        row.title=key;
        input.type='range';input.min=0;input.max=100;input.value=values.get(i)??0;
        input.setAttribute('aria-label',label);
        clear.type='button';clear.textContent='↺';clear.title='Reset '+label;
        clear.setAttribute('aria-label',clear.title);
        out.textContent=input.value+'%';
        row.append(label,out,clear,input);box.append(row);
        input.oninput=()=>{
          const amount=input.valueAsNumber;
          if(amount)values.set(i,amount);else values.delete(i);
          out.textContent=amount+'%';
          status.textContent='Unsaved changes';
          refreshCount();comparison(false);
        };
        input.onchange=()=>{if(activeOnly&&!input.valueAsNumber)list()};
        clear.onclick=e=>{
          e.preventDefault();input.value=0;input.oninput();input.onchange();
        };
      }
    }
    box.scrollTop=0;
  }
  menu.onchange=()=>{group=menu.value;search.value='';activeOnly=false;list()};
  search.oninput=()=>{activeOnly=false;list()};
  active.onclick=()=>{activeOnly=!activeOnly;search.value='';list()};
  menu.addEventListener('click',()=>{
    if(activeOnly||search.value){search.value='';activeOnly=false;list()}
  });
  function apply(entries,message){
    values.clear();
    for(const [i,value] of entries)values.set(i,value);
    comparison(false);list();status.textContent=message;
  }
  $('#reset').onclick=()=>apply([],'Reset to original. Save to apply.');
  $('#restore').onclick=()=>apply(saved,'Saved preset restored.');
  $('#save').onclick=async()=>{
    const preset=[...values].sort(([a],[b])=>a-b);
    $('#save').disabled=true;
    status.textContent='Saving both mesh resolutions…';
    try{
      const result=await fetch('/body-preset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(preset)});
      if(!result.ok)throw Error(await result.text());
      saved=preset;
      status.textContent=preset.every(([i,v])=>values.get(i)===v)&&values.size===preset.length?'Saved. Reload the simulator.':'Saved. New edits pending.';
    }catch(error){status.textContent=error.message}
    finally{$('#save').disabled=false}
  };
  list();update();
  for(const button of $('footer').querySelectorAll('button'))button.disabled=false;
  status.textContent=controls.length+' controls · Mesh only';
}
start().catch(error=>status.textContent=error.message);

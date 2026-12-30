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
    // The hero omits corneal geometry. Show it only when its separate morph is active.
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
  list();
  view(0);
}
start().catch(error=>$('#list').textContent=error.message);

// The data contains a topologically sorted arithmetic graph, never executable Blender scripts.
function facialRig({ops,rig,weights,morphs,count}) {
  const values=new Float64Array(ops.length);
  const delta=new Float32Array(count*3);
  const joints=rig.map(([name,parent,matrix,channels])=>{
    const rest=new T.Matrix4().fromArray(matrix);
    return {name,parent,rest,inverse:rest.clone().invert(),channels,transform:new T.Matrix4()};
  });
  const vertex=new T.Vector3(), point=new T.Vector3(), moved=new T.Vector3();
  const translation=new T.Vector3(), scale=new T.Vector3(), rotation=new T.Quaternion(), angles=new T.Euler();
  function pose(input) {
    const v=values;
    for(let i=0;i<ops.length;i++) {
      const op=ops[i], a=op[1], b=op[2];
      switch(op[0]) {
        case 'input': v[i]=input.get(a)??0; break;
        case 'n': v[i]=a; break;
        case 'neg': v[i]=-v[a]; break;
        case 'Add': v[i]=v[a]+v[b]; break;
        case 'Sub': v[i]=v[a]-v[b]; break;
        case 'Mult': v[i]=v[a]*v[b]; break;
        case 'sum': v[i]=0; for(let j=1;j<op.length;j++) v[i]+=v[op[j]]; break;
        case 'clamp': v[i]=T.MathUtils.clamp(v[a],v[b],v[op[3]]); break;
        case 'smoothstep': v[i]=T.MathUtils.smoothstep(v[op[3]],v[a],v[b]); break;
        default: throw Error('Unknown driver operation '+op[0]);
      }
    }
    delta.fill(0);
    for(const [index,d,name] of morphs){
      const amount=(v[index]+(input.get('raw:'+name)??0))/100;
      if(!amount)continue;
      for(let n=0;n<d.length;n+=4)
        for(let j=0;j<3;j++)delta[d[n]*3+j]+=d[n+j+1]*amount;
    }
    for(const {channels:c,transform,rest,inverse,parent} of joints) {
      translation.set(v[c[0]]??0,v[c[1]]??0,v[c[2]]??0).multiplyScalar(1000);
      rotation.setFromEuler(angles.set(v[c[3]]??0,v[c[4]]??0,v[c[5]]??0,'XZY'));
      scale.set(v[c[6]]??1,v[c[7]]??1,v[c[8]]??1);
      transform.compose(translation,rotation,scale).premultiply(rest).multiply(inverse);
      if(parent>=0)transform.premultiply(joints[parent].transform);
    }
  }
  function skin(p,ref,dest){
    for(let i=0;i<ref.length;i++){
      const r=ref[i], k=r*3;
      vertex.fromArray(p,i*3);
      vertex.x+=delta[k]; vertex.y+=delta[k+1]; vertex.z+=delta[k+2];
      point.copy(vertex);
      for(const [index,weight] of weights[r]){
        moved.copy(vertex).applyMatrix4(joints[index].transform).sub(vertex);
        point.addScaledVector(moved,weight);
      }
      point.toArray(dest,i*3);
    }
  }
  return {pose,skin};
}

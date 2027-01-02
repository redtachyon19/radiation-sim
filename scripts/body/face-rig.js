import * as T from 'three';

export function facialRig({ops,rig,weights,morphs,count}) {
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

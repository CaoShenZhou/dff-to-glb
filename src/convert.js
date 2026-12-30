function inverse(m){
 const a=m.slice(0,3),b=m.slice(4,7),c=m.slice(8,11),t=m.slice(12,15)
 const u=cross(b,c),v=cross(c,a),w=cross(a,b),d=dot(a,u)
 check(Math.abs(d)>1e-10,'骨骼或网格矩阵不可逆')
 return [u[0]/d,v[0]/d,w[0]/d,0,u[1]/d,v[1]/d,w[1]/d,0,u[2]/d,v[2]/d,w[2]/d,0,-dot(t,u)/d,-dot(t,v)/d,-dot(t,w)/d,1]
}
function skinNodes(writer,model,skin,matrix,warnings){
 const {g,attr}=writer,{frames,bones}=model
 const byID=new Map(frames.map((f,i)=>[f.id,i]))
 const order=skin.bind.map((_,i)=>byID.get(bones[i]??i))
 if(order.includes(undefined)||new Set(order).size!==skin.count)warnings.add('部分骨骼缺少层级信息，已保留绑定姿势')
 const globalBind=skin.bind.map(b=>mul(matrix,inverse(b)))
 const indices=order.map((f,i)=>g.nodes.push({name:frames[f]?.name||'Joint_'+i,extras:{hanimId:bones[i]??i}})-1)
 const invBind=new Float32Array(skin.count*16),roots=[]
 for(let i=0;i<skin.count;i++){
 let parent=frames[order[i]]?.parent??-1
 while(parent>=0&&!order.includes(parent))parent=frames[parent].parent
 const k=parent<0?-1:order.indexOf(parent)
 const joint=g.nodes[indices[i]]
 joint.matrix=k<0?globalBind[i]:mul(inverse(globalBind[k]),globalBind[i])
 if(k<0)roots.push(indices[i])
 else (g.nodes[indices[k]].children??=[]).push(indices[i])
 invBind.set(inverse(globalBind[i]),i*16)
 }
 let skeleton=roots[0]
 if(roots.length>1)skeleton=g.nodes.push({name:'Skeleton',children:roots})-1
 g.scenes[0].nodes.push(skeleton)
 return (g.skins??=[]).push({joints:indices,skeleton,inverseBindMatrices:attr(invBind,'MAT4')})-1
}
function transformGeometry(geom,m){
 const im=inverse(m),pos=geom.pos.slice(),normal=geom.norm?.slice()
 for(let i=0;i<pos.length;i+=3){
 for(let k=0;k<3;k++){
 pos[i+k]=m[k]*geom.pos[i]+m[k+4]*geom.pos[i+1]+m[k+8]*geom.pos[i+2]+m[k+12]
 if(normal)normal[i+k]=im[4*k]*geom.norm[i]+im[4*k+1]*geom.norm[i+1]+im[4*k+2]*geom.norm[i+2]
 }
 if(normal){
 const len=Math.hypot(normal[i],normal[i+1],normal[i+2])
 if(len>1e-7)for(let j=0;j<3;j++)normal[i+j]/=len
 else normal[i+1]=1
 }
 }
 return {pos,normal}
}
function meshAttributes(writer,geom,m){
 const {attr}=writer,{pos,normal}=transformGeometry(geom,m)
 const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
 for(let i=0;i<pos.length;i++){const k=i%3;min[k]=Math.min(min[k],pos[i]);max[k]=Math.max(max[k],pos[i])}
 const n=normal||normals(pos,Array.from(geom.groups.values()).flat())
 const a={POSITION:attr(pos,'VEC3',{min,max}),NORMAL:attr(n,'VEC3')}
 if(geom.uv)a.TEXCOORD_0=attr(geom.uv,'VEC2')
 if(geom.color)a.COLOR_0=attr(geom.color,'VEC4',{normalized:true})
 if(geom.skin){
 a.JOINTS_0=attr(geom.skin.joints,'VEC4')
 a.WEIGHTS_0=attr(geom.skin.weights,'VEC4')
 }
 return a
}
async function convert(dff,txd,name,report=()=>{},keep=true){
 report('读取网格和骨骼')
 const model=parseDFF(dff),images=txd?parseTXD(txd):new Map()
 if(!keep)for(const {geom} of model.parts)geom.skin=null
 const writer=glbWriter(),{g,attr,write}=writer,cache=new Map(),warnings=new Set()
 const box=bounds(model.parts.map(o=>({p:o.geom.pos,m:o.frame.world})))
 const up=box.dim.indexOf(box.size)
 // Preserve handedness when mapping the character's vertical axis to glTF +Y.
 const rotate=up===0?[0,1,0,0,0,0,1,0,1,0,0,0,0,0,0,1]:up===2?[1,0,0,0,0,0,-1,0,0,1,0,0,0,0,0,1]:ident()
 rotate[13]=box.dim[up]/2-box.center[up]
 let triangles=0,vertices=0,joints=0
 for(const {geom,frame} of model.parts){
 const m=mul(rotate,frame.world),attributes=meshAttributes(writer,geom,m),primitives=[]
 vertices+=geom.pos.length/3
 if(!geom.uv)warnings.add('网格缺少 UV')
 for(const [mi,faces] of [...geom.groups].sort((a,b)=>a[0]-b[0])){
 const mat=geom.mats[mi],key=textureKey(mat.name),t=images.get(key)
 const mr={metallicFactor:0,roughnessFactor:.78}
 const material={name:mat.name||'Material_'+mi,doubleSided:true,pbrMetallicRoughness:mr}
 if(t&&geom.uv){
 if(!cache.has(key)){
 report('编码贴图 · '+t.name)
 const {rgba,alpha}=decodeTexture(t),png=await makePng(t.w,t.h,rgba)
 const source=(g.images??=[]).push({bufferView:write(png),mimeType:'image/png',name:t.name})-1
 const index=(g.textures??=[]).push({source})-1
 cache.set(key,{index,alpha})
 }
 const hit=cache.get(key)
 mr.baseColorTexture={index:hit.index}
 if(hit.alpha){material.alphaMode='MASK';material.alphaCutoff=/hair|fur/i.test(mat.name)?.32:.5}
 if(mat.rgba[3]<1)mr.baseColorFactor=[1,1,1,mat.rgba[3]]
 }else{
 if(mat.name&&!t)warnings.add('缺失贴图 '+mat.name)
 mr.baseColorFactor=mat.rgba
 }
 if(mat.rgba[3]<1)material.alphaMode='BLEND'
 const indices=geom.pos.length/3<65536?new Uint16Array(faces):new Uint32Array(faces)
 primitives.push({attributes,indices:attr(indices,'SCALAR'),material:g.materials.push(material)-1})
 triangles+=faces.length/3
 }
 const node={name:frame.name,mesh:g.meshes.push({primitives,name:frame.name})-1}
 g.scenes[0].nodes.push(g.nodes.push(node)-1)
 if(geom.skin){node.skin=skinNodes(writer,model,geom.skin,m,warnings);joints+=geom.skin.count}
 }
 report('封装 GLB')
 return {name,data:writer.finish(),warnings:[...warnings],triangles,vertices,joints,textures:cache.size}
}

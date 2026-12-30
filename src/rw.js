// RenderWare PC streams. A Reader cannot read past the end of its chunk.
function check(ok,message='文件损坏或数据不完整'){if(!ok)throw Error(message)}
class Reader{
 constructor(view,start=0,end=view.byteLength){this.v=view;this.start=this.at=start;this.end=end}
 get left(){return this.end-this.at}
 next(n){check(n>=0&&n<=this.left);this.at+=n;return this.at-n}
 skip(n){this.next(n)}
 u8(){return this.v.getUint8(this.next(1))}
 u16(){return this.v.getUint16(this.next(2),true)}
 u32(){return this.v.getUint32(this.next(4),true)}
 i32(){return this.v.getInt32(this.next(4),true)}
 bytes(n){return new Uint8Array(this.v.buffer,this.v.byteOffset+this.next(n),n)}
 str(n=this.left){const b=this.bytes(n),e=b.indexOf(0);return new TextDecoder().decode(e<0?b:b.subarray(0,e)).trim()}
 floats(n){check(n*4<=this.left);const a=new Float32Array(n);for(let i=0;i<n;i++){a[i]=this.v.getFloat32(this.next(4),true);check(Number.isFinite(a[i]),'无效浮点数据')}return a}
 chunks(){
 if(this.items)return this.items
 const list=[]
 while(this.left>=12){
 const id=this.u32(),size=this.u32(),version=this.u32(),offset=this.next(size)
 const child=new Reader(this.v,offset,offset+size)
 child.id=id;child.version=version;list.push(child);check(list.length<=100000,'数据块过多')
 }
 return this.items=list
 }
 all(id){return this.chunks().filter(c=>c.id===id)}
 find(id){return this.chunks().find(c=>c.id===id)}
 must(id){const c=this.find(id);check(c,'缺少 RenderWare 数据块 0x'+id.toString(16));return c}
}
function rootChunk(data,id,ext){
 const r=new Reader(new DataView(data))
 check(r.left>=12&&r.u32()===id,'不是有效的 PC RenderWare '+ext+' 文件')
 const size=r.u32();r.skip(4);check(size<=r.left,ext+' 数据不完整')
 return new Reader(r.v,12,12+size)
}
function matrix34(r){
 const a=r.floats(12)
 return [a[0],a[1],a[2],0,a[3],a[4],a[5],0,a[6],a[7],a[8],0,a[9],a[10],a[11],1]
}
function parseFrames(chunk){
 const r=chunk.must(1),n=r.u32(),ext=chunk.all(3),frames=[],bones=[]
 check(n<=4096&&56*n<=r.left,'异常的节点数量')
 for(let i=0;i<n;i++){
 const m=matrix34(r),parent=r.i32();r.skip(4)
 check(parent>=-1&&parent<i,'无效的节点层级')
 const name=ext[i]?.find(0x253f2fe)?.str()||'Frame_'+i,han=ext[i]?.find(0x11e)
 let id
 if(han){
 han.skip(4);id=han.i32();const count=han.u32()
 if(count){
 han.skip(8);check(count<=4096)
 for(let j=0;j<count;j++){const bid=han.i32(),index=han.u32();han.skip(4);check(index<count);bones[index]=bid}
 }
 }
 frames.push({m,parent,id,name,world:parent<0?m:mul(frames[parent].world,m)})
 }
 return {frames,bones}
}
function parseSkin(r,n){
 const count=r.u8(),used=r.u8();r.skip(2)
 check(count>0&&n*20+count*64<=r.left,'蒙皮数据不完整')
 r.skip(used)
 const joints=r.bytes(n*4).slice(),weights=r.floats(n*4),bind=[]
 for(let i=0;i<count;i++){
 if(!used&&r.left>=(count-i)*68)r.skip(4)
 const m=Array.from(r.floats(16));m[3]=m[7]=m[11]=0;m[15]=1;bind.push(m)
 }
 for(let i=0;i<n*4;i+=4){
 let total=0
 for(let j=i;j<i+4;j++){
 if(weights[j]<=0){weights[j]=0;joints[j]=0}
 check(joints[j]<count,'骨骼索引超出范围');total+=weights[j]
 }
 if(!total){weights[i]=1;total=1}
 for(let j=i;j<i+4;j++)weights[j]/=total
 }
 return {count,bind,joints,weights}
}
function parseMaterials(list){
 const r=list.must(1),count=r.u32(),chunks=list.all(7),materials=[]
 check(count<=65536&&count*4<=r.left)
 let k=0
 for(let i=0;i<count;i++){
 const ref=r.i32()
 if(ref>=0){check(ref<i);materials.push(materials[ref]);continue}
 const c=chunks[k++];check(c,'材质数据不完整')
 const data=c.must(1);data.skip(4)
 const rgba=Array.from(data.bytes(4),v=>v/255),name=c.find(6)?.find(2)?.str()||''
 materials.push({rgba,name})
 }
 return materials
}
function parseGeometry(c){
 const r=c.must(1),flags=r.u32(),nt=r.u32(),n=r.u32(),morph=r.u32()
 check(!(flags&0x1000000),'暂不支持主机平台的原生几何数据')
 check(n>0&&n<4000000&&nt<8000000&&morph>0&&morph<=256,'顶点或三角面数量异常')
 const layers=(flags>>16&255)||((flags&128)?2:(flags&4)?1:0)
 check(layers<=8,'UV 通道过多')
 const ver=r.version>>>16?(((r.version>>>14)&0x3ff00)+0x30000|((r.version>>>16)&63)):r.version<<8
 if(ver<0x34000)r.skip(12)
 const color=flags&8?r.bytes(n*4):null
 const uv=layers?r.floats(n*2):null
 if(layers>1)r.skip(n*8*(layers-1))
 const mats=parseMaterials(c.must(8)),groups=new Map()
 function face(mat,a,b,d){
 check(mat<mats.length&&a<n&&b<n&&d<n,'无效的面或材质编号')
 if(a===b||a===d||b===d)return
 if(!groups.has(mat))groups.set(mat,[])
 groups.get(mat).push(a,b,d)
 }
 for(let i=0;i<nt;i++){const b=r.u16(),a=r.u16(),mat=r.u16(),d=r.u16();face(mat,a,b,d)}
 r.skip(16);const hasP=r.u32(),hasN=r.u32()
 check(hasP,'缺少模型顶点')
 const pos=r.floats(n*3),norm=hasN?r.floats(n*3):null,ext=c.find(3)
 // Some GTA exports set every face material to zero. The Bin Mesh splits retain the actual assignments.
 if(ext?.find(0x50e)&&ext.find(0x50e).left>12){
 const fallback=new Map(groups); groups.clear()
 const bin=ext.find(0x50e),strip=bin.u32(),num=bin.u32();bin.skip(4)
 for(let i=0;i<num;i++){
 const len=bin.u32(),mat=bin.u32()
 let a,b
 for(let j=0;j<len;j++){
 const d=bin.u32()
 if(strip&&j>1)face(mat,j%2?b:a,j%2?a:b,d)
 if(!strip&&j%3===2)face(mat,a,b,d)
 a=b;b=d
 }
 }
 if(!groups.size)for(const [mat,arr] of fallback)groups.set(mat,arr)
 }
 check(groups.size,'DFF 中没有可导出的三角面')
 const skinChunk=ext?.find(0x116)
 return {pos,norm,color,uv,mats,groups,skin:skinChunk?parseSkin(skinChunk,n):null}
}
function parseDFF(ab){
 const clump=rootChunk(ab,16,'DFF'),{frames,bones}=parseFrames(clump.must(14))
 const geometries=clump.find(26)?.all(15).map(parseGeometry)||[]
 const parts=clump.all(20).map(c=>{
 const r=c.must(1),fi=r.u32(),gi=r.u32()
 const geom=c.find(15)?parseGeometry(c.find(15)):geometries[gi]
 check(geom&&frames[fi],'找不到对应的网格或骨架节点')
 return {geom,frame:frames[fi]}
 })
 if(!parts.length)geometries.forEach(geom=>parts.push({geom,frame:{name:'Mesh',world:ident()}}))
 check(parts.length,'未找到可转换的网格')
 return {parts,frames,bones}
}
const textureKey=s=>s.trim().replace(/\.(bmp|png|tga|dds)$/i,'').toLowerCase()
function parseTXD(ab){
 const txd=rootChunk(ab,22,'TXD'),map=new Map()
 for(let chunk of txd.all(21)){
 const r=chunk.must(1),platform=r.u32();r.skip(4)
 check(platform===8||platform===9,'仅支持 PC 版 Direct3D 8 / 9 贴图')
 const name=r.str(32);r.skip(32)
 const format=r.u32(),type=r.u32(),w=r.u16(),h=r.u16(),depth=r.u8()
 r.skip(2);const flags=r.u8()
 check(w&&h&&w*h<=16777216,'贴图尺寸无效或超过 1600 万像素')
 const dxt=platform===8?flags:((type&0xffffff)===0x545844?(type>>>24)-48:0)
 const palette=format&0x2000?r.bytes(1024):format&0x4000?r.bytes(128):null
 const data=r.bytes(r.u32())
 map.set(textureKey(name),{name,w,h,depth,dxt,format,type,platform,flags,palette,data})
 }
 check(map.size,'TXD 没有可读取的贴图')
 return map
}
function rgb565(v){
 const r=v>>11,g=(v>>5)&63,b=v&31
 return [(r<<3)|(r>>2),(g<<2)|(g>>4),(b<<3)|(b>>2),255]
}
function decodeDXT({data,w,h,dxt},pixels){
 const step=dxt===1?8:16,view=new DataView(data.buffer,data.byteOffset,data.length)
 check([1,2,3,4,5].includes(dxt),'不支持的压缩贴图格式')
 check(data.length>=Math.ceil(w/4)*Math.ceil(h/4)*step,'DXT 数据不完整')
 let offset=0
 const alphas=new Uint8Array(8)
 for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4,offset+=step){
 const c=offset+step-8,u=view.getUint16(c,true),v=view.getUint16(c+2,true)
 const a=rgb565(u),b=rgb565(v),cols=[...a,...b,0,0,0,255,0,0,0,255]
 if(u>v||dxt!==1){
 for(let k=0;k<3;k++){cols[8+k]=Math.floor((a[k]*2+b[k])/3);cols[12+k]=Math.floor((a[k]+b[k]*2)/3)}
 }else{for(let k=0;k<3;k++)cols[8+k]=(a[k]+b[k])>>1;cols[15]=0}
 const colorBits=view.getUint32(c+4,true)
 if(dxt>=4){
 alphas[0]=data[offset];alphas[1]=data[offset+1]
 const n=alphas[0]>alphas[1]?7:5
 for(let i=1;i<n;i++)alphas[1+i]=((n-i)*alphas[0]+i*alphas[1])/n
 if(n===5){alphas[6]=0;alphas[7]=255}
 }
 for(let j=0;j<16;j++){
 const xx=x+(j&3),yy=y+(j>>2)
 if(xx>=w||yy>=h)continue
 const p=(yy*w+xx)*4,q=((colorBits>>>(2*j))&3)*4
 let alpha=cols[q+3]
 if(dxt===2||dxt===3)alpha=((data[offset+(j>>1)]>>((j&1)*4))&15)*17
 if(dxt>=4)alpha=alphas[(view.getUint16(offset+2+((3*j)>>3),true)>>((j*3)&7))&7]
 const factor=(dxt===2||dxt===4)&&alpha?255/alpha:1
 pixels[p]=Math.min(255,cols[q]*factor);pixels[p+1]=Math.min(255,cols[q+1]*factor);pixels[p+2]=Math.min(255,cols[q+2]*factor);pixels[p+3]=alpha
 }
 }
}
function decodeTexture(t){
 const {w,h,data,depth,palette}=t,rgba=new Uint8Array(w*h*4),kind=t.format&0xf00
 if(t.dxt)decodeDXT(t,rgba)
 else{
 const stride=data.length/h
 check(Number.isInteger(stride)&&stride>=w*depth/8,'像素数据长度异常')
 for(let i=0;i<w*h;i++){
 const p=i*4,x=i%w,o=Math.floor(i/w)*stride+Math.floor(x*depth/8)
 let a=255,r,g,b
 if(palette){
 const j=(depth===4?(data[o]>>((x&1)*4))&15:data[o])*4
 check(j+3<palette.length);r=palette[j];g=palette[j+1];b=palette[j+2];a=palette[j+3]
 }else if(depth===32||depth===24){
 b=data[o];g=data[o+1];r=data[o+2]
 if(depth===32&&kind!==0x600&&!(t.platform===9&&t.type===22))a=data[o+3]
 }else if(depth===16){
 const v=data[o]|data[o+1]<<8
 if(kind===0x200)[r,g,b]=rgb565(v)
 else if(kind===0x300){r=(v>>8&15)*17;g=(v>>4&15)*17;b=(v&15)*17;a=(v>>12)*17}
 else{r=(v>>10&31)*255/31;g=(v>>5&31)*255/31;b=(v&31)*255/31;if(kind!==0xa00)a=v&32768?255:0}
 }else if(depth===8)r=g=b=data[o]
 else throw Error('该像素格式暂不支持')
 rgba[p]=r;rgba[p+1]=g;rgba[p+2]=b;rgba[p+3]=a
 }
 }
 let alpha=false
 for(let i=3;i<rgba.length;i+=4)if(rgba[i]<255){alpha=true;break}
 return {rgba,alpha}
}

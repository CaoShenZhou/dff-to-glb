// Run with Node 18+. Optional arguments are directories containing player.dff and player.txd.
globalThis.Blob ??= require("node:buffer").Blob
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const code=['glb','rw','pack','convert','pair'].map(n=>fs.readFileSync(path.join(__dirname,'../src',n+'.js'),'utf8')).join('\n')
const api=new Function(code+'\nreturn {classify,pairFiles,parseDFF,parseTXD,decodeTexture,convert,zipFiles,readGLB,makePng,crc32}')()
const classify=p=>api.classify({name:p.split('/').pop()},p)
const sample=['灰色/player.dff','灰色/player.TXD','黑色/player.dff','黑色/player.txd','另一组/黑色/player.dff','孤立/model.txd']
const pairs=api.pairFiles(sample.map(classify))
assert.deepEqual(pairs.jobs.map(j=>j.name),['灰色.glb','黑色.glb','黑色_2.glb'])
assert.equal(pairs.jobs[2].t,null)
assert.equal(pairs.unmatched.length,1)
assert.ok(api.pairFiles(['a.dff','b.txd','c.txd'].map(classify)).jobs[0].blocked)
assert.equal(api.pairFiles(['a.dff','b.dff','shared.txd'].map(classify)).jobs[1].t.base,'shared')
assert.throws(()=>api.parseDFF(new ArrayBuffer(14)))
assert.throws(()=>api.parseTXD(new ArrayBuffer(0)))
assert.throws(()=>api.parseDFF(Uint32Array.of(16,256,0).buffer))
for(const dxt of [1,3,5]){
 const t={dxt,w:3,h:3,data:new Uint8Array(dxt===1?8:16)}
 t.data[t.data.length-7]=248
 if(dxt===3)t.data.fill(255,0,8)
 if(dxt===5)t.data[0]=255
 const result=api.decodeTexture(t)
 assert.deepEqual([...result.rgba.slice(0,4)],[255,0,0,255])
 assert(!result.alpha)
}
const bytes=p=>{const b=fs.readFileSync(p);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}
async function main(){
 const png=await api.makePng(1,1,Uint8Array.of(23,54,99,145))
 const raw=require('node:zlib').inflateSync(png.slice(41,41+new DataView(png.buffer).getUint32(33)))
 assert.deepEqual([...raw],[1,23,54,99,145])
 const zip=await api.zipFiles([{name:'样例.glb',data:png.buffer}])
 assert.equal(new DataView(await zip.arrayBuffer()).getUint32(0,true),0x04034b50)
 for(const dir of process.argv.slice(2)){
 const d=bytes(path.join(dir,'player.dff')),t=bytes(path.join(dir,'player.txd'))
 const r=await api.convert(d,t,'test.glb')
 const glb=api.readGLB(r.data),{g,parts}=glb
 assert.equal(r.triangles,parts.reduce((n,q)=>n+q.idx.length/3,0))
 assert.ok(r.textures>0)
 for(const q of parts){
 for(const index of q.idx)assert(index<q.p.length/3)
 if(q.skin){
 const {weights,joints,bones}=q.skin
 for(let i=0;i<weights.length;i+=4){
 assert(Math.abs(weights.slice(i,i+4).reduce((s,v)=>s+v,0)-1)<1e-5)
 assert(joints.slice(i,i+4).every(v=>v<bones.length))
 }
 for(let i=0;i<q.p.length;i++)assert(Math.abs(q.p[i]-q.src[i])<1e-4,'Bind pose changed')
 }
 }
 assert(Math.abs(glb.box.center[1]-glb.box.dim[1]/2)<1e-4)
 const noSkin=api.readGLB((await api.convert(d,null,'plain.glb',()=>{},false)).data)
 assert(!noSkin.g.skins&&!noSkin.g.textures)
 console.log(path.basename(dir),r.triangles,'triangles',r.textures,'textures',r.joints,'joints',g.nodes.length,'nodes',r.warnings)
 }
 console.log('All checks passed')
}
main().catch(e=>{console.error(e);process.exitCode=1})

function safeName(name){
 return name.normalize('NFC').trim().replace(/\.glb$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+|[ .]+$/g,'').slice(0,120)||'model'
}
function classify(file,path=file.webkitRelativePath||file.name){
 const match=/^(.*)\.(dff|txd)$/i.exec(file.name)
 if(!match||file.name.startsWith('.'))return null
 return {file,dir:path.slice(0,path.length-file.name.length).replace(/\/$/,'').normalize('NFC'),base:match[1].normalize('NFC'),type:match[2].toLowerCase()}
}
function pairFiles(items){
 const groups=new Map(),jobs=[],seen=new Set(),unmatched=[]
 for(let item of items){
 const key=item.dir
 if(!groups.has(key))groups.set(key,{dff:[],txd:[]})
 groups.get(key)[item.type].push(item)
 }
 for(const [dir,{dff,txd}] of groups){
 const used=new Set()
 for(const d of dff){
 const same=txd.filter(t=>t.base.toLowerCase()===d.base.toLowerCase())
 const t=same.length===1?same[0]:txd.length===1?txd[0]:null
 if(t)used.add(t)
 const base=safeName(dir&&/^player$/i.test(d.base)?dir.split('/').pop():d.base)
 let name=base,num=1
 while(seen.has(name.toLowerCase()))name=base+'_'+(++num)
 seen.add(name.toLowerCase())
 const blocked=same.length>1||(!t&&txd.length>1)||(!dir&&dff.filter(o=>o.base.toLowerCase()===d.base.toLowerCase()).length>1)
 jobs.push({d,t,dir,name:name+'.glb',blocked})
 }
 unmatched.push(...txd.filter(t=>!used.has(t)))
 }
 return {jobs,unmatched}
}
async function dropped(transfer){
 const queue=Array.from(transfer.items||[],i=>({entry:i.webkitGetAsEntry?.(),file:i.getAsFile()}))
 const output=[]
 async function visit(entry,parent){
 const path=parent+entry.name
 if(entry.isFile){
 if(/\.(txd|dff)$/i.test(path))output.push(classify(await new Promise((ok,no)=>entry.file(ok,no)),path))
 }else if(entry.isDirectory){
 const reader=entry.createReader()
 while(true){
 const batch=await new Promise((ok,no)=>reader.readEntries(ok,no))
 if(!batch.length)break
 for(const child of batch)await visit(child,path+'/')
 }
 }
 }
 if(!queue.length)return Array.from(transfer.files,f=>classify(f)).filter(Boolean)
 for(const {entry,file} of queue){
 if(entry)await visit(entry,'')
 else if(file)output.push(classify(file))
 }
 return output.filter(Boolean)
}

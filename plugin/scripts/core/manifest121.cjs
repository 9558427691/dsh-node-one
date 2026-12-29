'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const crypto=require('node:crypto')
const name='MANIFEST.sha256'
async function inspect(dir,scan) {
  if(!dir || !scan.files.some(f=>f.path===name))return {status:'absent'}
  const byName=new Map(scan.files.filter(f=>f.path!==name).map(f=>[f.path,f.sha256]))
  if(!byName.has('00_总纲.md'))return {status:'unmanaged'}
  const file=path.join(dir,name)
  const text=await fs.readFile(file,'utf8')
  const bom=text.startsWith('\uFEFF')?'\uFEFF':''
  const entries=text.slice(bom.length).trimEnd().split(/\r?\n/).map(line=>/^([a-f0-9]{64})  (.+)$/.exec(line))
  if(scan.skipped.length || !entries.length || entries.some(x=>!x||!byName.has(x[2])) ||
      new Set(entries.map(x=>x[2])).size!==entries.length)return {status:'unmanaged'}
  const names=[...new Set([...entries.map(x=>x[2]),...byName.keys()])]
  if(names.some(n=>/[\r\n]/.test(n)))return {status:'unmanaged'}
  const eol=text.includes('\r\n')?'\r\n':'\n'
  const next=bom+names.map(n=>byName.get(n)+'  '+n).join(eol)+eol
  const stale=names.filter((n,i)=>entries[i]?.[1]!==byName.get(n))
  return {status:stale.length?'stale':'ok',stale,text,next,file}
}
async function sync(dir,scan,readAgain) {
  const result=await inspect(dir,scan)
  if(result.status!=='stale')return result.status
  const {file,next,text}=result
  const again=await readAgain()
  if(JSON.stringify(again.files)!==JSON.stringify(scan.files)||again.skipped.length||
     (await fs.lstat(file)).isSymbolicLink()||await fs.readFile(file,'utf8')!==text)throw Error('manifest_source_changed')
  const temp=file+'.'+crypto.randomUUID()+'.tmp'
  await fs.writeFile(temp,next,{flag:'wx'})
  try{await fs.rename(temp,file)}finally{await fs.rm(temp,{force:true})}
  return 'updated'
}
module.exports={inspect,sync}

'use strict'
// Local executable snapshots only. Never resolve a package name or download code.
// Only record packages you already trust to run. SHA-256 detects local drift,
// not the authenticity of the original package.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createHash,randomUUID}=require('node:crypto')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const check=(value,message)=>{if(!value)throw Error(message)}
const home=()=>path.resolve(process.env.DSH_HOME||path.join(os.homedir(),'.dsh'))
const store=()=>path.join(home(),'node-one-versions')
const stamp=()=>new Date().toISOString()
const allowedRoot=new Set(['package.json','index.js','client.js','selector.js','versions.cjs',
 'payload.cjs','verification110.cjs','cordis.patch.yml','icon.svg','LICENSE','README.md','CHANGELOG.md'])
const runtimeDirs=new Set(['scripts','locale','lab'])
function inspect(folder,strict=false) {
 const files=Object.create(null)
 function visit(prefix) {
  const dir=path.join(folder,prefix)
  for(const name of fs.readdirSync(dir).sort()){
   const rel=prefix?prefix+'/'+name:name
   const skip=name.startsWith('.')||name==='node_modules'||
    (!prefix&&!allowedRoot.has(name)&&!runtimeDirs.has(name))
   if(skip){check(!strict,'快照包含未登记文件');continue}
   const abs=path.join(folder,rel),stat=fs.lstatSync(abs)
   check(!stat.isSymbolicLink(),'禁止登记链接文件')
   if(stat.isDirectory()) {
    check(prefix||runtimeDirs.has(name),'快照文件类型异常')
    visit(rel)
   } else {
    check(stat.isFile()&&(prefix||allowedRoot.has(name)),'仅支持常规插件文件')
    if(prefix&&!/\.(?:[cm]?js|json|svg)$/.test(name)&&name!=='LICENSE'){
     check(!strict,'快照包含未登记文件')
     continue
    }
    files[rel]=sha(fs.readFileSync(abs))
   }
  }
 }
 check(fs.lstatSync(folder).isDirectory(),'请选择真实的插件目录')
 visit('')
 check(files['package.json']&&files['index.js']&&files['cordis.patch.yml'],'缺少插件运行文件')
 const pkg=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'))
 check(pkg.name==='dsh-node-one'&&typeof pkg.version==='string'&&/^\d+\.\d+\.\d+$/.test(pkg.version),'只接受 dsh-node-one 正式版本')
 return {version:pkg.version,tree:sha(JSON.stringify(files)),files}
}
function manager(mount=__dirname,root=store()){
 const index=path.join(root,'changes.jsonl')
 function history(){
  const rows=fs.existsSync(index)?fs.readFileSync(index,'utf8').split('\n').filter(Boolean).map(JSON.parse):[]
  rows.forEach((row,i)=>{
   check(row.action==='record'&&row.id==='r'+String(i+1).padStart(4,'0')&&
    typeof row.tree==='string'&&/^[0-9a-f]{64}$/.test(row.tree)&&typeof row.note==='string'&&
    typeof row.version==='string'&&/^\d+\.\d+\.\d+$/.test(row.version),'本地版本索引异常')
  })
  return rows
 }
 function directory(tree){
  check(typeof tree==='string'&&/^[0-9a-f]{64}$/.test(tree),'版本记录异常')
  return path.join(root,tree,'dsh-node-one')
 }
 function verify(row){
  const dir=directory(row.tree)
  check(fs.realpathSync(dir)===path.join(fs.realpathSync(root),row.tree,'dsh-node-one'),'历史副本路径异常')
  const snap=inspect(dir,true)
  check(snap.tree===row.tree&&snap.version===row.version,'历史副本校验失败')
  return snap
 }
 function record(source,note){
  check(typeof note==='string'&&note.trim()&&note.length<=180,'请提供 1 至 180 字的记录说明')
  const snap=inspect(source)
  fs.mkdirSync(root,{recursive:true})
  const lock=path.join(root,'record.lock')
  const fd=fs.openSync(lock,'wx')
  try{
   const rows=history(),known=rows.find(x=>x.tree===snap.tree)
   if(known){verify(known);return known}
   const dest=directory(snap.tree)
   if(!fs.existsSync(dest)){
    const stage=path.join(root,'.stage-'+randomUUID())
    const temp=path.join(stage,'dsh-node-one')
    fs.mkdirSync(stage)
    try{
     for(const name of Object.keys(snap.files)){
      const to=path.join(temp,name)
      fs.mkdirSync(path.dirname(to),{recursive:true})
      fs.copyFileSync(path.join(source,name),to,fs.constants.COPYFILE_EXCL)
     }
     check(inspect(temp,true).tree===snap.tree,'登记时文件发生了变化')
     fs.renameSync(stage,path.dirname(dest))
    }finally{fs.rmSync(stage,{force:true,recursive:true})}
   }
   verify(snap)
   const previous=rows.at(-1),before=previous?.files||{},after=snap.files
   const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>before[k]!==after[k]).length
   const row={action:'record',id:'r'+String(rows.length+1).padStart(4,'0'),time:stamp(),
    parent:previous?.id||null,...snap,note:note.trim(),changed}
   fs.appendFileSync(index,JSON.stringify(row)+'\n',{flush:true})
   return row
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
 }
 function list(){
  const installed=inspect(mount).tree
  return history().map(row=>{
   const {id,version,tree,note,changed,time}=row
   let verified=false
   try{verify(row);verified=true}catch{}
   return {id,version,note,changed,time,verified,active:installed===tree}
  })
 }
 return {root,directory,record,list,history,verify}
}
module.exports={manager,inspect,store,home}
if(require.main===module)try{
 const m=manager()
 const [cmd='list',source,...words]=process.argv.slice(2)
 if(cmd==='record'&&source&&words.length){
  const row=m.record(path.resolve(source),words.join(' '))
  console.log(row.id,row.version,row.tree)
 }else if(cmd==='list'&&!source)console.log(JSON.stringify(m.list(),null,2))
 else throw Error('node versions.cjs list | record <trusted-package-directory> <note>')
}catch(error){console.error(error.message);process.exitCode=1}

import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL,fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url)
export const here=fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)))
const fallbackVersion=require('./package.json').version
export const currentId=x=>typeof x?.get==='function'?x.get():x

// Only the local release store can supply a runtime. A Settings value is a
// record id, never an executable, package specifier, path or command.
export function releases(folder=here) {
 const {manager,store}=require('./versions.cjs')
 const root=store()
 // Loading an archived engine must never register the archive again.
 const relative=path.relative(fs.existsSync(root)?fs.realpathSync(root):root,folder)
 if(!relative||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))return null
 const registry=manager(folder,root)
 registry.record(folder,'本机安装的节点一代')
 function catalog(){
  const rows=registry.list(),active=rows.find(r=>r.active)
  if(!active?.verified)throw Error('当前文件有未记录的变动，请先完成记录和校验。')
  return {active:active.id,rows:rows.reverse()}
 }
 function target(id){
  if(typeof id!=='string'||!/^r[0-9]{4,}$/.test(id))throw Error('无效的记录编号')
  const row=registry.history().find(r=>r.id===id)
  if(!row)throw Error('此版本不在本机记录中')
  registry.verify(row)
  return {id,version:row.version,mounted:catalog().active===id,dir:registry.directory(row.tree)}
 }
 function logSelection(id){
  const file=path.join(root,'runtime.jsonl')
  const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8').trim().split('\n').at(-1)):null
  if(previous?.to===id)return
  fs.appendFileSync(file,JSON.stringify({at:new Date().toISOString(),from:previous?.to??null,to:id})+'\n',{flush:true})
 }
 return {catalog,target,logSelection}
}
export function schemaFor(z,list){
 const {rows,active}=list
 const choices=rows.map(row=>{
  const opt=z.const(row.id).description(row.version+' · '+row.id)
  opt.meta.nodeOne={id:row.id,version:row.version,verified:row.verified,note:row.note.slice(0,180),changed:row.changed,time:row.time}
  return opt
 })
 return z.object({nodeOneRevision:z.union(choices).default(active).volatile()})
}
export function platformSchema(){
 const roots=[process.env.DSH_PROFILE_DIR,path.join(require('./versions.cjs').home(),'profiles','desktop'),here].filter(Boolean)
 for(const dir of roots){
  try{
   const z=createRequire(path.resolve(dir,'package.json'))('@deepseek-ai/schemastery')
   if(z?.object)return z
  }catch{}
 }
 return null
}
export function initSelector(){
 try{
  const registry=releases(),z=registry&&platformSchema()
  if(registry)return {registry,Config:z?schemaFor(z,registry.catalog()):undefined}
 }catch(e){console.warn('[node-one] 版本目录暂不可用',e.message)}
 return {registry:null,Config:undefined}
}
export async function pickEngine(registry,setting,local){
 const id=currentId(setting)??registry?.catalog().active
 if(!id)return {id:null,version:fallbackVersion,engine:local}
 if(!registry)throw Error('当前环境未连接版本目录')
 const choice=registry.target(id)
 if(choice.mounted)return {...choice,engine:local}
 const prev=await import(pathToFileURL(path.join(choice.dir,'index.js')).href)
 const engine=typeof prev.applyEngine==='function'?prev.applyEngine:prev.apply
 if(typeof engine!=='function')throw Error('此版本没有可用的 DSH 入口')
 return {...choice,engine}
}
export function statusContext(ctx,choice){
 if(!choice.id)return ctx
 const tools=new Proxy(ctx.tools,{get(service,key){
  if(key==='register')return item=>{
   if(item.name!=='node_one_status')return service.register(item)
   return service.register({...item,async execute(...args){
    const result=await item.execute(...args)
    return result?.ok?{...result,version:choice.version,revisionId:choice.id}:result
   },output:{...item.output,render(args,v){
    const blocks=item.output.render(args,v)
    return v.ok?[...blocks,{type:'text',text:'版本记录 '+choice.id+' · '+choice.version}]:blocks
   }}})
  }
  const v=service[key]
  return typeof v==='function'?v.bind(service):v
 }})
 return new Proxy(ctx,{get(o,k){
  if(k==='tools')return tools
  const v=o[k]
  return typeof v==='function'?v.bind(o):v
 }})
}

import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
const plugin=fileURLToPath(new URL('../plugin/',import.meta.url))
const {manager,inspect}=createRequire(import.meta.url)('../plugin/versions.cjs')
test('a fresh installation records itself, retains its chooser and hot-reloads a verified previous runtime',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'node-chooser-'))
 const env={DSH_HOME:process.env.DSH_HOME,DSH_PROFILE_DIR:process.env.DSH_PROFILE_DIR}
 t.after(()=>{
  for(const [k,v] of Object.entries(env))if(v===undefined)delete process.env[k];else process.env[k]=v
  if(path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('node-chooser-'))fs.rmSync(root,{recursive:true,force:true})
 })
 process.env.DSH_HOME=path.join(root,'home')
 process.env.DSH_PROFILE_DIR=path.join(root,'profile')
 const mount=path.join(root,'a portable install')
 fs.cpSync(plugin,mount,{recursive:true})
 const selector=await import(pathToFileURL(path.join(mount,'selector.js')).href)
 const m=manager(mount)
 const initial=selector.initSelector()
 assert.ok(initial.registry)
 const active=m.history()[0]
 assert.equal(m.history().length,1)
 assert.equal(initial.registry.catalog().active,active.id)
 assert.throws(()=>initial.registry.target('../index.js'),/编号/)
 assert.throws(()=>initial.registry.target('r9999'),/记录/)
 const previous=path.join(root,'previous')
 fs.cpSync(mount,previous,{recursive:true})
 fs.appendFileSync(path.join(previous,'index.js'),'\n// alternate build\n')
 const alternate=m.record(previous,'alternate build')
 const fixture=path.join(root,'fixture')
 fs.mkdirSync(fixture)
 fs.writeFileSync(path.join(fixture,'index.js'),"export function apply(ctx){ctx.tools.register({name:'node_one_status',execute:async()=>({ok:true,fixture:true}),output:{render:()=>[]}})}")
 fs.writeFileSync(path.join(fixture,'package.json'),JSON.stringify({name:'dsh-node-one',type:'module',version:'1.0.0'}))
 fs.writeFileSync(path.join(fixture,'cordis.patch.yml'),'[]')
 const old=m.record(fixture,'earlier engine')
 // Stub only the schema builder. DSH host validation runs separately.
 const mod=path.join(process.env.DSH_PROFILE_DIR,'node_modules/@deepseek-ai/schemastery')
 fs.mkdirSync(mod,{recursive:true})
 fs.writeFileSync(path.join(mod,'index.js'),"module.exports={const:id=>({id,meta:{},description(){return this}}),union:list=>({list,default(id){this.id=id;return this},volatile(){return this}}),object:fields=>fields}")
 const api=await import(pathToFileURL(path.join(mount,'index.js')).href)
 assert.equal(api.Config.nodeOneRevision.id,active.id)
 assert.equal(api.Config.nodeOneRevision.list.length,3)
 assert.ok(api.Config.nodeOneRevision.list.every(k=>k.meta.nodeOne.verified))
 const run=async row=>{
  const hooks={},restarts=[]
  const tools=new Map(),skills=new Map(),teardown=[]
  const mock={skills:{register:x=>skills.set(x.name,x)},tools:{register:x=>tools.set(x.name,x),guard(){}},
   fiber:{async restart(){restarts.push(true)}},effect:fn=>teardown.push(fn()),on(k,fn){hooks[k]=fn},get(){},systemPrompt:{section(){}}}
  let incoming=row.id
  await api.apply(mock,{auto:false,activate:false,nodeOneRevision:{get:()=>incoming}})
  const update=hooks['loader/volatile-update']
  assert.ok(update)
  await update([['nodeOneRevision']])
  incoming=row.id===old.id?active.id:old.id
  await update([['other']])
  assert.equal(restarts.length,0)
  await update([['nodeOneRevision']])
  await update([['nodeOneRevision']])
  assert.equal(restarts.length,1)
  assert.deepEqual(skills.get('node-one-version').invocation,{userInvocable:true,modelInvocable:false})
  assert.equal(tools.size,row===old?1:13)
  const status=await tools.get('node_one_status').execute({})
  assert.equal(status.version,row.version)
  assert.equal(status.revisionId,row.id)
  assert.equal(!!status.fixture,row===old)
  for(const fn of teardown.reverse())if(typeof fn==='function')fn()
  assert.equal(inspect(mount).tree,active.tree)
 }
 for(const x of [active,alternate,old,active])await run(x)
 assert.equal(m.history().length,3)
 const history=fs.readFileSync(path.join(m.root,'runtime.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l))
 assert.deepEqual(history.map(x=>x.to),[active,alternate,old,active].map(x=>x.id))
 fs.appendFileSync(path.join(m.directory(alternate.tree),'index.js'),'unrecorded')
 await assert.rejects(()=>run(alternate),/校验/)
})

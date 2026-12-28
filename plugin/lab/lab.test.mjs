import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {run} from './ledger.js'
import {apply} from './index.js'
import {plan} from './bridge.js'
function setup(t){
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'node-one-lab-'))
 t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}))
 const cfg={project:'fixture',revision:'r1',workspace}
 return {cfg,call:(action,a={})=>run(cfg,{action,id:'A',actor:'A',...a})}
}
test('注册替身只检查工具与技能声明',()=>{
 const tools=[],skills=[]
 apply({tools:{register:v=>tools.push(v)},skills:{register:v=>skills.push(v)}})
 assert.equal(tools[0].name,'node_one_lab')
 assert.ok(skills.some(x=>x.name==='node-lab-reflect'))
})
test('独立模式不声称验证，旧写入序号应拒绝',t=>{
 const {call}=setup(t)
 call('open',{title:'test',command:'example',acceptance:'known result'})
 assert.throws(()=>call('submit',{before:'cp-0001'}))
 assert.throws(()=>call('decision',{id:'N',title:'t',expectedSeq:0}))
 assert.equal(call('status').seq,1)
})
test('共享路径要先交出，独立模式不验收集成结果',t=>{
 const {call}=setup(t)
 const base={title:'x',scope:'s',behavior:'b',boundaryTest:'test',rollback:'r'}
 call('slice',{...base,writes:['src']})
 call('slice',{...base,id:'B',writes:['src/app.js']})
 call('begin')
 assert.throws(()=>call('begin',{id:'B'}))
 call('release',{note:'n'})
 call('begin',{id:'B'})
 assert.throws(()=>call('accept',{actor:'other'}))
})
test('分片另列资产、超限和跳过项',()=>{
 const data=plan({current:{files:[{path:'img.jpg',size:20},{path:'app.js',size:1400},{path:'play.js',size:100}],skipped:['third']}},{partBytes:1024})
 assert.deepEqual(data.parts[0].paths,['play.js'])
 assert.equal(data.separate.length,2)
 assert.equal(data.skipped.length,1)
})
test('迁移不继承生效状态',t=>{
 const {call}=setup(t)
 call('gap_open',{title:'gap',scope:'new',evidence:'source'})
 const packet={format:'node-one-lab/card-1',label:'elsewhere',id:'old',version:3,
  card:{scope:'old',title:'t',when:'w',steps:['x'],output:'o',avoid:'a',retireWhen:'r',status:'ACTIVE'}}
 const res=call('skill_import',{gap:'A',id:'B',packet,context:'new context'})
 assert.equal(res.item.status,'DRAFT')
 assert.equal(call('catalog').cards.length,0)
})
test('流光请求只到待观察',t=>{
 const {cfg}=setup(t)
 for(const name of ['01-frame','02-forecast','03-debt','04-route']){
   const a=JSON.parse(fs.readFileSync(new URL('./examples/liuguang/'+name+'.json',import.meta.url),'utf8'))
   run(cfg,a)
 }
 assert.equal(run(cfg,{action:'inspect',id:'M-01'}).item.status,'WAITING')
})

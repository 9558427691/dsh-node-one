import {run} from './ledger.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
function setup(t){
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'n1-'))
 t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}))
 const cfg={project:'fixture',workspace,revision:'r'}
 const call=(action,args={})=>run(cfg,{action,actor:'author',id:'K',...args})
 call('gap_open',{id:'G',scope:'验收',title:'留出对照和验收',evidence:'fixture'})
 assert.ok(call('radar').opportunities.length)
 const r=call('study',{id:'R',gap:'G'})
 assert.ok(r.item.comparison.approaches.length)
 call('experiment',{research:'R',reference:'dsh-evolution-lab',title:'fixture',mechanism:'fixture',omit:'fixture',falsifier:'fixture',
   testSet:'A',baselineChecks:['a'],candidateChecks:['a','b'],caseIds:['1','2'],holdouts:['3','4'],minGain:0.1})
 const observations=['1','2','3','4'].map((caseId,i)=>({caseId,evidence:'log'+i,expected:!!(i%2),facts:{a:true,b:!!(i%2)}}))
 return {cfg,call,observations,testSet:'A'}
}
test('研究到采纳，再因现场误报自动停用',t=>{
 const {call,observations,testSet}=setup(t)
 assert.equal(call('replay',{testSet,observations}).item.status,'REVIEW')
 const ok={actor:'other',note:'fixture',evidence:'review'}
 assert.throws(()=>call('skill_adopt',{...ok,actor:'AUTHOR'}))
 call('skill_adopt',ok)
 assert.equal(call('catalog').cards.length,1)
 call('field_check',{testSet,observations:[{caseId:'5',facts:{a:true,b:true},expected:false,evidence:'fail'}]})
 assert.equal(call('catalog').cards.length,0)
})
test('保留组无增益不能采纳',t=>{
 const {call,observations,testSet}=setup(t)
 observations[2].facts.a=false
 assert.equal(call('replay',{testSet,observations}).item.status,'BLOCKED')
 assert.throws(()=>call('skill_adopt',{actor:'other',note:'n',evidence:'e'}))
})
test('拒绝单填数据、缺失或重复观察，并保持原计划',t=>{
 const {call,observations,testSet}=setup(t)
 assert.throws(()=>call('skill_sample'))
 assert.throws(()=>call('replay',{testSet,observations:observations.slice(1)}))
 observations[1].caseId='1'
 assert.throws(()=>call('replay',{testSet,observations}))
 assert.equal(call('inspect').item.versions[0].samples.length,0)
})
test('退化与误放不能用平均值抵消',t=>{
 const {call,observations,testSet}=setup(t)
 observations[0].facts.b=true
 assert.equal(call('replay',{testSet,observations}).item.status,'BLOCKED')
})
import {execute} from './learning/connect.js'
test('自主研究只挑一次，默认不出网',async t=>{
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'n1-'))
 t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}))
 const cfg={project:'fixture',workspace,revision:'r'}
 run(cfg,{action:'gap_open',actor:'A',id:'gap',title:'测试验收',scope:'用例',evidence:'fixture'})
 const a={action:'harvest',actor:'A'}
 await assert.rejects(execute(cfg,{...a,online:true}))
 const r=await execute(cfg,a)
 assert.equal(r.item.linked,'gap')
 assert.equal((await execute(cfg,a)).action,'idle')
})

test('只读汇总分开报告待复核、采纳和现场停用',t=>{
 const {call,observations,testSet}=setup(t)
 const seq=call('replay',{testSet,observations}).seq
 const read=()=>call('brief',{scope:'验收'})
 const r=read()
 assert.equal(r.seq,seq)
 assert.match(r.answer,/保留组正确数 1→2\/2/)
 assert.match(r.answer,/待独立复核/)
 assert.equal(call('status').seq,seq)
 assert.throws(()=>call('brief',{scope:'其他'}))
 call('skill_adopt',{actor:'reviewer',note:'fixture',evidence:'review'})
 assert.match(read().answer,/已采纳/)
 call('field_check',{testSet,observations:[{caseId:'5',facts:{a:true,b:true},expected:false,evidence:'fail'}]})
 assert.match(read().answer,/已停用/)
 assert.equal(read().records[0].fieldFailure,'fail')
})
test('未改善的保留组不可写成已采纳',t=>{
 const {call,observations,testSet}=setup(t)
 observations[2].facts.a=false
 call('replay',{testSet,observations})
 const r=call('brief',{scope:'验收'})
 assert.match(r.answer,/未达标/)
 assert.ok(r.records[0].blockers.length)
})
test('限定范围的空闲研究不返回其他任务线索',async t=>{
 const {call,cfg}=setup(t)
 call('gap_open',{id:'G2',scope:'其他',title:'private',evidence:'fixture'})
 assert.equal(call('radar',{scope:'验收'}).opportunities.length,0)
 assert.equal(call('radar').opportunities.length,1)
 const idle=await execute(cfg,{action:'harvest',actor:'author',scope:'空白'})
 assert.equal(idle.action,'idle')
 assert.deepEqual(idle.opportunities,[])
 assert.deepEqual(idle.ideas,[])
})

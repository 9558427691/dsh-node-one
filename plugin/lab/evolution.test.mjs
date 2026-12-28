// Fixture-only drafts. These examples do not describe a real project.
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, catalog, signals, guide } from './evolution.js'

const definition = {
  title:'顺序观察', scope:'fixture', when:'同一界面', steps:['固定输入','观察后续动作'],
  output:'体验记录', avoid:'非交互场景', retireWhen:'漏判增加'
}
const protocol = { baseline:'旧流程，固定同一输入', metric:'每例漏判个数',
  direction:'lower', minGain:1, cases:['普通','边界'] }

function setup() {
  const state = new Map()
  const s = { current:{id:'cp-1',treeHash:'treeA'} }
  const run = (action,extra={}) => apply(state,{actor:'owner',id:'S',action,...extra},s)
  run('gap_open',{id:'G',title:'发现漏项',scope:'fixture',evidence:'fixture/G'})
  run('skill_propose',{gap:'G',...definition})
  const sample = (i,extra={}) => run('skill_sample',{
    caseId:protocol.cases[i], baseValue:2, newValue:1, baseEvidence:'fixture/b'+i,
    newEvidence:'fixture/n'+i, comparable:true,safeToUse:true,note:'合成输入',...extra })
  const adopt = (actor='reviewer') => run('skill_adopt',{actor,note:'复核说明',evidence:'fixture/review'})
  const cycle = () => { run('skill_plan',protocol); sample(0); sample(1); adopt() }
  const revise = () => run('skill_revise',{...definition,title:'新顺序',note:'改写观察次序'})
  return {s,state,run,sample,adopt,cycle,revise}
}

test('未采纳的方案不得进入目录，方法缺口可以关联原反思',()=>{
  const {state,run}=setup()
  state.set('M',{id:'M',kind:'reflection',scope:'fixture',status:'REFRAME',rounds:[]})
  assert.equal(signals(state)[0].linked,'M')
  run('gap_open',{id:'G2',scope:'fixture',title:'指标',evidence:'fixture/M',linked:'M'})
  assert.equal(signals(state)[0].linked,'G2')
  run('gap_dismiss',{id:'G2',note:'属于旧指标误判',evidence:'fixture/G2'})
  assert.deepEqual(signals(state),[])
  assert.deepEqual(catalog(state),[])
  assert.match(guide(state.get('S'),state),/对照/)
})
test('计划预先冻结，不能重复使用样本或证据',()=>{
  const {run,sample,adopt}=setup()
  assert.throws(()=>sample(0))
  assert.throws(()=>run('skill_plan',{...protocol,cases:['A','A']}))
  run('skill_plan',protocol)
  assert.throws(()=>run('skill_plan',{...protocol,minGain:0.5}))
  sample(0)
  assert.throws(()=>sample(0))
  assert.throws(()=>sample(1,{baseEvidence:'fixture/n0'}))
  assert.throws(()=>adopt())
})
test('同一背景版本和复核者条件不可省略',()=>{
  const {run,sample,adopt,s}=setup()
  run('skill_plan',{...protocol,actor:'planner'})
  sample(0,{actor:'collector'})
  s.current.treeHash='treeB'
  assert.throws(()=>sample(1))
  s.current.treeHash='treeA'
  sample(1,{actor:'collector'})
  for (const actor of ['collector','owner','planner']) assert.throws(()=>adopt(actor))
  s.current.id='cp-2'
  assert.throws(()=>adopt())
})
for (const [why,kwargs] of [
  ['即使均值达标也不掩盖退化',{newValue:3}],
  ['无法比较',{comparable:false}],
  ['触及停用条件',{safeToUse:false}]
]) test(why,()=>{
  const {run,sample,adopt,state}=setup()
  run('skill_plan',protocol)
  sample(0,{baseValue:6})
  sample(1,kwargs)
  assert.throws(()=>adopt())
  assert.equal(state.get('S').status,'BLOCKED')
  run('skill_discard',{note:'保留反例'})
  assert.equal(state.get('S').versions[0].samples.length,2)
  assert.equal(state.get('G').status,'OPEN')
  assert.deepEqual(catalog(state),[])
})
test('均值改善不足，拒绝采纳',()=>{
  const {run,sample,adopt}=setup()
  run('skill_plan',{...protocol,direction:'higher',minGain:1})
  sample(0,{newValue:2});sample(1,{newValue:3})
  assert.throws(()=>adopt())
})
test('新草稿不替换已采纳版，回退保留历史，退役后移出目录',()=>{
  const {run,state,cycle,revise}=setup()
  cycle()
  revise()
  assert.equal(catalog(state)[0].version,1)
  cycle()
  assert.equal(catalog(state)[0].version,2)
  const card=catalog(state)[0]
  card.steps.pop()
  assert.equal(catalog(state)[0].steps.length,2)
  const reason={note:'新场景失效',evidence:'fixture/incident'}
  assert.throws(()=>run('skill_rollback',{restoreVersion:2,...reason}))
  run('skill_rollback',{restoreVersion:1,...reason})
  assert.equal(catalog(state)[0].version,1)
  run('skill_retire',reason)
  assert.deepEqual(catalog(state),[])
  assert.equal(state.get('G').status,'OPEN')
  assert.equal(state.get('S').versions[1].status,'ROLLED_BACK')
})

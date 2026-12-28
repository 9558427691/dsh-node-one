// Proposed scenarios for a future validation round, using synthetic observations only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {apply} from './reflection.js'
const s={current:{id:'cp-0001',treeHash:'t'}}
function setup(){
 const m=new Map()
 const call=(action,args={})=>apply(m,{id:'R',actor:'a',action,...args},s)
 const frame={title:'example',scope:'s',question:'q',assumption:'a',metric:'m',criterionRisk:'risk'}
 const plan={method:'one',alternative:'two',reason:'example',prediction:'p',counterexample:'!p',probe:'action',methodMetric:'saved wrong fix'}
 const obs={source:'external',environment:'test fixture',outcome:'contradicts',evidence:'log-1',observation:'not p',limit:'fixture'}
 const j={criterion:'adequate',choice:'keep',usefulness:'helped',methodEvidence:'comparison-2',rival:'another reason',note:'n',next:'probe',trigger:'again'}
 call('frame',frame);call('forecast',plan)
 return {m,call,frame,plan,obs,j}
}
test('预测错误仍可保留帮助决策的方法',()=>{
 const {m,call,obs,j}=setup()
 call('observe',obs);call('rethink',j)
 assert.equal(m.get('R').status,'CANDIDATE')
})
test('预测正确不能充当方法效用证据',()=>{
 const {call,obs,j}=setup()
 call('observe',{...obs,outcome:'supports'})
 assert.throws(()=>call('rethink',{...j,methodEvidence:obs.evidence}))
})
test('换法必须使用上一轮备选',()=>{
 const {m,call,plan,obs,j}=setup()
 call('observe',obs)
 call('rethink',{...j,choice:'switch',usefulness:'unclear'})
 assert.throws(()=>call('forecast',plan))
 call('forecast',{...plan,method:'two',alternative:'one'})
 call('observe',obs)
 call('rethink',{...j,choice:'switch',usefulness:'unclear'})
 assert.equal(m.get('R').status,'BUDGET_STOP')
})
test('不能递归挑战挑战本身',()=>{
 const {call,frame,plan,obs,j}=setup()
 call('observe',obs);call('rethink',j)
 const q={...frame,id:'C',linked:'R',baseline:'two',costLimit:'5 min'}
 call('challenge',q)
 call('forecast',{...plan,id:'C'})
 call('observe',{...obs,id:'C'})
 call('rethink',{...j,id:'C'})
 assert.throws(()=>call('challenge',{...q,id:'Z',linked:'C'}))
})
test('改指标须保留原问题',()=>{
 const {m,call,frame,obs,j}=setup()
 call('observe',obs)
 assert.throws(()=>call('rethink',{...j,criterion:'flawed'}))
 call('rethink',{...j,criterion:'flawed',choice:'reframe',revision:'new metric',usefulness:'unclear'})
 assert.throws(()=>call('frame',{...frame,id:'N',linked:'R'}))
 assert.equal(m.get('R').metric,'m')
})

import {brief} from './brief.js'
test('简报区分预测和方法，原始证据不拼入答复',()=>{
 const {m,call,obs,j}=setup()
 call('observe',obs);call('rethink',j)
 const r=brief(m,{scope:'s'})
 assert.match(r.answer,/与预测相反，方法有帮助/)
 assert.doesNotMatch(r.answer,/log-1|fixture/)
 assert.equal(r.records[0].methodEvidence,j.methodEvidence)
 assert.equal(brief(m,{scope:'s',body:r.answer}).kept,0)
 assert.equal(brief(m,{scope:'other'}).records.length,0)
})

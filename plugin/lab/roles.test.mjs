// 草稿。只使用内存中的 Map，不读写任何真实台账。
import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,guide} from './roles.js'

function fixture() {
  const items = new Map()
  const s = {current:{id:'cp-0001',treeHash:'draft'}}
  const cmd = (action,id,actor,params={})=>apply(items,{action,id,actor,...params},s)
  const start = (id,actor,hat='lead',scope='example')=>cmd('role_start',id,actor,{
    scope,hat,boundary:'只写方案',allowance:'一轮',question:'需要哪种对照？',trigger:'前提改变'
  })
  return {items,cmd,start}
}
const note = {note:'范围和依据已留档',evidence:'fixture://decision'}
const to = targetRole=>({targetRole,note:'本轮移交'})

test('主问题和附加欠验项全部处理后才可退位',()=>{
  const {cmd,start,items}=fixture()
  start('R','A')
  cmd('debt','D','A',{roleId:'R',title:'环境',trigger:'恢复验证后'})
  assert.throws(()=>cmd('role_retire','R','A',note))
  cmd('resolve','R.q1','A',note)
  assert.throws(()=>cmd('role_retire','R','A',note))
  assert.throws(()=>cmd('settle','D','B',note))
  cmd('settle','D','A',note)
  cmd('role_retire','R','A',note)
  cmd('role_return','R','A',{question:'还缺什么？',allowance:'一轮',note:'前提改变',linked:'D'})
  assert.equal(items.get('R.q1').status,'DONE')
  assert.equal(items.get('R.q2').linked,'D')
  assert.equal(items.get('R').term,2)
})

test('接收方确认前冻结责任，不接受冒领或循环交接',()=>{
  const {cmd,start,items}=fixture()
  start('A1','A','critic')
  start('B1','B','reality')
  cmd('debt','D','A',{roleId:'A1',title:'补观察记录',trigger:'有测试授权'})
  cmd('role_merge','A1','A',to('B1'))
  assert.equal(items.get('D').owner,'A')
  assert.match(guide(items.get('B1'),items),/A1/)
  assert.throws(()=>cmd('role_accept','A1','A',to('B1')))
  assert.throws(()=>cmd('settle','D','A',note))
  assert.throws(()=>cmd('role_transfer','B1','B',to('A1')))
  cmd('role_accept','A1','B',to('B1'))
  assert.equal(items.get('A1').status,'MERGED')
  assert.equal(items.get('A1.q1').owner,'B')
  assert.equal(items.get('D').roleId,'B1')
  cmd('role_return','A1','A',{question:'新前提是否成立？',allowance:'一次',note:'场景改变'})
  assert.throws(()=>cmd('role_transfer','B1','B',to('A1')))
  assert.deepEqual(items.get('D').route,['A1','B1'])
})

test('拒收保留原负责人，重新发起移交可继续',()=>{
  const {cmd,start,items}=fixture()
  start('R1','A')
  start('R2','B')
  cmd('role_transfer','R1','A',to('R2'))
  cmd('role_cancel','R1','B',to('R2'))
  assert.equal(items.get('R1.q1').owner,'A')
  assert.equal(items.get('R1').status,'ACTIVE')
  cmd('role_transfer','R1','A',to('R2'))
  cmd('role_accept','R1','B',to('R2'))
  assert.equal(items.get('R1').status,'RETIRED')
  assert.equal(items.get('R1.q1').owner,'B')
})

test('建造者换帽或退位都不能冒充同范围的独立复现者',()=>{
  const {cmd,start}=fixture()
  start('T','A','builder')
  start('V','B','verifier')
  assert.throws(()=>cmd('role_merge','T','A',to('V')))
  cmd('resolve','T.q1','A',note)
  cmd('role_retire','T','A',note)
  assert.throws(()=>start('V2','A','verifier'))
  start('V3','A','verifier','other-scope')
})

test('个人决策保持旧调用格式，角色引用不改变原问题',()=>{
  const {cmd,start,items}=fixture()
  cmd('decision','P','A',{title:'取舍'})
  cmd('resolve','P','A',note)
  start('R','A')
  cmd('decision','Q','A',{title:'后续问题',roleId:'R',linked:'P'})
  assert.equal(items.get('P').status,'DONE')
  assert.equal(items.get('Q').status,'OPEN')
})

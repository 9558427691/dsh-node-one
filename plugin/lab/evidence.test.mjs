// Drafts only. Build an isolated, synthetic lineage, never use the user's ledger.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {apply, axes, snapshot, describe} from './evidence.js'

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'node-lab-evidence-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'manifests'))
  const put=(file,data)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(data))
  const add=(file,row)=>fs.appendFileSync(path.join(dir,file+'.ndjson'),JSON.stringify(row)+'\n')
  const points=['cp-0001','cp-0002','cp-0003'].map((id,i)=>({id,treeHash:'tree'+i,skipped:[]}))
  const current=i=>put('meta.json',{checkpoints:points.slice(0,i+1),current:points[i].id})
  const manifest=i=>put('manifests/'+points[i].id+'.json',points[i])
  points.forEach((p,i)=>manifest(i))
  current(1)
  const proof=(i,extra={})=>add('evidence',{checkpoint:points[i].id,treeHash:points[i].treeHash,
    command:'node demo.js',at:new Date((i+1)*1000).toISOString(),passed:i!==0,exitCode:i===0?1:0,...extra})
  const report=(i,extra={})=>add('reviews',{checkpoint:points[i].id,treeHash:points[i].treeHash,
    independent:true,contextTruncated:false,verdict:'approve',...extra})
  proof(0);proof(1)
  const state=new Map(), item=()=>state.get('F')
  const action=(action,extra={})=>apply(state,{action,id:'F',actor:'B',...extra},snapshot(dir))
  action('open',{title:'模拟行为',acceptance:'可观察结果',command:'node demo.js'})
  const submit=(extra={})=>action('submit',{actor:'A',before:points[0].id,...extra})
  const sign=(axis,extra={})=>action('review',{axis,note:'仅临时样例',evidence:'fixture',complete:true,
    reran:axis==='evidence',verdict:'approve',...extra})
  return {dir,points,current,manifest,proof,report,submit,action,sign,item}
}

test('后一个检查点没有上一个检查点的评审',t=>{
  const f=fixture(t)
  f.report(0)
  assert.equal(snapshot(f.dir).advisory,null)
  f.report(1)
  assert.equal(snapshot(f.dir).advisory.independence,'unknown')
  f.report(1,{treeHash:'other'})
  assert.equal(snapshot(f.dir).advisory.mismatch,true)
})
test('不完整材料降级处理，补验需单独声明',t=>{
  const f=fixture(t)
  f.report(1,{contextTruncated:true})
  const s=snapshot(f.dir)
  assert.equal(s.advisory.rawVerdict,'approve')
  assert.equal(s.advisory.verdict,'needs_info')
  f.submit()
  assert.throws(()=>f.sign('spec',{truncated:true}))
  assert.throws(()=>f.sign('evidence'))
  for(const axis of axes)f.sign(axis,{coverage:'独立逐文件补查，参见模拟记录'})
  f.action('close')
  assert.equal(f.item().status,'CLOSED')
})
test('共同修改者不能通过换大小写自签或换人提交绕过',t=>{
  const f=fixture(t)
  f.submit({coFixers:['C']})
  const old=f.item().submission
  f.submit({actor:'D'})
  for(const actor of ['a','Ｃ','D'])assert.throws(()=>f.sign('spec',{actor}))
  assert.throws(()=>f.sign('spec',{expectedSubmission:old}))
  assert.throws(()=>f.sign('evidence',{reran:false}))
  for(const axis of axes)f.sign(axis)
  assert.throws(()=>f.action('close',{actor:'C'}))
  f.action('close')
  f.action('reopen',{note:'模拟重开'})
  assert.equal(f.item().status,'OPEN')
  assert.equal(f.item().reviews,undefined)
})
test('即使同命令再次通过，旧签字也不能转给新记录',t=>{
  const f=fixture(t)
  f.submit()
  for(const axis of axes)f.sign(axis)
  f.proof(1,{at:new Date(4000).toISOString()})
  assert.throws(()=>f.action('close'))
  assert.throws(()=>f.sign('spec'))
  f.submit()
  assert.equal(describe(f.item(),snapshot(f.dir)).blocks.length,4)
})
test('新记录的指纹不符时不回退到更早的成功',t=>{
  const f=fixture(t)
  f.proof(1,{treeHash:'other'})
  assert.throws(()=>f.submit())
})
test('跳过的范围需补验，同版本评审变化应再次签字',t=>{
  const f=fixture(t)
  f.points[0].skipped=[{path:'optional.txt'}]
  f.manifest(0)
  f.submit()
  assert.throws(()=>f.sign('evidence'))
  for(const axis of axes)f.sign(axis,{coverage:'模拟补验报告'})
  f.report(1,{verdict:'request_changes'})
  assert.throws(()=>f.action('close'))
  f.report(1)
  assert.throws(()=>f.action('close'))
  f.sign('evidence',{coverage:'再次补验'})
  f.action('close')
  f.current(2)
  assert.equal(describe(f.item(),snapshot(f.dir)).currentVersion,false)
})
test('旧版未完成项保留可读，补提后才能继续签字',t=>{
  const f=fixture(t)
  f.submit()
  delete f.item().submission
  assert.throws(()=>f.action('close'))
  assert.throws(()=>f.sign('spec'))
  f.submit()
  f.sign('spec')
})

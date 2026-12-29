import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {apply} from '../plugin/scripts/index.js'
import {run} from '../plugin/scripts/ledger.js'
import {weeklyAction} from '../plugin/scripts/weekly.js'

const gap={action:'gap_open',id:'g-01',actor:'qa',title:'误判目录',scope:'UI',evidence:'不要把原始证据传入摘要'}
const recommendation={evidenceSeq:1,finding:'只读操作被误拦',suggestion:'识别目标目录',metric:'在固定样本中比对误拦截次数，回归则撤销'}
function fixture(t,ask,weeklyFeedback=true){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'lab-weekly-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const config={workspace:base,project:'test',revision:'demo',weeklyFeedback}
  let lab
  apply({tools:{register:tool=>lab=tool},skills:{register(){}},get:k=>k==='userQuestions'?{ask}:undefined},config)
  async function call(action,args={}){
    const value=await lab.execute({action,...args},{agent:{},signal:new AbortController().signal})
    assert.deepEqual(value,JSON.parse(JSON.stringify(value)))
    return value
  }
  const file=path.join(base,'ledger-v2.json')
  return {base,call,config,file}
}
function select(index){return async ({questions:[q]})=>({answers:[{id:q.id,selected:[q.options[index].label]}]})}

test('DSH 只附一次提示，用户明确授权后才分享有限摘要并保存有依据的建议',async t=>{
  let n=0
  const {call,base,file}=fixture(t,async q=>{n++;return select(1)(q)})
  assert.equal((await call('weekly_check')).status,'empty')
  const {weeklyFeedback}=await call('gap_open',gap)
  const {reviewId}=weeklyFeedback
  assert.equal(weeklyFeedback.due,true)
  assert.equal((await call('status')).weeklyFeedback,undefined)
  assert.equal(n,0)
  const old=fs.readFileSync(file)
  const report={reviewId,actor:'AI',recommendations:[recommendation]}
  assert.equal((await call('weekly_report',report)).ok,false)
  assert.equal((await call('weekly_decide',{reviewId:'wrong'})).ok,false)
  const consent=await call('weekly_decide',{reviewId})
  assert.equal(consent.status,'authorized')
  assert.equal(consent.summary.sample[0].title,gap.title)
  assert(!JSON.stringify(consent).includes(gap.evidence))
  assert.equal((await call('weekly_decide',{reviewId})).summary,undefined)
  assert.equal(n,1)
  assert.equal((await call('weekly_report',{...report,recommendations:[{...recommendation,evidenceSeq:4}]})).ok,false)
  assert.equal((await call('weekly_report',report)).applied,false)
  assert.equal((await call('weekly_report',report)).ok,false)
  const history=await call('weekly_history')
  assert.equal(history.file,path.join(base,'weekly-reviews-v1.json'))
  assert.deepEqual(history.reviews[0].report.recommendations,[recommendation])
  assert.deepEqual(fs.readFileSync(file),old)
})
test('拒绝、取消、无回答均不读取损坏台账，模型不得自签',async t=>{
  for(const ask of [select(0),async()=>{throw Error('cancel')},async()=>({answers:[]})]){
    const {call,file}=fixture(t,ask)
    fs.writeFileSync(file,'bad JSON')
    const {reviewId}=await call('weekly_check')
    const r=await call('weekly_decide',{reviewId,consent:true})
    assert.equal(r.status,'skipped')
    assert.equal(r.summary,undefined)
    assert.equal((await call('weekly_check')).due,false)
  }
})
test('无界面时只产生一次本地选择表，并能在手动选择后继续',async t=>{
  const {call,config}=fixture(t)
  run(config,gap)
  const {reviewId}=await call('weekly_check')
  const start=await call('weekly_decide',{reviewId})
  assert.equal(start.status,'awaiting_local')
  assert.equal((await call('weekly_decide',{reviewId})).summary,undefined)
  const form=fs.readFileSync(start.file,'utf8')
  fs.writeFileSync(start.file,form.replaceAll('[ ]','[x]'))
  assert.equal((await call('weekly_decide',{reviewId})).summary,undefined)
  fs.writeFileSync(start.file,form.replace('[ ] 仅本次同意','[x] 仅本次同意'))
  const result=await call('weekly_decide',{reviewId})
  assert.equal(result.summary.sample.length,1)
  assert.equal((await call('weekly_report',{reviewId,actor:'ai',recommendations:[],note:'无可靠比较'})).ok,true)
})
test('隔离工作区、七天去重、关闭提示、拒绝过期编号',async t=>{
  const {config,base}=fixture(t)
  const other=fixture(t,null,false)
  run(config,gap)
  const ctx={key:'local:test',base}
  const t0=Date.now()-7*86400000
  const req={action:'weekly_check'}
  const first=weeklyAction(ctx,req,t0)
  assert.equal(first.due,true)
  assert.equal(weeklyAction(ctx,req,t0+7*86400000-1).due,false)
  const next=weeklyAction(ctx,req,t0+7*86400000)
  assert(next.due&&next.reviewId!==first.reviewId)
  assert.throws(()=>weeklyAction(ctx,{action:'weekly_report',reviewId:first.reviewId}),/编号/)
  assert.equal((await other.call('gap_open',gap)).weeklyFeedback,undefined)
  assert.equal((await other.call('weekly_history')).total,0)
  assert.equal((await other.call('weekly_check')).ok,false)
})
test('并发调用只发出一个询问，过滤上一周记录，及时限和截断',async t=>{
  let calls=0
  const {config,call,file}=fixture(t,async args=>{calls++;return select(1)(args)})
  run(config,gap)
  const doc=JSON.parse(fs.readFileSync(file,'utf8'))
  doc.history=Array.from({length:53},(_,i)=>({...doc.history[0],seq:i+1}))
  doc.history.at(-1).at=new Date(Date.now()-8*86400000).toISOString()
  fs.writeFileSync(file,JSON.stringify(doc))
  const {reviewId}=await call('weekly_check')
  const results=await Promise.all([call('weekly_decide',{reviewId}),call('weekly_decide',{reviewId})])
  const [{summary}]=results.filter(x=>x.summary)
  assert.equal(calls,1)
  assert.equal(summary.total,52)
  assert.equal(summary.sample.length,50)
  assert.equal(summary.truncated,true)
  assert.equal(summary.sample.at(-1).seq,52)
})

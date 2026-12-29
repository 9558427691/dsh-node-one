// Read the Node One lineage. Nothing here invokes shell commands or writes to it.
import fs from 'node:fs'
import path from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import verification from './core/verification110.cjs'

export const actions = ['open','submit','review','close','reopen']
export const axes = ['spec','engineering','reality','evidence']
const labels = {spec:'需求',engineering:'工程',reality:'实际行为',evidence:'证据'}
const text = description => ({type:'string',description})
export const fields = {
  acceptance:text('冻结的验收条件，含可观察的最终行为'),
  before:text('修复前检查点，例如 cp-0001'),
  coFixers:{type:'array',items:{type:'string'},description:'除本次提交者之外参与修改的人或代理标识'},
  axis:{type:'string',enum:axes},
  complete:{type:'boolean',description:'此轴的承诺范围是否全部覆盖'},
  truncated:{type:'boolean',description:'本次人工或代理评审的材料是否被截断'},
  reran:{type:'boolean',description:'非修复者是否独立复跑了前后两版的同一命令'},
  coverage:text('补验一代评审遗漏或检查点跳过的内容，写范围和证据位置'),
  expectedCheckpoint:text('操作预期的当前检查点编号，若不同则拒绝写入'),
  expectedTreeHash:text('操作预期的当前检查点 treeHash'),
  expectedSubmission:text('评审、关闭时的提交批次标识，防止同一版本重提交后误用旧请求')
}
function need(ok,msg){ if(!ok)throw Error(msg) }
function readText(v,k){
  need(typeof v==='string'&&v.trim()&&v.length<=4000,'需要非空字段 '+k+'（至多 4000 字符）')
  return v.trim()
}
const actorKey = v => readText(v,'actor').normalize('NFKC').trim().toLowerCase()
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const same = (v,p) => v?.checkpoint===p.id && v?.treeHash===p.treeHash

function json(file){
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
}
function lines(dir,filename){
  const file=path.join(dir,filename)
  let raw
  try{raw=fs.readFileSync(file,'utf8')}catch(e){
    if(e.code==='ENOENT')return []
    throw e
  }
  const records=[]
  for(const [i,line] of raw.replace(/^\uFEFF/,'').split(/\r?\n/).entries()){
    if(!line.trim())continue
    try{
      const record=JSON.parse(line)
      if(!record || typeof record!=='object' || Array.isArray(record))throw Error()
      records.push(record)
    }catch{throw Error(filename+' 第 '+(i+1)+' 行不完整，暂停使用该台账，请在写入完成后重试')}
  }
  return records
}

// A new matching row invalidates an older signature even when the command still passes.
function indexRows(rows,key){
  const map=new Map()
  for(const v of rows){
    const id=key(v),occurrence=(map.get(id)?.occurrence??0)+1
    map.set(id,{v,occurrence})
  }
  return map
}
function advice(index,p){
  const found=index.get(p.id)
  if(!found)return null
  const {v,occurrence}=found
  const ref=digest([v,occurrence])
  if(!same(v,p))return {verdict:'needs_info',mismatch:true,ref,
    independence:'unknown',scope:'当前编号的最新评审与清单指纹不同，不继承旧结论'}
  const raw=['approve','request_changes','needs_info'].includes(v.verdict)?v.verdict:'needs_info'
  const incomplete=v.contextTruncated!==false
  return {rawVerdict:raw,verdict:raw==='approve'&&incomplete?'needs_info':raw,
    at:v.at??null,model:v.model??null,truncated:typeof v.contextTruncated==='boolean'?v.contextTruncated:null,
    independence:v.independent===false?'same_model':'unknown',ref,
    scope:'一代原始记录，仅供参考。独立性与实际覆盖范围需另行确认。'}
}
export function snapshot(dir){
  const metaFile=path.join(dir,'meta.json'),m=json(metaFile)
  need(m&&Array.isArray(m.checkpoints)&&m.current,'没有可用检查点')
  const ids=m.checkpoints.map(v=>v.id)
  need(new Set(ids).size===ids.length,'检查点编号重复')
  const byId=new Map(m.checkpoints.map(v=>[v.id,v])),cache=new Map()
  function point(id){
    need(typeof id==='string'&&/^cp-\d+$/.test(id)&&byId.has(id),'找不到检查点 '+id)
    if(cache.has(id))return cache.get(id)
    const p=json(path.join(dir,'manifests',id+'.json'))
    need(p?.id===id&&typeof p.treeHash==='string'&&p.treeHash.trim(),'检查点清单不完整 '+id)
    need(!byId.get(id).treeHash||byId.get(id).treeHash===p.treeHash,'索引与清单指纹不一致 '+id)
    cache.set(id,p)
    return p
  }
  const current=point(m.current)
  const key=(id,cmd)=>JSON.stringify([id,cmd])
  const evidence=indexRows(lines(dir,'evidence.ndjson'),v=>key(v.checkpoint,v.command))
  const reviews=indexRows(lines(dir,'reviews.ndjson'),v=>v.checkpoint)
  function latest(p,cmd){
    const found=evidence.get(key(p.id,cmd))
    if(!found||!same(found.v,p))return null
    const {v,occurrence}=found
    const checked=verification.checked(v,dir,p)
    const summary={}
    for(const field of ['at','checkpoint','treeHash','command','exitCode','passed','timedOut','signal',
      'executed','assertionMode','assertionStatus','reason','coverage','snapshotId','stale','isolation',
      'beforeTreeHash','afterTreeHash','copyTreeHash','oracleFile','oracleSha256','details','detailsVerified',
      'stdoutTruncated','stderrTruncated','stdoutBytes','stderrBytes','stdoutSha256','stderrSha256',
      'durationMs','timeoutMs','streamError','limitation'])if(Object.hasOwn(checked,field))summary[field]=checked[field]
    return {...summary,ref:digest([v,occurrence])}
  }
  need(json(metaFile).current===m.current,'读取时当前检查点已改变，请重新读取')
  return {current,point,latest,advisory:advice(reviews,current),ids}
}

function pair(s,beforeId,cmd){
  need(typeof s.point==='function'&&typeof s.latest==='function'&&Array.isArray(s.ids),'当前环境未提供检查点记录')
  const b=s.point(beforeId),c=s.current
  need(b?.id===beforeId&&c?.id&&s.ids.includes(b.id)&&s.ids.indexOf(b.id)<s.ids.indexOf(c.id)
    &&b.treeHash&&c.treeHash&&b.treeHash!==c.treeHash,'需要有序、内容不同的前后检查点')
  const before=s.latest(b,cmd),after=s.latest(c,cmd)
  const structured=before?.assertionMode&&before.assertionMode!=='process'
  need(same(before,b)&&before.command===cmd&&Number.isInteger(before.exitCode)
    &&(structured?before.exitCode>=0:before.passed===false&&before.exitCode>0)
    &&!before.timedOut&&!before.signal&&verification.acceptable(before,b,'failed'),'缺少匹配的正常失败记录')
  need(same(after,c)&&after.command===cmd&&after.passed===true&&after.exitCode===0
    &&!after.timedOut&&!after.signal&&verification.acceptable(after,c),'缺少当前版本同命令的通过记录')
  need(before.assertionMode===after.assertionMode&&before.oracleSha256===after.oracleSha256,
    '前后验证模式或规范不同，需按同一规范复验')
  need(Date.parse(before.at)<Date.parse(after.at),'证据时序无效')
  const skipped=[b,c].map(p=>Array.isArray(p.skipped)?p.skipped:[])
  return {before,after,skipped:skipped[0].length+skipped[1].length,skippedRef:digest(skipped)}
}
function alignment(x,s){
  if(!x.submission||!x.pair)return '旧版或未完成的提交，请重新 submit'
  try{
    if(digest(pair(s,x.before,x.command))!==digest(x.pair))return '版本、证据或跳过范围已变化，请重新 submit'
  }catch(e){return e.message}
  return null
}
const excluded=(x,who)=>[x.fixer,...(x.fixers??[])].filter(Boolean).some(v=>actorKey(v)===actorKey(who))
function coverageNeeded(x,s){
  const r=s.advisory
  return Boolean(x.pair?.skipped || (r&&r.truncated!==false))
}
function reviewRef(s){return digest(s.advisory??null)}
function blockList(x,s){
  const why=[],changed=alignment(x,s)
  if(changed)why.push(changed)
  const r=s.advisory
  if(r&&(r.mismatch||(r.rawVerdict??r.verdict)!=='approve'))why.push('一代当前评审仍有异议或记录错配，请先更新该版本评审')
  for(const axis of axes){
    const v=x.reviews?.[axis]
    if(!v?.by||excluded(x,v.by)||v.submission!==x.submission||v.verdict!=='approve'||v.complete!==true||v.truncated){
      why.push(labels[axis]+'轴未通过')
      continue
    }
    if(axis==='evidence'){
      if(v.reran!==true)why.push('缺少非修复者复跑声明')
      if(v.reviewRef!==reviewRef(s))why.push('一代评审已变化，请重签证据轴')
      if(coverageNeeded(x,s)&&!v.coverage)why.push('需补验遗漏范围并记录 coverage')
    }
  }
  return why
}
function expected(a,x,s){
  if(a.expectedCheckpoint!==undefined)need(a.expectedCheckpoint===s.current.id,'当前检查点已改变')
  if(a.expectedTreeHash!==undefined)need(a.expectedTreeHash===s.current.treeHash,'代码指纹已改变')
  if(a.expectedSubmission!==undefined)need(x?.submission&&a.expectedSubmission===x.submission,'提交批次已改变')
}

export function apply(state,a,s){
  const get=k=>readText(a[k],k),who=get('actor'),id=get('id'),x=state.get(id)
  const at=new Date().toISOString()
  expected(a,x,s)
  if(a.action==='open'){
    need(!x,'编号已存在')
    state.set(id,{id,kind:'open',owner:who,title:get('title'),acceptance:get('acceptance'),command:get('command'),status:'OPEN'})
    return
  }
  need(x?.kind==='open','需要问题编号')
  if(a.action==='reopen'){
    need(x.status==='CLOSED','只能重开已关闭项')
    const reason=get('note')
    x.lastClosure={by:x.closedBy,at:x.closedAt,checkpoint:x.pair?.after?.checkpoint,submission:x.submission}
    x.fixers=x.fixers??(x.fixer?[x.fixer]:[])
    for(const key of ['pair','submission','reviews','closedBy','closedAt','before','fixer'])delete x[key]
    Object.assign(x,{status:'OPEN',reason,reopenedBy:who})
    return
  }
  need(x.status!=='CLOSED','已关闭的问题需要先重开')
  if(a.action==='submit'){
    const before=get('before'),frozen=pair(s,before,x.command)
    const co=a.coFixers??[]
    need(Array.isArray(co),'coFixers 必须是执行者标识数组')
    const fixers=[...new Set([...(x.fixers??[]),...(x.fixer?[x.fixer]:[]),who,...co.map(v=>readText(v,'coFixers'))])]
    Object.assign(x,{before,pair:frozen,fixer:who,fixers,reviews:{},submission:randomUUID(),submittedAt:at,status:'FIXED_PENDING'})
    return
  }
  need(x.status==='FIXED_PENDING','先 submit')
  need(!excluded(x,who),'本问题的修复者和共同修复者均不能签字或关闭')
  if(a.action==='review'){
    const stale=alignment(x,s)
    need(!stale,stale)
    need(axes.includes(a.axis)&&['approve','needs_info','reject'].includes(a.verdict),'评审维度或结论不合法')
    const entry={by:who,at,submission:x.submission,verdict:a.verdict,note:get('note'),evidence:get('evidence'),
      complete:a.complete===true,truncated:a.truncated===true,reran:a.reran===true}
    if(a.verdict==='approve'){
      need(entry.complete&&!entry.truncated,'覆盖不完整或内容被截断，不能通过')
      if(a.axis==='evidence'){
        need(entry.reran,'需非修复者独立复跑同一命令')
        if(coverageNeeded(x,s)||a.coverage!==undefined)entry.coverage=get('coverage')
        entry.reviewRef=reviewRef(s)
      }
    }
    x.reviews[a.axis]=entry
    return
  }
  need(a.action==='close','不支持的操作')
  const why=blockList(x,s)
  need(why.length===0,why.join('；'))
  Object.assign(x,{status:'CLOSED',closedBy:who,closedAt:at})
}

export function describe(x,s){
  if(x.kind!=='open')return {}
  if(x.status==='FIXED_PENDING')return {blocks:blockList(x,s),coverageNeeded:coverageNeeded(x,s)}
  if(x.status!=='CLOSED')return {}
  const after=x.pair?.after
  const currentVersion=same(after,s.current)
  return {closedAtCheckpoint:after?.checkpoint??null,currentVersion,
    currentBlocks:currentVersion?blockList(x,s):['历史结论不覆盖当前版本']}
}
export function guide(x,state,s){
  if(x.kind!=='open')return ''
  if(x.status==='OPEN')return '冻结同一复现，先记录目标失败，再由修复者提交前后检查点。'
  if(x.status==='CLOSED'){
    const view=describe(x,s)
    if(view.currentBlocks.length)return '历史关闭记录保留。'+view.currentBlocks[0]+'，如需重新判断则 reopen。'
    return '已在 '+view.closedAtCheckpoint+' 关闭，仅覆盖当次范围。'
  }
  const reasons=blockList(x,s)
  return reasons.length?reasons[0]:'四轴已签字，可由非修复者核实剩余事项并 close。'
}

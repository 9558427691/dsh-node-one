import {synthesize} from './transfer.js'
import {need,text,stringFields} from '../common.js'
import {apply as evolve,signals,catalog} from '../evolution.js'
import {discover,digest} from './sources.js'
export const actions=['study','experiment','replay','field_check']
export const fields={...stringFields({research:'研究记录编号',mechanism:'可迁移机制',omit:'不引入的内容与原因',falsifier:'拒绝条件',testSet:'计划测试集标识',reference:'选定包名'}),
 online:{type:'boolean'},baselineChecks:{type:'array',items:{type:'string'}},candidateChecks:{type:'array',items:{type:'string'}},
 observations:{type:'array',items:{type:'object',additionalProperties:true}},caseIds:{type:'array',items:{type:'string'}},
 holdouts:{type:'array',items:{type:'string'}}}
export function radar(state){
 const ideas=signals(state)
 const gaps=[...state.values()].filter(x=>x.kind==='gap'&&x.status==='OPEN')
 const leads=ideas.filter(i=>i.action==='gap_open').map(i=>{
  const report=discover({scope:i.scope,title:state.get(i.linked).title})
  return {linked:i.linked,scope:i.scope,reason:i.reason,...synthesize(report)}
 })
 return {ideas,leads,opportunities:gaps.map(g=>({gap:g.id,title:g.title,leads:discover(g).shortlist.slice(0,3).map(p=>p.name)}))}
}
function checks(xs){
 need(Array.isArray(xs)&&xs.length>=1&&xs.length<=12&&xs.every(x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,59}$/i.test(x))&&new Set(xs).size===xs.length,'检查名称应是 1–12 个不同的英文标识符')
 return xs
}
function judge(rule,row){
 need(typeof row.expected==='boolean'&&row.facts&&typeof row.facts==='object','缺少外部参考结论和事实')
 const all=[...new Set([...rule.before,...rule.after])]
 for(const k of all)need(Object.hasOwn(row.facts,k)&&typeof row.facts[k]==='boolean','缺少布尔观察 '+k)
 const base=rule.before.every(k=>row.facts[k]),candidate=rule.after.every(k=>row.facts[k])
 return {caseId:text(row,'caseId'),reference:text(row,'evidence'),expected:row.expected,
   base,candidate,baseValue:Number(base===row.expected),newValue:Number(candidate===row.expected),
   falsePass:candidate&&!row.expected,signals:Object.fromEntries(all.map(k=>[k,row.facts[k]]))}
}
export function apply(state,a,s,remote){
 const item=state.get(a.id),get=k=>text(a,k)
 if(a.action==='study'){
  const gap=state.get(get('gap'))
  need(!item&&gap?.kind==='gap'&&['OPEN','COVERED'].includes(gap.status),'需要新研究编号和已有缺口')
  const report=discover(gap,remote?.pool)
  const alternatives=catalog(state).filter(c=>c.scope===gap.scope).map(c=>c.id)
  state.set(a.id,{id:a.id,kind:'study',status:'FOUND',owner:a.actor,scope:gap.scope,title:gap.title,linked:gap.id,
    ...report,comparison:synthesize(report),alternatives,warnings:remote?.warnings??[],at:new Date().toISOString()});return
 }
 if(a.action==='experiment'){
  const study=state.get(get('research'))
  need(study?.kind==='study'&&study.status==='FOUND','需要未用过的研究记录')
  const ref=study.shortlist.find(p=>p.name===get('reference'))
  need(ref?.documentHash,'只允许带 README 来源指纹的候选')
  const before=checks(a.baselineChecks),after=checks(a.candidateChecks)
  need(before.some(k=>!after.includes(k))||after.some(k=>!before.includes(k)),'两套规则相同')
  const head=a.caseIds,tail=a.holdouts
  need([head,tail].every(xs=>Array.isArray(xs)&&xs.length>=2),'常规和保留组分别至少两个案例')
  const gap=state.get(study.linked)
  need(!item||item.kind==='skill'&&item.gap===gap.id,'修订须沿用同一缺口')
  const method={reference:ref.name,version:ref.version,documentHash:ref.documentHash,study:study.id,
    mechanism:get('mechanism'),omit:get('omit'),falsifier:get('falsifier'),testSet:get('testSet'),before,after,
    holdouts:tail.map(x=>x.trim()),baselineSize:head.length}
  const card={action:item?'skill_revise':'skill_propose',actor:a.actor,id:a.id,gap:gap.id,title:get('title'),scope:gap.scope,
    origin:ref.name+'@'+ref.version+' / '+study.id,note:method.mechanism,when:gap.title,
    steps:[method.mechanism,'确认以下观察全部成立：'+after.join('、'),'记录实际结果及范围，缺失时不判通过。'],
    output:'验收结论与观察依据',avoid:method.omit,retireWhen:method.falsifier}
  evolve(state,card,s)
  evolve(state,{action:'skill_plan',id:a.id,actor:a.actor,baseline:'每项成立：'+before.join('、'),metric:'与外部预期相符记 1，否则 0；两组均有改善，单例不得退化',direction:'higher',minGain:a.minGain,cases:[...head,...tail]},s)
  const version=state.get(a.id).versions.at(-1)
  version.experiment=method
  study.status='PLANNED';study.skillId=a.id;study.version=version.version;return
 }
 need(item?.kind==='skill','需要技能编号')
 const v=item.versions.find(v=>v.version===(a.action==='replay'?item.pendingVersion:item.activeVersion))
 const rule=v?.experiment
 need(rule&&a.testSet===rule.testSet,'找不到此试验或数据集不匹配')
 const obs=a.observations
 need(Array.isArray(obs)&&obs.length&&obs.length<=16,'需要 1–16 条实测记录')
 const results=obs.map(x=>judge(rule,x))
 if(a.action==='field_check'){
  need(v.status==='ACTIVE','只能监测在用技能')

  const bad=results.some(x=>x.newValue<x.baseValue||x.falsePass)
  ;(v.monitor??=[]).push({actor:a.actor,at:new Date().toISOString(),results,bad})
  if(bad&&item.pendingVersion)evolve(state,{id:a.id,actor:a.actor,action:'skill_discard',note:'在用方法出现现场退化，修订需重新比较'},s)
  if(bad)evolve(state,{id:a.id,actor:a.actor,action:'skill_retire',note:'现场出现退化或错误放行，停止推荐',evidence:results.find(x=>x.falsePass||x.newValue<x.baseValue).reference},s)
  return
 }
 need(v.status==='SAMPLING'&&!v.samples.length,'需未执行的冻结计划')
 need(results.length===v.plan.cases.length&&new Set(results.map(r=>r.reference)).size===results.length,'需要全部不同的案例证据')
 const groups=[results.filter(r=>!rule.holdouts.includes(r.caseId)),results.filter(r=>rule.holdouts.includes(r.caseId))]
 for(const group of groups)need(new Set(group.map(r=>r.expected)).size===2,'两组各自都要有应通过和应失败的对照')
 for(const r of results){
  const ref=digest(r)
  evolve(state,{action:'skill_sample',actor:a.actor,id:a.id,caseId:r.caseId,baseValue:r.baseValue,newValue:r.newValue,
    comparable:true,safeToUse:!r.falsePass,baseEvidence:ref+':before',newEvidence:ref+':after',note:r.reference},s)
 }
 v.replay={results,groups:groups.map(g=>({n:g.length,base:g.reduce((n,r)=>n+r.baseValue,0),candidate:g.reduce((n,r)=>n+r.newValue,0)}))}
 if(v.replay.groups.some(g=>g.candidate<=g.base)){
  v.summary.blockers.push('常规组或保留组未改善');v.summary.eligible=false;v.status='BLOCKED'
  if(!item.activeVersion)item.status='BLOCKED'
 }
}
export function guard(state,a){
 const x=state.get(a.id)
 const v=x?.versions?.find(v=>v.version===x.pendingVersion)
 if(!v?.experiment)return
 need(a.action!=='skill_sample','外部方法只允许冻结后的成组重放')
 const name=x=>String(x).normalize('NFKC').trim().toLowerCase()
 if(a.action==='skill_adopt')need(v.replay&&v.summary?.eligible&&![state.get(v.experiment.study)?.owner,v.proposed.actor,v.plan.actor,...v.samples.map(s=>s.actor)].some(who=>name(who)===name(a.actor)),'需通过对照且由未参与研究者复核')
}
export function guide(x){return x.status==='FOUND'?'先读来源与限制，能简化已有规则就不加技能':'查看 '+x.skillId+' 第 '+x.version+' 代的对照结果'}

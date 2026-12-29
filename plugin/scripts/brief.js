import {identifier,need,text} from './common.js'
import {answer} from './answer.js'

const skillState={
  ACTIVE:'已采纳，限原范围', REVIEW:'对照通过，待独立复核', BLOCKED:'对照未达标',
  RETIRED:'已停用', ROLLED_BACK:'已回退', DISCARDED:'已放弃', SAMPLING:'对照未完成', DRAFT:'尚未验证'
}
const reflectionState={
  CANDIDATE:'方法有帮助，仅列为候选', AVOID_HERE:'当前范围不宜采用',
  REFRAME:'评价标准需重设', DEFERRED:'已暂缓', BUDGET_STOP:'轮次用尽，方法效用未定',
  READY:'等待新预测', WAITING:'等待观察', ASSESS:'已有观察，方法效用待评估'
}
const outcome={supports:'支持预测',contradicts:'与预测相反',unclear:'结果不明确'}

// Only render controlled status labels and counts. Keep free-form evidence out of prose.
function describe(x){
  if(x.kind==='study'&&x.status==='FOUND')
    return [{line:x.id+' 找到 '+x.shortlist.length+' 个候选来源，尚未对照。'}]
  if(x.kind==='study'&&x.status==='PLANNED')
    return [{line:x.id+' 已建立对照计划，结果见 '+x.skillId+' 第 '+x.version+' 版。',study:x.id}]
  if(x.kind==='reflection'){
    const r=x.rounds.at(-1)
    const observed=r?.result
    const label=x.meta?'方法复核':'复盘'
    const prefix=observed?outcome[observed.outcome]+'，':''
    return [{line:label+' '+x.id+' '+prefix+(reflectionState[x.status]??'状态未定')+'。',
      evidence:observed?.evidence,methodEvidence:r?.judgment?.methodEvidence,limit:observed?.limit,
      next:x.handoff?.next,trigger:x.handoff?.trigger}]
  }
  if(x.kind!=='skill')return []
  return x.versions.filter(v=>v.status==='ACTIVE'||v.version===x.pendingVersion||v===x.versions.at(-1)).map(v=>{
    const groups=v.replay?.groups
    const score=groups?groups.map((g,i)=>(i?'保留组':'常规组')+'正确数 '+g.base+'→'+g.candidate+'/'+g.n).join('，')+'，':''
    return {line:x.id+' 第 '+v.version+' 版，'+score+(skillState[v.status]??'历史版本')+'。',
      version:v.version,study:v.experiment?.study,blockers:v.summary?.blockers,
      fieldFailure:v.monitor?.find(m=>m.bad)?.results.find(r=>r.falsePass||r.newValue<r.baseValue)?.reference}
  })
}

export function brief(state,a){
  const scope=text(a,'scope')
  const id=a.id===undefined?undefined:identifier(a)
  const rows=[]
  for(const x of state.values()){
    if(x.scope!==scope||id&&id!==x.id)continue
    if(!id&&x.kind==='study'&&x.status==='PLANNED')continue
    for(const row of describe(x))rows.push({id:x.id,...row})
  }
  need(!id||rows.length,'指定范围内没有可汇总的研究或复盘记录')
  const selected=rows.slice(-12)
  const body=a.body??selected[0]?.line??'当前范围暂无可汇总的研究或复盘记录。'
  const additions=selected.slice(a.body==null?1:0).map(r=>({kind:'fact',conclusion:r.line,basis:'台账 '+r.id,
    impact:r.version?'判断该版本能否采用':r.study?'定位对照计划':'判断该记录的验证进度'}))
  const result=answer({body,additions})
  const omitted=rows.length-selected.length
  if(omitted)result.warnings.push('有 '+omitted+' 条记录未展示，可按编号查看。')
  return {...result,scope,records:selected,omitted}
}

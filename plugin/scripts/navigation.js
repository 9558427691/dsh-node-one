import {historySummary,advice} from './guidance110.js'
import * as learning from './learning/lab.js'
import {need,text,oneOf} from './common.js'
import * as evidence from './evidence.js'
import * as roles from './roles.js'
import * as methods from './reflection.js'
import * as evolution from './evolution.js'
import * as workflow from './workflow.js'
import {modeFields} from './modes111.js'
import {searchFields} from './strategy112.js'
import {routeDecision,guidance} from './route112.js'
export const fields={
  ...modeFields,...searchFields,
  clientModel:{type:'string',description:'当前模型的真实名称。未知时留空'},
  forceLab:{type:'boolean',description:'用户明确要求节点一代时才设为 true'},
  batch:{type:'boolean',description:'批量比较场景。由模型选择或自创算法，不预选生成器'},
  situation:oneOf('routine','uncertain','defect','mismatch','repeat','integration','new_method'),
  offset:{type:'integer',minimum:0},count:{type:'integer',minimum:1,maximum:100},
  topic:{type:'string',description:'help 指定操作名称'},
  expectedSeq:{type:'integer',minimum:0,description:'指定读到的台账序号，拒绝基于旧序号的更新'}
}
export function describe(x,state,s){
  const api=({study:learning,open:evidence,role:roles,debt:roles,decision:roles,skill:evolution,gap:evolution,
    reflection:methods,term:workflow,trial:workflow,slice:workflow})[x.kind]
  const extra=x.kind==='open'?evidence.describe(x,s):{}
  if(x.kind==='reflection')extra.remaining=x.budget-x.rounds.length
  if(x.kind==='slice'){
    extra.blockers=workflow.blockers(x,state)
    const last=x.cycles.at(-1)?.accept
    if(last)extra.acceptedAt=last.checkpoint
  }
  return {...x,...extra,instruction:api?.guide(x,state,s)??''}
}
function brief(x,state,s){
  const v=describe(x,state,s)
  return {id:v.id,kind:v.kind,title:v.title||v.question||v.hat,owner:v.owner,status:v.status,
    next:v.instruction,trigger:v.trigger||v.handoff?.trigger,scope:v.scope,blocks:v.blocks??v.currentBlocks,
    remaining:v.remaining,linked:v.linked}
}
function pending(x){
  switch(x.kind){
    case 'reflection':return ['READY','WAITING','ASSESS','BUDGET_STOP','REFRAME','DEFERRED'].includes(x.status)
    case 'skill':return x.pendingVersion!=null
    case 'gap':return x.status==='OPEN'
    case 'role':return ['ACTIVE','HANDING_OFF'].includes(x.status)
    case 'study':return x.status==='FOUND'
    case 'term':return false
    default:return !workflow.done(x)
  }
}
function scoped(state,scope){
  const list=[...state.values()]
  if(!scope)return list
  const targets=new Set(list.filter(x=>x.scope===scope).map(x=>x.id))
  for(const x of list)if(targets.has(x.linked)||targets.has(x.roleId))targets.add(x.id)
  return list.filter(x=>targets.has(x.id))
}
export function handoff(state,s,a){
  const list=scoped(state,a.scope)
  const backlog=list.filter(pending).map(x=>brief(x,state,s))
  const outstanding=backlog.filter(x=>x.kind==='debt'||x.status==='HANDING_OFF'||x.blocks?.length)
  const closed=list.filter(workflow.done)
  const deliveries=closed.filter(x=>x.kind==='open'||x.kind==='slice').map(x=>({
    ...brief(x,state,s),at:x.pair?.after?.checkpoint||x.cycles?.at(-1)?.accept?.checkpoint
  }))
  const takeaways=list.filter(x=>x.kind==='reflection'&&x.rounds.some(r=>r.result)).map(x=>{
    const r=x.rounds.filter(r=>r.result).at(-1)
    return {id:x.id,method:r.plan.method,observation:r.result.observation,limit:r.result.limit,
      evidence:r.result.evidence,methodEffect:r.judgment?.usefulness??'unclear'}
  })
  return {scope:a.scope||null,first:outstanding[0]??backlog[0]??null,
    backlog,deliveries,takeaways,
    decisions:closed.filter(x=>x.kind==='decision').map(x=>({id:x.id,title:x.title,outcome:x.outcome})),
    note:'本页汇总已登记事项。按编号查看具体范围、反例和签字，历史交付不代表当前版本通过。'}
}
export function route(state,s,a,settings){
  const scope=text(a,'scope'),situation=a.situation??'routine'
  need(fields.situation.enum.includes(situation),'未知情形')
  const list=scoped(state,scope),cases=list.filter(x=>x.kind==='reflection')
  const d=routeDecision({...a,situation},list,s.current.id,settings)
  const base={scope,situation,...d,labMode:s.offline?'planning':'lineage'}
  // Keep old repeat-only summaries. Skip optional history expansion on other fast paths.
  const legacySummary=situation==='repeat'&&a.historyRequested===undefined&&!a.search&&
    !a.batch&&a.nativeSufficient===undefined&&cases.length>0
  const legacy=!d.policyVersion||d.nextCheck==='legacy_route'
  if(!legacy?a.historyRequested!==true:(d.yielded&&a.nativeSufficient===true)){
    const summary=legacySummary?historySummary(cases,s):{}
    return {...base,recommendation:guidance(d,a),
      historyInfo:{...summary,skipped:true,priority:'current_spec'},signals:[],warnings:[],active:[],cards:[],terms:[]}
  }
  const active=cases.filter(x=>['READY','WAITING','ASSESS'].includes(x.status))
  const history=cases.flatMap(x=>x.rounds.map(r=>({id:x.id,meta:x.meta,...r})))
  const warnings=[]
  const byMethod=new Map()
  for(const {id,plan,result,judgment:j} of history){
    if(!result)continue
    const set=byMethod.get(plan.method)||{helped:[],hurt:[],unchanged:[]}
    if(j?.effect==='unchanged')set.unchanged.push(id)
    if(j?.usefulness==='helped'||j?.usefulness==='hurt')set[j.usefulness].push(id)
    byMethod.set(plan.method,set)
  }
  for(const [method,stats] of byMethod){
    if(stats.helped.length&&stats.hurt.length)warnings.push({method,stats,note:'同类任务中既有收益又有损失。先找情境差异。'})
    if(stats.unchanged.length>=2)warnings.push({method,stats,note:'至少两轮没有改变决定，值得与更短流程比较。'})
  }
  const candidate=cases.find(x=>!x.meta&&x.rounds.some(r=>r.result)&&!active.includes(x)&&
    !cases.some(y=>y.meta&&y.linked===x.id)&&warnings.some(w=>x.rounds.some(r=>r.plan.method===w.method)))
  const signals=evolution.signals(state).filter(p=>p.scope===scope)
  let plan={
    routine:['direct','直接做一个可逆动作，保留可观察结果。不额外建角色。'],
    uncertain:['decision','先解决一个会改变方案的决定。能从现有资料回答就不打断用户。'],
    defect:['open','把用户能看到的失败冻结成同一复现。'],
    integration:['slice','先明确共享文件归属和跨模块结果。'],
    repeat:['frame','区分问题定义、方法失效和环境干扰。'],
    mismatch:['frame','找出指标为真、用户仍然失败的一例。'],
    new_method:['gap_open','记录具体能力缺口和原先做法的局限。']
  }[situation]
  if(active.length)plan=[({READY:'forecast',WAITING:'observe',ASSESS:'rethink'})[active[0].status],methods.guide(active[0]),active[0].id]
  else if(candidate&&['routine','repeat','new_method'].includes(situation))plan=['challenge','把现行方法与更简单的基线比较一次，保留不用它的选项。',candidate.id]
  else if(situation==='new_method'&&signals.length)plan=[signals[0].action,signals[0].reason,signals[0].linked]
  const historyInfo=historySummary(cases,s)
  const optional=legacy&&d.mode==='explore'&&!d.yielded?advice({...a,forceLab:true},plan,historyInfo):null
  return {...base,historyInfo,recommendation:guidance(d,a,optional),
    warnings,signals,active:active.map(x=>x.id),
    terms:list.filter(x=>x.kind==='term').map(x=>({term:x.title,...x.versions.at(-1)})),
    cards:evolution.catalog(state).filter(c=>c.scope===scope),
    reminder:'建议不自动执行。检查反例、用户授权和当前任务是否相同。'}
}

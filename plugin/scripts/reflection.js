import {classify} from './guidance110.js'
import {need,text,stamp,stringFields,oneOf,pick} from './common.js'

export const actions=['frame','forecast','observe','rethink','pause','challenge']
export const fields={
  ...stringFields({
    question:'能改变行动的问题',assumption:'最可能错误的前提',criterionRisk:'指标怎样会误导判断',
    method:'本轮方法名称',alternative:'另一条能执行的路径',reason:'公开的选择理由摘要',
    prediction:'实际观察前的预期',counterexample:'什么结果足以推翻这个预期',probe:'最小区分动作',
    observation:'观察事实摘要',limit:'未覆盖范围',rival:'竞争解释',next:'下一步动作',revision:'替代标准和变更原因',
    methodMetric:'如何独立衡量方法是否值得用',methodEvidence:'判断方法价值的对照证据位置及适用范围',
    baseline:'不用当前方法时的最简替代方案',costLimit:'愿意为该方法额外付出的成本上限',
    environment:'证据来自何种环境',debtId:'关联现实债编号，选填'
  }),
  budget:{type:'integer',minimum:1,maximum:5},outcome:oneOf('supports','contradicts','unclear'),
  source:oneOf('checkpoint','external'),criterion:oneOf('adequate','flawed','unknown'),
  choice:oneOf('keep','switch','reframe','drop','defer'),
  usefulness:oneOf('helped','hurt','unclear'),effect:oneOf('changed','unchanged','unknown')
}
const active=x=>['READY','WAITING','ASSESS'].includes(x.status)
const finish=(x,status,a,s)=>{
  x.status=status
  x.handoff={...stamp(s,a),next:text(a,'next'),trigger:text(a,'trigger'),note:text(a,'note')}
}
export function apply(state,a,s){
  const id=a.id,x=state.get(id),get=k=>text(a,k),opt=k=>pick(a,k,fields)
  const at=stamp(s,a)
  if(a.action==='frame'||a.action==='challenge'){
    need(!x,'编号已使用')
    const linked=a.linked===undefined?null:get('linked')
    const parent=state.get(linked)
    if(linked)need(parent,'关联项不存在')
    const meta=a.action==='challenge'
    if(meta){
      need(parent?.kind==='reflection'&&!active(parent),'挑战对象应为已结束的反思记录')
      need(!parent.meta,'不递归挑战挑战本身。回到一次实际任务，收集外部结果')
      need(parent.rounds.some(r=>r.result),'没有观察时，先补现实反馈')
      need(![...state.values()].some(p=>p.meta&&p.linked===linked&&active(p)),'该方法已有进行中的对照')
    }
    const budget=a.budget??(meta?1:2)
    need(Number.isInteger(budget)&&budget>=1&&budget<=(meta?1:5),'普通问题允许 1–5 轮，方法挑战只有 1 轮')
    const entry={id,owner:at.actor,kind:'reflection',scope:get('scope'),linked,
      title:get('title'),question:get('question'),assumption:get('assumption'),
      metric:get('metric'),criterionRisk:get('criterionRisk'),budget,rounds:[],status:'READY',created:at,meta}
    if(meta)Object.assign(entry,{baseline:get('baseline'),costLimit:get('costLimit'),targetMetric:parent.metric})
    if(parent?.status==='REFRAME'&&parent.metric===entry.metric)
      need(false,'指标被质疑后应另定标准。旧记录仍保留')
    state.set(id,entry);return
  }
  need(x?.kind==='reflection'&&active(x),'需要进行中的反思记录')
  const r=x.rounds.at(-1)
  if(a.action==='pause'){finish(x,'DEFERRED',a,s);return}
  if(a.action==='forecast'){
    need(x.status==='READY'&&x.rounds.length<x.budget,'不能覆盖预期或超出预算')
    const method=get('method'),alternative=get('alternative')
    need(method!==alternative,'至少给出一条不同的路径')
    if(r)need(method===r.plan.alternative,'换法时采用上一轮已声明的备选路径')
    if(x.meta)need(alternative===x.baseline,'挑战的备选方法需与冻结的基线一致')
    const command=a.command===undefined?null:get('command')
    need(!command||!s.offline,'独立模式没有检查点验证记录，请用外部观察并省略 command')
    x.rounds.push({plan:{...at,method,alternative,reason:get('reason'),prediction:get('prediction'),
      counterexample:get('counterexample'),probe:get('probe'),command,metric:x.metric,
      methodMetric:a.methodMetric===undefined?null:get('methodMetric')}})
    x.status='WAITING';return
  }
  if(a.action==='observe'){
    need(x.status==='WAITING','先冻结预期，已登记的观察不可覆盖')
    const source=opt('source')
    need((source==='checkpoint')===Boolean(r.plan.command),'与承诺时的证据来源不一致')
    const result={...at,source,observation:get('observation'),outcome:opt('outcome'),
      evidence:get('evidence'),limit:get('limit'),environment:get('environment')}
    if(a.debtId!==undefined){
      const d=state.get(get('debtId'))
      need(d?.kind==='debt','现实债编号不存在');result.debtId=d.id
    }
    if(source==='checkpoint'){
      const v=s.latest(s.current,r.plan.command)
      need(v&&Date.parse(v.at)>Date.parse(r.plan.at)&&Date.parse(v.at)<=Date.now(),'当前版本缺少预测后记录的同命令证据，或时间异常')
      result.record=v
      if(v.executed===false||v.stale||v.coverage?.complete===false||v.timedOut||v.signal||!Number.isInteger(v.exitCode))need(result.outcome==='unclear','异常中断只能记为不确定')
    }
    result.versionChanged=r.plan.treeHash!==at.treeHash||r.plan.checkpoint!==at.checkpoint
    r.result=result;x.status='ASSESS';return
  }
  need(a.action==='rethink'&&x.status==='ASSESS','先登记观察，再复盘')
  const choice=opt('choice'),criterion=opt('criterion')
  const judgment={...at,choice,criterion,rival:get('rival'),note:get('note'),next:get('next'),trigger:get('trigger'),
    effect:a.effect===undefined?'unknown':opt('effect'),usefulness:a.usefulness===undefined?'unclear':opt('usefulness')}
  if(criterion==='flawed')need(choice==='reframe','指标失真时另立问题，保留旧证据')
  if(choice==='reframe')judgment.revision=get('revision')
  if(criterion==='unknown')need(['defer','reframe'].includes(choice),'评价标准未定')
  // Prediction outcome is deliberately not used to rate the method.
  if(choice==='keep'||choice==='drop'){
    need(r.plan.methodMetric,'未事先约定方法评价标准，只能换法、重设或暂缓')
    need(judgment.usefulness===(choice==='keep'?'helped':'hurt'),'对方法的取舍须有独立的效用依据')
    need(!r.result.versionChanged&&at.treeHash===r.result.treeHash&&at.checkpoint===r.result.checkpoint,'跨版本观察不能直接决定方法去留')
    if(r.result.record)need(JSON.stringify(r.result.record)===JSON.stringify(s.latest(s.current,r.plan.command)),'观察后同命令记录已变化，请另立比较')
    judgment.methodEvidence=get('methodEvidence')
    need(judgment.methodEvidence!==r.result.evidence,'需要单独说明方法比较结果，不能照抄原预测证据')
  }else{
    need(judgment.usefulness==='unclear','未作取舍时保留为未定')
  }
  r.judgment=judgment
  if(choice==='switch'&&x.rounds.length<x.budget){x.status='READY';return}
  finish(x,({switch:'BUDGET_STOP',keep:'CANDIDATE',drop:'AVOID_HERE',reframe:'REFRAME',defer:'DEFERRED'})[choice],a,s)
}
export function guide(x){
  const r=x.rounds.at(-1)
  if(x.status==='READY')return r?'冻结备选方法的新预测：'+r.plan.alternative:'先定反例和最小区分动作，再写预测'
  if(x.status==='WAITING')return '等待现实观察；未获准检验则停在这里'
  if(x.status==='ASSESS')return '检查指标和竞争解释，分开判断假设与方法的得失'
  return x.handoff?.next||'查阅历史'
}
export function recall(state,a,s){
  const scope=text(a,'scope')
  return {scope,notice:'同类经验只作线索，保留反例、缺测与旧标准。',
    cases:[...state.values()].filter(x=>x.kind==='reflection'&&x.scope===scope).map(x=>({
      id:x.id,assessment:classify(x,s),linked:x.linked,question:x.question,metric:x.metric,status:x.status,meta:Boolean(x.meta),
      handoff:x.handoff,rounds:x.rounds.map(({plan,result,judgment:j})=>({
        method:plan.method,prediction:plan.prediction,alternative:plan.alternative,
        observedAt:result?.at,environment:result?.environment,observation:result?.observation,outcome:result?.outcome,limit:result?.limit,source:result?.source,evidence:result?.evidence,
        rival:j?.rival,choice:j?.choice,criterion:j?.criterion,next:j?.next,revision:j?.revision,
        methodMetric:plan.methodMetric,methodEvidence:j?.methodEvidence,usefulness:j?.usefulness??'unclear',effect:j?.effect
      }))}))}
}

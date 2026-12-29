// Per-request policy. No persisted mode, automatic commands, approvals or acceptance.
import {need,oneOf} from './common.js'
const modes=['explore','engineer','deliver']
export const modeFields={
  stage:{...oneOf(...modes),description:'模型根据本轮实际目标选择，未知可省略'},
  previousMode:{...oneOf(...modes),description:'前一次建议，仅用于解释切换'},
  nativeSufficient:{type:'boolean',description:'模型判断原生能力足够完成当前步骤'},
  changesPending:{type:'boolean',description:'有未验证的修改或准备实际改动'},
  verificationFailed:{type:'boolean',description:'当前业务验证失败，须修复后重新验证'},
  failedAttempts:{type:'integer',minimum:0,description:'当前目标连续无进展次数，恢复进展后清零'},
  deliveryRequested:{type:'boolean',description:'正在发布、上线、最终验收或进行不可逆操作'},
  requiresIndependentReview:{type:'boolean',description:'本次要求独立评审'}
}
function check(a){
  for(const [key,f] of Object.entries(modeFields)){
    const v=a[key]
    if(v===undefined)continue
    need(f.enum?f.enum.includes(v):f.type==='integer'?Number.isSafeInteger(v)&&v>=0:
      typeof v==='boolean','无效路由信号 '+key)
  }
  for(const key of ['batch','forceLab'])need(a[key]===undefined||typeof a[key]==='boolean','无效路由信号 '+key)
}
const gates={
  explore:[],
  engineer:['checkpoint_or_rollback_plan','targeted_verification'],
  deliver:['checkpoint_or_rollback_plan','targeted_verification','current_revision_assertions','independent_review','evidence_closure']
}
export function decide(a,items=[]){
  check(a)
  const blockers=items.filter(x=>
    (x.kind==='open'&&x.status!=='CLOSED')||
    (x.kind==='slice'&&x.status!=='DONE')||
    (x.kind==='debt'&&x.status!=='DONE'))
  const awaiting=blockers.some(x=>x.kind==='open'&&x.status==='FIXED_PENDING')
  const delivery=a.deliveryRequested||a.requiresIndependentReview||a.stage==='deliver'||awaiting
  const stalled=a.failedAttempts>=2
  const engineering=a.changesPending||a.verificationFailed||stalled||blockers.length||
    a.stage==='engineer'||(!a.stage&&['integration','defect'].includes(a.situation))
  const mode=delivery?'deliver':engineering?'engineer':'explore'
  const pro=/^(?:openai[/:])?gpt[- ]?6[.]3[- ]?pro(?:[- ].*)?$/i.test(String(a.clientModel??'').trim())
  const routine=(a.situation??'routine')==='routine'&&!a.batch&&!a.stage
  const yielded=mode==='explore'&&(a.nativeSufficient===true||
    (a.nativeSufficient===undefined&&((pro&&!a.forceLab)||routine)))
  const reason=delivery?'delivery_gate':a.verificationFailed?'failed_verification':
    a.changesPending?'pending_changes':blockers.length?'open_work':stalled?'stalled':
    mode==='engineer'?'engineering':yielded?'native_sufficient':'exploration'
  const requirements=[...gates[mode]]
  if(a.verificationFailed)requirements.push('repair_and_retest')
  if(blockers.length)requirements.push('resolve_open_work')
  const from=a.previousMode??null
  return {mode,owner:yielded?'native':'node_one',yielded,reason,
    transition:{from,to:mode,changed:from!==null&&from!==mode},requirements,
    blockers:blockers.map(x=>x.id),reenterOn:['stalled','pending_changes','failed_verification','open_work','delivery_gate']}
}
export function recommend(d,optional){
  if(d.yielded)return {action:'direct',why:'原生能力够用，停止额外流程。遇到阻塞、修改、验证失败或交付时重新判断。'}
  if(d.mode==='deliver')return {action:'review_plan',why:'核实授权与回退、当前版本业务断言、独立评审和未决事项。失败先修复，缺证据不得宣称通过。'}
  if(d.mode==='engineer')return {action:d.blockers.length?'handoff':'checkpoint',tool:d.blockers.length?'node_one_lab':'node_one_checkpoint',
    why:'先核对当前未决项与可回退点，针对变更和跨文件边界验证。卡住时用最小反例改变排查方向。'}
  return !optional?.action||optional.action==='direct'?{action:'explore',why:'先找候选和反例，保留未证实标记，按需复核。'}:optional
}

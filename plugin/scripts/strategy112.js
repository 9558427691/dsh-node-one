// Optional search advice. No tool calls, history writes, review or verification authority.
import {readFileSync} from 'node:fs'
import {need,oneOf} from './common.js'
// Load only when routing. Engineering tools, review and restore do not need search configuration.
let packaged
const flag={type:'boolean'},label={type:'string',minLength:1,maxLength:120}
const fields=properties=>({type:'object',properties,additionalProperties:false})
const arm={...fields({verifiedUnique:{type:'integer',minimum:0},wallMs:{type:'integer',minimum:1}}),required:['verifiedUnique','wallMs']}
const context=fields({scope:label,revision:label,goal:label,spec:label,initial:label,method:label,alternative:label})
context.required=Object.keys(context.properties)
const windowRow=fields({context,id:label,native:arm,assisted:arm,verified:flag,quality:oneOf('equal','native','assisted','unknown')})
windowRow.required=Object.keys(windowRow.properties)
export const searchFields={
  historyRequested:{...flag,description:'明确要求查询当前范围的经验时传 true'},
  search:{...fields({
    goal:label,method:label,structure:oneOf('additive','toggles','stateful','unknown'),
    event:oneOf('start','progress','sufficient','duplicate','stalled','counterexample','goal_changed','assisted','waiting','result'),
    continuous:{...flag,description:'仅用于用户明确要求持续辅助。每次按实际授权传入'},
    context,windows:{type:'array',maxItems:2,items:windowRow}
  }),description:'可省略。仅按需提供当前搜索方法、事件或已有的同条件验证回执。'}
}
function check(v,s){
  if(s.enum)return s.enum.includes(v)
  if(s.type==='integer')return Number.isSafeInteger(v)&&v>=s.minimum
  if(s.type==='string')return typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=s.maxLength
  if(s.type==='boolean')return typeof v==='boolean'
  if(s.type==='array')return Array.isArray(v)&&v.length<=s.maxItems&&v.every(x=>check(x,s.items))
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&(s.required||[]).every(k=>Object.hasOwn(v,k))&&
    Object.keys(v).every(k=>Object.hasOwn(s.properties,k)&&check(v[k],s.properties[k]))
}
export function policy(overrides={}){
  const defaults=packaged??=Object.freeze(JSON.parse(readFileSync(new URL('./policy112.json',import.meta.url),'utf8')))
  need(overrides&&typeof overrides==='object'&&!Array.isArray(overrides)&&
    Object.keys(overrides).every(k=>Object.hasOwn(defaults,k)&&typeof overrides[k]===typeof defaults[k]),'无效的搜索策略配置')
  const p={...defaults,...overrides}
  const within=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max
  need(p.version===1&&within(p.minimumVerified,5,1000000)&&within(p.parityPercent,90,100)&&
       within(p.advantagePercent,110,300),'不支持的搜索策略版本或比较阈值')
  return Object.freeze(p)
}
const suggestions={
  additive:['compose','先验 A、B、AB、BA 和重复 A。若日结、券、快照或重投跨段串值，放弃可加性并追踪状态。'],
  toggles:['minimize','分块删减后核对原值、合修与全部真子集。单删成功不足以证明全局最小。'],
  stateful:['event_replay','交换相邻事件并回放撤销与重投。若前缀相同而结果不同，先排查未纳入状态的依赖。'],
  unknown:['boundary','从可复现的失败样本改变一个边界。若无区分度，换假设，不扩大同类枚举。']
}
// Receipts are supplied by the caller. Never use them to certify a delivery.
function compare(x,p,scope,revision){
  const w=x.windows,c=x.context
  if(!p.compareWindows||!w?.length||!c||c.scope!==scope||c.revision!==revision||
    c.goal!==x.goal||c.method!==x.method||c.method===c.alternative||x.event!=='result')return 'insufficient'
  if(new Set(w.map(v=>v.id)).size!==w.length||w.some(r=>!r.verified||r.quality==='unknown'||
    !context.required.every(k=>r.context[k]===c[k])||
    Math.min(r.native.verifiedUnique,r.assisted.verifiedUnique)<p.minimumVerified))return 'insufficient'
  const ratio=r=>r.native.verifiedUnique*r.assisted.wallMs/(r.assisted.verifiedUnique*r.native.wallMs)
  const last=w.at(-1)
  if(last.quality!=='assisted'&&ratio(last)>=p.advantagePercent/100)return 'native_advantage'
  if(w.length===2&&w.every(r=>r.quality!=='assisted'&&ratio(r)>=p.parityPercent/100))return 'native_parity'
  if(last.quality!=='native'&&ratio(last)<=100/p.advantagePercent)return 'assist_advantage'
  return 'inconclusive'
}
export function chooseSearch(a,p,scope,revision){
  const x=a.search===undefined?{}:a.search
  need(check(x,searchFields.search)&&(a.historyRequested===undefined||typeof a.historyRequested==='boolean'),'无效的搜索事件或回执')
  const comparison=compare(x,p,scope,revision)
  const fresh=['goal_changed','counterexample'].includes(x.event)
  const stalled=x.event==='stalled'||(a.failedAttempts>=2&&(!x.event||x.event==='result'))
  const done=a.nativeSufficient===true||['progress','sufficient','duplicate','assisted','waiting'].includes(x.event)
  const preferNative=done||comparison.startsWith('native_')
  const benefit=comparison==='assist_advantage'&&!done
  const requested=x.continuous||fresh||stalled||benefit||a.forceLab||a.nativeSufficient===false
  const offer=p.algorithmHints&&requested&&!preferNative
  const [method,probe]=suggestions[x.structure??'unknown']
  const alternative=offer&&benefit?{method:x.context.alternative,probe:'复核同范围新增有效结果与完整耗时。质量或目标变化时停止沿用。'}:
    offer&&x.method!==method?{method,probe}:null
  // Only an explicit ongoing request or a measured new benefit can extend assistance.
  const extend=!!(x.continuous||(benefit&&alternative))
  const reason=x.continuous?'requested_continuation':done?'native_ready':
    comparison.startsWith('native_')?comparison:extend?'assist_advantage':
    fresh?'reconsider_once':stalled?'change_hypothesis':requested?'one_shot_complete':'native_default'
  return {searchOwner:extend?'node_one':'native',searchReason:reason,comparison,
    evidenceLevel:['insufficient','inconclusive'].includes(comparison)?comparison:'reported_comparable',
    nextCheck:extend?'next_result_or_risk':'change_or_risk_only',
    strategy:{method:x.method??'model_choice',goal:x.goal??null,alternative,automatic:false},
    searchReenterOn:['goal_changed','counterexample','stalled','pending_changes','failed_verification','open_work','delivery_gate']}
}

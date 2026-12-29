// Coordination metadata only. File scope declarations are not filesystem locks.
import {need,text,stamp,oneOf,stringFields} from './common.js'
import verification from './core/verification110.cjs'
export const actions=['slice','begin','release','accept','amend','term','redefine','trial','evaluate']
export const fields={
  ...stringFields({behavior:'用户操作及可观察结果',boundaryTest:'跨模块交界处的观察或集成检查',definition:'术语的当前定义',contrast:'与易混概念的边界及反例',rollback:'回退路径',expect:'本切片交付判据'}),
  writes:{type:'array',items:{type:'string'},description:'独占的项目相对文件或目录，不用通配符'},
  depends:{type:'array',items:{type:'string'},description:'已存在的依赖编号，按依赖顺序建立'},
  risk:oneOf('routine','high')
}
function paths(list){
  need(Array.isArray(list)&&list.length<=64,'writes 必须是数组，最多 64 项，只读填 []')
  return [...new Set(list.map(p=>{
    need(typeof p==='string'&&p.length<=500,'需要项目相对路径')
    const n=p.trim().normalize('NFC').replaceAll('\\','/').replace(/\/+$/,'').toLowerCase()
    need(!/[:*?\[\]]/.test(n)&&n.split('/').every(c=>c&&c!=='.'&&c!=='..'),'仅接受明确的项目相对路径')
    return n
  }))]
}
export function done(x){
  return !!x&&(
    (x.kind==='open'&&x.status==='CLOSED')||
    (['decision','debt','trial','slice'].includes(x.kind)&&x.status==='DONE')
  )
}
export function blockers(x,state){
  const reasons=[]
  for(const id of x.depends)if(!done(state.get(id)))reasons.push('先处理 '+id)
  for(const w of state.values()){
    if(w.id===x.id||w.kind!=='slice'||w.status!=='WORKING')continue
    for(const p of w.writes)if(x.writes.some(q=>p===q||p.startsWith(q+'/')||q.startsWith(p+'/')))
      reasons.push('与 '+w.id+' 的 '+p+' 冲突')
  }
  return reasons
}
export function apply(state,a,s){
  const {id,actor,action:k}=a,x=state.get(id),get=f=>text(a,f),by=stamp(s,a)
  if(['trial','term','slice'].includes(k)){
    need(!x,'编号已使用')
    const item={id,kind:k,title:get('title'),owner:actor,created:by}
    if(k==='trial')Object.assign(item,{status:'OPEN',metric:get('metric')})
    if(k==='term'){
      const scope=get('scope')
      need(![...state.values()].some(t=>t.kind==='term'&&t.scope===scope&&t.title===item.title),'使用 redefine 留下旧定义')
      Object.assign(item,{scope,status:'CURRENT',versions:[{...by,definition:get('definition'),contrast:get('contrast')}]})
    }
    if(k==='slice'){
      const deps=a.depends??[]
      need(Array.isArray(deps)&&deps.every(i=>['slice','decision','debt','open'].includes(state.get(i)?.kind)),'先建立依赖的任务、决策、现实债或问题')
      const risk=a.risk??'routine'
      need(['routine','high'].includes(risk),'无效风险类型')
      Object.assign(item,{status:'PLANNED',depends:[...new Set(deps)],writes:paths(a.writes),risk,
        scope:get('scope'),behavior:get('behavior'),boundaryTest:get('boundaryTest'),rollback:get('rollback'),cycles:[]})
    }
    state.set(id,item);return
  }
  if(k==='evaluate'){
    need(x?.kind==='trial'&&x.status==='OPEN'&&['keep','drop','retry'].includes(a.verdict),'需要未结束的 trial 和 keep/drop/retry')
    x.outcome={...by,note:get('note'),evidence:get('evidence'),verdict:a.verdict}
    if(a.verdict!=='retry')x.status='DONE'
    return
  }
  if(k==='redefine'){
    need(x?.kind==='term','需要词条编号')
    x.versions.push({...by,definition:get('definition'),contrast:get('contrast'),note:get('note'),evidence:get('evidence')})
    return
  }
  need(x?.kind==='slice','需要切片编号')
  if(k==='begin'){
    need(x.status==='PLANNED'&&actor===x.owner,'请由负责人领取未启动任务')
    const why=blockers(x,state)
    need(!why.length,why.join('；'))
    x.status='WORKING';x.cycles.push({start:by});return
  }
  const cycle=x.cycles.at(-1)
  if(k==='release'){
    need(x.status==='WORKING'&&actor===x.owner,'需由当前建造者交出写入范围')
    cycle.release={...by,note:get('note')}
    x.status='INTEGRATE';return
  }
  need(x.status==='INTEGRATE','先交出写入范围')
  if(k==='amend'){
    cycle.amend={...by,note:get('note')};x.status='PLANNED';return
  }
  need(k==='accept','无法处理该操作')
  need(x.depends.every(i=>done(state.get(i))),'有依赖重新打开')
  need(actor!==x.owner,'由另一位执行者记录跨模块验收')
  need(!s.offline,'独立规划模式不能验收集成结果')
  const v=s.latest(s.current,get('command'))
  need(v?.passed===true&&v.exitCode===0&&!v.signal&&!v.timedOut&&Date.parse(v.at)>Date.parse(cycle.release.at)&&Date.parse(v.at)<=Date.now(),'需交出写入范围之后、当前版本通过的集成验证')
  need(verification.acceptable(v,s.current),'需当前快照完整、可复核且通过的断言，过期证据不能验收')
  const acceptanceMode=v.assertionMode&&v.assertionMode!=='process'?'structured':'manual'
  cycle.accept={...by,acceptanceMode,verification:v,evidence:get('evidence'),observation:get('observation'),environment:get('environment'),limit:get('limit')}
  x.status='DONE'
}
export function guide(x,state){
  if(x.kind==='trial')return x.status==='DONE'?'旧式试用结论仅供参考':'记录一次初步试用，正式采纳另走对照计划'
  if(x.kind==='term')return '按适用范围引用最新定义，变更留痕'
  if(x.status==='PLANNED')return blockers(x,state).join('；')||'可由负责人领取写入范围'
  if(x.status==='WORKING')return '按声明范围工作，写完 release，尚未集成验收'
  if(x.status==='INTEGRATE')return '由另一位执行者验证跨模块结果：'+x.boundaryTest
  return '已记录该次集成验收，后续版本需另行判断'
}

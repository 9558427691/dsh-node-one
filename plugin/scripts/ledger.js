import * as learn from './learning/lab.js'
import {brief} from './brief.js'
import {answer,answerFields} from './answer.js'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {identifier,need,text,stringFields} from './common.js'
import * as methods from './reflection.js'
import * as evidence from './evidence.js'
import * as roles from './roles.js'
import * as evolution from './evolution.js'
import * as workflow from './workflow.js'
import * as bridge from './bridge.js'
import * as nav from './navigation.js'
import {usage,reads,help} from './help.js'
import {weeklyUsage,weeklyFields,weeklyAction,decide} from './weekly.js'

export {axes} from './evidence.js'
export const actions=Object.keys(usage)
const modules=[methods,evidence,roles,evolution,workflow]
export const fields={
  ...weeklyFields,
  ...stringFields({id:'项目内唯一编号',actor:'实际参与者的稳定标识',title:'条目标题',scope:'本地一致的任务类别',
    linked:'来源条目编号',command:'原复现命令全文，仅匹配，不执行',evidence:'证据位置及范围，不放入秘密',
    trigger:'复审条件',note:'结论与限定依据',verdict:'approve/reject/needs_info，旧 trial 用 keep/drop/retry',
    metric:'可观察指标与判断条件'}),
  ...answerFields,...learn.fields,...methods.fields,...evidence.fields,...roles.fields,...evolution.fields,...workflow.fields,...bridge.fields,...nav.fields
}
function context(config){
  need(path.isAbsolute(config.workspace||''),'workspace 需要独立的绝对目录，CLI 配置也可以使用相对路径')
  const dir=config.lineage?fs.realpathSync(config.lineage):null
  if(dir)need(path.isAbsolute(config.lineage),'lineage 需要绝对路径')
  const key=dir??'local:'+identifier(config,'project')
  const base=path.resolve(config.workspace)
  const outside=p=>need(!dir||!(p===dir||p.startsWith(dir+path.sep)||dir.startsWith(p+path.sep)),'实验室目录与原台账应彼此独立')
  outside(base)
  if(dir){
    let existing=base
    while(!fs.existsSync(existing))existing=path.dirname(existing)
    outside(path.resolve(fs.realpathSync(existing),path.relative(existing,base)))
  }
  return {base,key,dir}
}
function local(config){
  const revision=text(config,'revision',120)
  return {offline:true,current:{id:'local:'+revision,treeHash:null},ids:[],advisory:null,
    point:()=>{throw Error('独立规划模式没有可用的原检查点')},latest:()=>null}
}
function empty(key){return {version:2,lineage:key,items:[],history:[]}}
function parse(p){return JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))}
function load(ctx,file){
  let doc=empty(ctx.key),old
  if(fs.existsSync(file)){
    doc=parse(file);need(doc.version===2,'非本版台账，停止写入')
  }else{
    const prior=path.join(ctx.base,'ledger.json')
    if(fs.existsSync(prior)){
      old=parse(prior)
      need(old.version===1,'无法读取早期台账')
      doc={...old,version:2,importedFrom:'ledger.json'}
    }
  }
  need(doc.lineage===ctx.key,'工作目录与项目绑定不一致。切换项目请使用另一目录')
  need(Array.isArray(doc.items)&&Array.isArray(doc.history),'无法读取记录')
  const state=new Map(doc.items.map(x=>[x.id,x]))
  need(state.size===doc.items.length,'重复编号，停止写入')
  return {doc,state,legacy:!!old}
}
function write(file,doc){
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(tmp,JSON.stringify(doc,null,2),{flag:'wx',mode:0o600})
    fs.renameSync(tmp,file)
  }finally{fs.rmSync(tmp,{force:true})}
}
function update(state,a,s,remote){
  a.id=identifier(a);a.actor=text(a,'actor',128)
  if(a.action==='skill_import')return bridge.receive(state,a,s)
  learn.guard(state,a)
  if(learn.actions.includes(a.action))return learn.apply(state,a,s,remote)
  const module=modules.find(m=>m.actions.includes(a.action))
  need(module,'未注册的写操作')
  if(a.action==='begin'||a.action==='accept'){
    for(const d of state.get(a.id)?.depends??[]){
      const dep=state.get(d)
      if(dep?.kind==='open'&&dep.status==='CLOSED'){
        const report=evidence.describe(dep,s)
        need(report.currentVersion&&!report.currentBlocks.length,'依赖 '+d+' 的关闭记录不能覆盖当前版本')
      }
    }
  }
  module.apply(state,a,s)
  if(['open','debt','decision'].includes(a.action)&&a.scope!==undefined)state.get(a.id).scope=text(a,'scope')
}
function query(a,state,s,doc,searchPolicy){
  const view=x=>nav.describe(x,state,s)
  switch(a.action){
    case 'inspect':{
      const x=state.get(identifier(a));need(x,'找不到条目');return {item:view(x)}
    }
    case 'history':{
      const from=a.offset??0,count=a.count??20
      need(Number.isInteger(from)&&from>=0&&Number.isInteger(count)&&count>=1&&count<=100,'分页参数无效')
      const filtered=doc.history.filter(e=>!a.id||e.request?.id===a.id)
      return {total:filtered.length,events:filtered.slice(from,from+count)}
    }
    case 'radar':{
      if(a.scope===undefined)return learn.radar(state)
      const scope=text(a,'scope')
      return learn.radar(new Map([...state].filter(([,x])=>x.scope===scope)))
    }
    case 'route':{
      const route=nav.route(state,s,a,searchPolicy)
      if(route.historyInfo.skipped)return {...route,learning:[],researchLeads:[]}
      const radar=learn.radar(state)
      return {...route,learning:radar.opportunities.filter(x=>state.get(x.gap).scope===route.scope),researchLeads:radar.leads.filter(x=>x.scope===route.scope)}
    }
    case 'handoff':return nav.handoff(state,s,a)
    case 'status':return {items:[...state.values()].map(view)}
    case 'review_plan':return bridge.plan(s,a)
    case 'catalog':return {cards:evolution.catalog(state).filter(c=>!a.scope||c.scope===a.scope)}
    case 'signals':return {suggestions:evolution.signals(state)}
    case 'brief':return brief(state,a)
    case 'recall':return methods.recall(state,a,s)
    case 'skill_export':return bridge.pack(state,a)
    default:return {item:view(state.get(a.id))}
  }
}
export function weeklyDecision(config,request,ask){
  need(config.weeklyFeedback!==false,'周反馈已关闭')
  const ctx=context(config)
  return decide(ctx,request,()=>load(ctx,path.join(ctx.base,'ledger-v2.json')).doc,ask)
}
// Serialize lab mutations. The separate Node One lineage has its own writer.
export function run(config,request,remote){
  const a=structuredClone(request)
  need(a&&actions.includes(a.action),'未知操作，使用 help')
  if(a.action==='answer')return answer(a)
  if(a.action==='help')return help(a.topic,fields)
  if(Object.hasOwn(weeklyUsage,a.action)){
    need(config.weeklyFeedback!==false||a.action==='weekly_history','周反馈已关闭')
    return weeklyAction(context(config),a)
  }
  need(a.action!=='harvest'&&!(a.action==='study'&&a.online&&!remote),'自动研究或在线检索请调用异步 execute')
  const ctx=context(config),change=!reads.includes(a.action)
  const file=path.join(ctx.base,'ledger-v2.json'),lock=path.join(ctx.base,'.lab.lock')
  let fd
  if(change){
    fs.mkdirSync(ctx.base,{recursive:true})
    fd=fs.openSync(lock,'wx',0o600)
  }
  try{
    const {doc,state,legacy}=load(ctx,file)
    const s=ctx.dir?evidence.snapshot(ctx.dir):local(config)
    if(change){
      need(a.expectedSeq===undefined||a.expectedSeq===doc.history.length,'台账已变化，请重读')
      update(state,a,s,remote)
      doc.history.push({seq:doc.history.length+1,at:new Date().toISOString(),checkpoint:s.current.id,treeHash:s.current.treeHash,request:a})
      doc.items=[...state.values()]
    }
    const result={ok:true,seq:doc.history.length,mode:s.offline?'planning':'lineage',
      current:s.current.id,treeHash:s.current.treeHash,advisory:s.advisory,skipped:s.current.skipped?.length??null,
      identity:'self_reported',legacySnapshot:legacy,...query(a,state,s,doc,config.searchPolicy)}
    if(change){
      if(ctx.dir){
        const refreshed=evidence.snapshot(ctx.dir)
        need(refreshed.current.id===s.current.id&&refreshed.current.treeHash===s.current.treeHash,'原检查点已更新，请重新取证')
        if(['submit','review','close','accept','observe','rethink'].includes(a.action)){
          const item=state.get(a.id)
          const cmd=item.command||a.command||item.rounds?.at(-1)?.plan?.command
          const at=(src,id)=>src.latest(src.point(id),cmd)
          for(const id of [s.current.id,item.before].filter(Boolean))
            if(cmd)need(JSON.stringify(at(s,id))===JSON.stringify(at(refreshed,id)),'保存期间验证记录已变化')
          need(s.advisory?.ref===refreshed.advisory?.ref,'保存期间评审已变化')
        }
      }
      write(file,doc)
    }
    return result
  }finally{
    if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(lock)}
  }
}

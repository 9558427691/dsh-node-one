import {run,weeklyDecision} from '../ledger.js'
import {lookup} from './sources.js'
import {need,text} from '../common.js'
import {randomUUID} from 'node:crypto'
export async function execute(config,a,ask){
 if(a.action==='weekly_decide')return weeklyDecision(config,a,ask)
 if(a.action==='harvest'){
  const actor=text(a,'actor')
  const {items,seq}=run(config,{action:'status'})
  const scope=a.scope===undefined?null:text(a,'scope')
  const target=items.find(x=>x.kind==='gap'&&x.status==='OPEN'&&(!scope||x.scope===scope)&&
   !items.some(r=>r.kind==='study'&&r.linked===x.id))
  if(!target)return {ok:true,action:'idle',detail:'暂无未研究的开放缺口。',...run(config,{action:'radar',scope:scope??undefined})}
  return execute(config,{action:'study',gap:target.id,id:'R-'+randomUUID(),actor,online:a.online,expectedSeq:seq})
 }
 if(a.action!=='study'||!a.online)return run(config,a)
 if(config.allowPublicSearch!==true)throw Error('公开搜索未启用。可改用离线资料。')
 const {item,seq}=run(config,{action:'inspect',id:a.gap})
 if(item.kind!=='gap')throw Error('需要能力缺口')
 if(a.expectedSeq!==undefined)need(a.expectedSeq===seq,'台账已变化，请先重读')
 const remote=await lookup(item)
 return run(config,{...a,expectedSeq:seq},remote)
}

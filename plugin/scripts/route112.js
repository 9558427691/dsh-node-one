// Engineering obligations are computed without consulting strategy settings.
import {decide,recommend} from './modes111.js'
import {chooseSearch,policy} from './strategy112.js'

export function routeDecision(a,items,revision,settings){
  const original=decide(a,items)
  const p=policy(settings)
  if(!p.algorithmHints&&!p.autoYield)return original
  const proposal=chooseSearch(a,p,a.scope.trim(),revision)
  if(p.shadow)return {...original,shadow:proposal}
  // Only a read-only stall is a search event. Recompute ALL other obligations.
  const d=p.autoYield&&original.reason==='stalled'&&a.stage==='explore'
    ?decide({...a,failedAttempts:0},items):original
  const search=p.autoYield?proposal:{...proposal,searchOwner:d.owner,nextCheck:'legacy_route',searchReason:'legacy_route'}
  const result={...d,...search,policyVersion:p.version}
  if(p.autoYield&&d.mode==='explore'){
    result.owner=search.searchOwner
    result.yielded=result.owner==='native'
    result.reason=search.searchReason
  }
  return result
}
export function guidance(d,a,optional){
  if(!d.policyVersion||d.nextCheck==='legacy_route'||d.mode!=='explore')return recommend(d,optional)
  if(d.yielded){
    // Preserve the explicit batch action for older clients, never select a generator.
    const batch=a.forceLab&&a.batch&&d.searchReason==='one_shot_complete'
    return {action:batch?'batch':'direct',automatic:false,next:'direct',
      why:'搜索交回模型，自选或保留生成器。仅在反例、停滞、目标变化或出现工程义务时重判。'}
  }
  return {action:'explore',automatic:false,why:'按当前目标继续辅助，模型可拒绝建议或自选其他算法。只在新结果或风险出现时重判。'}
}

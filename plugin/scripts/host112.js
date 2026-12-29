// Optional event adapter for callers with batch receipts. No timer, daemon, or command runner.
// Accept routeDecision() directly or run(..., {action:'route',...}) with its ok:true envelope.
// Handlers and the decision come from trusted host code, never request JSON.
export async function dispatchSearch(route,{native,assist,obligation}){
  if(!route||(Object.hasOwn(route,'ok')&&route.ok!==true)||
    !['explore','engineer','deliver'].includes(route.mode)||
    !Array.isArray(route.requirements)||!Array.isArray(route.blockers)||
    !['native','node_one'].includes(route.owner))throw Error('Expected a current routing decision')
  if(route.mode!=='explore'||route.requirements.length||route.blockers.length)
    return obligation(route)
  // Shadow/legacy decisions have no live searchOwner. Never dispatch a shadow proposal.
  const owner=route.policyVersion===1?route.searchOwner:route.owner
  if(route.policyVersion!==undefined&&route.policyVersion!==1)throw Error('Unsupported decision version')
  if(owner===route.owner&&route.yielded===true&&owner==='native')return native(route)
  if(owner===route.owner&&route.yielded===false&&owner==='node_one')return assist(route)
  throw Error('Inconsistent search ownership')
}

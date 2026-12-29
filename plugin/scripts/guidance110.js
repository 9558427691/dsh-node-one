// Read-only. Stored observations never give permission to run code or change current rules.
export function classify(x,s){
  const rounds=x.rounds??[], observations=rounds.filter(r=>r.result)
  const sameRevision=observations.findLast(({result:r})=>s?.current?.id&&r.checkpoint===s.current.id&&
    (r.treeHash??null)===(s.current.treeHash??null))
  const latest=sameRevision??observations.at(-1), r=latest?.result, j=latest?.judgment
  const origin=r??x.created
  const version={checkpoint:origin?.checkpoint??null,treeHash:origin?.treeHash??null}
  const current=Boolean(s?.current?.id&&version.checkpoint===s.current.id&&
    (version.treeHash??null)===(s.current.treeHash??null))
  const flags=[]
  if(!r)flags.push('no_observation')
  if(!current||r?.versionChanged)flags.push('different_revision')
  if(r?.outcome==='contradicts')flags.push('counterexample')
  if(j?.criterion==='flawed')flags.push('invalid_criterion')
  if(r?.source==='checkpoint'){
    if(typeof version.treeHash!=='string'||!version.treeHash.trim())flags.push('no_snapshot_identity')
    if(!r.record||r.record.checkpoint!==version.checkpoint||r.record.snapshotId!==version.checkpoint||
       r.record.treeHash!==version.treeHash||r.record.detailsVerified!==true)flags.push('unbound_evidence')
    if(current&&typeof s?.latest==='function'&&latest.plan?.command){
      const linked=s.latest(s.current,latest.plan.command)
      if(!linked?.ref||linked.ref!==r.record?.ref||linked.detailsVerified!==true)flags.push('superseded')
    }
  }
  if(r?.record?.stale||r?.record?.executed===false||r?.record?.coverage?.complete===false) flags.push('incomplete')
  if(r?.source==='external')flags.push('external')
  if(r?.record&&r.record.assertionStatus!=='passed')flags.push('no_passing_assertion')
  // A recorded external observation may be useful, but is not a programmatic proof.
  const consistent=Boolean(current&&!flags.length&&r?.outcome==='supports'&&
    j?.criterion==='adequate'&&r?.source==='checkpoint'&&r.record?.passed===true&&r.record?.coverage?.complete===true&&
    r.record.executed===true&&r.record.assertionStatus==='passed')
  const status=!r?'unverified':!current||r.versionChanged?'stale':
    j?.criterion==='flawed'?'reframe':r.outcome==='contradicts'?'contradicted':
    consistent?'supported_here':'needs_recheck'
  return {status,version,current,flags,observations:observations.length,source:r?.source??null,
    methodUsefulness:j?.usefulness??'unclear',methodWarning:j?.usefulness==='hurt'?'method_hurt':null,probe:latest?.plan?.probe??null,
    counterexample:latest?.plan?.counterexample??null,requiresRecheck:!consistent}
}
export function historySummary(cases,s){
  const counts={}, revisit=[]
  for(const x of cases){
    const h=classify(x,s)
    counts[h.status]=(counts[h.status]??0)+1
    if(h.requiresRecheck)revisit.push(x.id)
  }
  return {total:cases.length,counts,revisit,priority:'current_spec'}
}
export function advice(a,plan,history){
  const pro=/^(?:openai[/:])?gpt[- ]?6[.]3[- ]?pro(?:[- ].*)?$/i.test(String(a.clientModel??'').trim())
  const direct=pro&&a.forceLab!==true
  if(direct)return {action:'direct',why:'6.3 Pro 默认使用原生能力。显式请求一代时才运行额外流程。'}
  if(a.batch===true){
    return {action:'batch',why:'先核对规范与反例，旧记录仅作线索。确定性任务可复用单次回放、分块删减与精确子集复核。多种生成器按修复位置去重，保留大组合预算，不设规模或条数上限。未校准时走原路径。',automatic:false,previous:plan[0]}
  }
  if(plan[0]==='frame' && history.total && history.revisit.length===history.total)
    return {action:'frame',why:'先用当前规范挑一个可区分的反例。历史条目均须复核，不据此直接采纳方法。'}
  return {action:plan[0],why:plan[1],reference:plan[2]}
}

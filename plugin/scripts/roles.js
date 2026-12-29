// A hat owns a specific question. Live obligations move only on receipt.
export const actions = [
  'role_start', 'role_merge', 'role_transfer', 'role_accept', 'role_cancel',
  'role_retire', 'role_return', 'decision', 'resolve', 'debt', 'settle'
]
const hats = ['lead', 'builder', 'critic', 'verifier', 'reality', 'editor']
const text = description => ({type: 'string', description})
export const fields = {
  hat: {...text('角色类型，依次为主控、建造者、质疑者、复现者、现实官、收敛编辑'), enum: hats},
  roleId: text('decision 或 debt 的承担角色编号。留空由创建人负责'),
  targetRole: text('交接目标的在岗角色编号。发起及确认时必须一致'),
  mandateId: text('本次委任生成的主问题编号，缺省用角色编号加 .q 和轮次'),
  boundary: text('谁能改变哪些内容，哪些行为须停手'),
  allowance: text('本次委任的时间、次数或资源上限，由执行者自行遵守')
}
const check = (ok, message) => { if (!ok) throw Error(message) }
function read(a, key) {
  const v = a[key]
  check(typeof v === 'string' && v.trim() && v.length <= 4000, '需要有效字段 ' + key)
  return v.trim()
}
const optional = (a, key, otherwise) => a[key] === undefined ? otherwise : read(a,key)
const isDuty = x => x?.kind === 'decision' || x?.kind === 'debt'
const duties = (state, id) => [...state.values()].filter(
  x => isDuty(x) && x.roleId === id && x.status === 'OPEN'
)
const incoming = (state,id) => [...state.values()].filter(
  x => x.kind === 'role' && x.status === 'HANDING_OFF' && x.pending?.targetRole === id
)
function active(state,id) {
  const x = state.get(id)
  check(x?.kind === 'role' && x.status === 'ACTIVE', '需要在岗且未发起交接的角色 ' + id)
  return x
}
function sameOwner(role, actor) {
  check(role.owner === actor, '请由在册负责人操作 ' + role.id)
}
function reference(state,a) {
  if (a.linked === undefined) return {}
  const linked = read(a,'linked')
  check(state.has(linked), '关联项不存在 ' + linked)
  return {linked}
}
function avoidsConflict(state,scope,actor,hat) {
  const other = hat === 'builder' ? 'verifier' : hat === 'verifier' ? 'builder' : null
  if (!other) return
  for (const r of state.values()) {
    check(!(r.kind === 'role' && r.scope === scope && r.owner === actor && r.hat === other),
      '同一事项的建造和独立复现不可由同一执行者承担，退位后仍保留此约束')
  }
}
function checkTarget(state,from,to,open) {
  check(from.id !== to.id && from.scope === to.scope, '需要同一范围内的其他在岗角色')
  check(open.length, '没有待移交的问题，可直接退位')
  for (const item of open) {
    check(!(item.route || [from.id]).includes(to.id), '不得把未决问题交回历史承担角色 ' + item.id)
    // Keep execution and reproduction separate even across multiple transfers.
    const original = state.get(item.route?.[0] ?? from.id)
    if (original?.hat === 'verifier' || original?.hat === 'builder') {
      check(to.hat === original.hat, '建造或复现任务只能转给同类角色 ' + item.id)
    }
  }
}
function event(a,s) {
  return {at:new Date().toISOString(), by:read(a,'actor'), action:a.action,
    checkpoint:s?.current?.id ?? null, treeHash:s?.current?.treeHash ?? null}
}
export function apply(state,a,s) {
  const id = read(a,'id'), actor = read(a,'actor'), action = a.action
  const get = k => read(a,k)
  const x = state.get(id)
  check(actions.includes(action),'不支持的角色操作')
  const stamp = event(a,s)
  if (action === 'decision' || action === 'debt') {
    check(!x,'编号已存在')
    const item = {id,kind:action,owner:actor,status:'OPEN',title:get('title'),
      created:stamp,...reference(state,a)}
    if (action === 'debt') item.trigger = get('trigger')
    if (a.roleId !== undefined) {
      const role = active(state,get('roleId'))
      sameOwner(role,actor)
      Object.assign(item,{roleId:role.id,route:[role.id]})
    }
    state.set(id,item)
    return
  }
  if (action === 'resolve' || action === 'settle') {
    check(x?.kind === (action === 'resolve' ? 'decision' : 'debt') && x.status === 'OPEN',
      '需要匹配类型的未决条目')
    sameOwner(x,actor)
    if (x.roleId) sameOwner(active(state,x.roleId),actor)
    x.outcome = {...stamp,note:get('note'),evidence:get('evidence')}
    x.status = 'DONE'
    return
  }
  if (action === 'role_start' || action === 'role_return') {
    const returning = action === 'role_return'
    if (returning) {
      check(x?.kind === 'role' && ['RETIRED','MERGED'].includes(x.status),'需要已经退位或合并的角色')
      sameOwner(x,actor)
      check(a.hat === undefined && a.scope === undefined,'回归沿用原角色和原范围')
    } else check(!x,'编号已存在')
    const hat = returning ? x.hat : get('hat')
    const scope = returning ? x.scope : get('scope')
    check(hats.includes(hat),'未知角色类型')
    avoidsConflict(state,scope,actor,hat)
    const term = (x?.term ?? 0) + 1
    const q = optional(a,'mandateId',id+'.q'+term)
    check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(q) && q !== id && !state.has(q),
      '主问题编号冲突或过长，请另给 mandateId')
    const title = get('question')
    const question = {id:q,kind:'decision',status:'OPEN',title,owner:actor,
      roleId:id,route:[id],mandateFor:id,created:stamp,...reference(state,a)}
    const start = {...stamp,term,mandateId:q,question:title,
      boundary:returning ? optional(a,'boundary',x.boundary) : get('boundary'),
      allowance:get('allowance'), trigger:returning ? optional(a,'trigger',x.trigger) : get('trigger')}
    if (returning) start.note = get('note')
    const role = {id,kind:'role',owner:actor,hat,scope,term,title,status:'ACTIVE',mandateId:q,
      boundary:start.boundary,allowance:start.allowance,trigger:start.trigger,
      events:[...(x?.events ?? []),start]}
    state.set(id,role)
    state.set(q,question)
    return
  }
  check(x?.kind === 'role','id 应为原角色编号')
  if (action === 'role_accept' || action === 'role_cancel') {
    const p = x.pending
    check(x.status === 'HANDING_OFF' && p,'没有待确认交接')
    check(get('targetRole') === p.targetRole,'目标角色与请求不一致')
    const target = active(state,p.targetRole)
    const note = get('note')
    if (action === 'role_cancel') {
      check(actor === x.owner || actor === target.owner,'仅双方可以撤回或拒收')
      x.status = 'ACTIVE'
      x.events.push({...stamp,note,targetRole:target.id})
      delete x.pending
      return
    }
    sameOwner(target,actor)
    const open = duties(state,id)
    checkTarget(state,x,target,open)
    check(p.items.length === open.length && open.every(i => p.items.includes(i.id)),
      '交接范围已变化，需撤回重提')
    for (const item of open) {
      item.route = [...(item.route || [id]),target.id]
      item.owner = target.owner
      item.roleId = target.id
    }
    const receipt = {...stamp,note,sourceRole:id,targetRole:target.id,items:p.items}
    target.events.push(receipt)
    x.events.push(receipt)
    x.status = p.action === 'role_merge' ? 'MERGED' : 'RETIRED'
    delete x.pending
    return
  }
  active(state,id)
  sameOwner(x,actor)
  check(!incoming(state,id).length,'请先接收或拒绝发给自己的交接')
  const open = duties(state,id)
  if (action === 'role_retire') {
    check(!open.length,'有活问题，请先解决或移交 '+open.map(i=>i.id).join(', '))
    x.events.push({...stamp,note:get('note'),evidence:get('evidence')})
    x.status = 'RETIRED'
    return
  }
  const target = active(state,get('targetRole'))
  checkTarget(state,x,target,open)
  const pending = {...stamp,targetRole:target.id,note:get('note'),items:open.map(i=>i.id)}
  x.pending = pending
  x.events.push(pending)
  x.status = 'HANDING_OFF'
}
export function guide(x,state) {
  if (x?.kind === 'role') {
    if (x.status === 'HANDING_OFF') return '等 '+x.pending.targetRole+' 接收或拒绝，当前责任仍由 '+x.id+' 承担。'
    if (x.status !== 'ACTIVE') return '如触发「'+x.trigger+'」，用 role_return 开新问题。'
    const offers = incoming(state,x.id)
    if (offers.length) return '先接收或拒绝来自 '+offers[0].id+' 的交接。'
    const open = duties(state,x.id)
    return open.length ? '待处理 '+open.length+' 项，先看 '+open[0].id+'。' : '本轮问题已交清，用 role_retire 记录依据。'
  }
  if (!isDuty(x) || x.status !== 'OPEN') return ''
  if (x.roleId && state.get(x.roleId)?.pending) return '交接未确认，先处理 '+x.roleId+' 的交接。'
  return x.kind === 'decision' ? '由 '+x.owner+' 记录决定、依据和证据。' : '触发「'+x.trigger+'」后由 '+x.owner+' 补齐证据。'
}

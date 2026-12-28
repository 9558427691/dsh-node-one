// Local, declarative method cards only. This module never evaluates a card,
// calls a model, opens an evidence link or runs the proposed experiment.
export const actions = [
  'gap_open', 'gap_dismiss', 'skill_propose', 'skill_revise',
  'skill_plan', 'skill_sample', 'skill_adopt', 'skill_discard',
  'skill_retire', 'skill_rollback'
]

const string = description => ({ type: 'string', description })
export const fields = {
  gap: string('已登记的能力缺口编号'),
  when: string('适用条件与所需输入'),
  steps: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8, description: '简短的声明式操作建议，每项至多 500 字' },
  output: string('用户或下一位执行者可以观察到的产物'),
  avoid: string('不适用场景和禁止推断'),
  retireWhen: string('出现哪些反例时要停用或改版'),
  origin: string('可选，迁入卡片的来源说明，不授予任何权限'),
  baseline: string('与候选比较的既有做法、环境及控制条件'),
  direction: { type: 'string', enum: ['lower', 'higher'], description: '指标更小或更大更好' },
  minGain: { type: 'number', exclusiveMinimum: 0, description: '最小平均改善量，与 metric 同单位' },
  cases: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 16, description: '预先选好的 2 至 16 个不同案例，含反例或边界条件' },
  caseId: string('计划案例原文'),
  baseValue: { type: 'number', description: '基线实测值' },
  newValue: { type: 'number', description: '候选实测值' },
  baseEvidence: string('基线证据位置，指到该条记录'),
  newEvidence: string('候选证据位置，指到该条记录'),
  comparable: { type: 'boolean', description: '两个结果的输入和环境是否可比' },
  safeToUse: { type: 'boolean', description: '是否仍满足已声明的底线要求' },
  restoreVersion: { type: 'integer', minimum: 1, description: '回退目标，仅接受同一技能曾经采纳后被替换的版本' }
}

function need(ok, message) {
  if (!ok) throw new Error(message)
}
function text(value, key, max = 1600) {
  need(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max, '缺少或超长的字段 ' + key)
  return value.trim()
}
function list(values, key, min, max) {
  need(Array.isArray(values) && values.length >= min && values.length <= max, '数量不符 ' + key)
  const rows = values.map(v => text(v, key, 500))
  need(new Set(rows).size === rows.length, '不得重复 ' + key)
  return rows
}
function card(a) {
  return {
    title: text(a.title, 'title', 160), scope: text(a.scope, 'scope'),
    when: text(a.when, 'when'), steps: list(a.steps, 'steps', 1, 8),
    output: text(a.output, 'output'), avoid: text(a.avoid, 'avoid'),
    retireWhen: text(a.retireWhen, 'retireWhen')
  }
}
function at(s, actor) {
  return { actor, at: new Date().toISOString(), checkpoint: s.current.id, treeHash: s.current.treeHash }
}
function version(x, n) {
  return x.versions.find(v => v.version === n)
}
function current(x) {
  return x.versions.find(v => v.status === 'ACTIVE')
}
function pending(x) {
  return x.versions.find(v => ['DRAFT', 'SAMPLING', 'REVIEW', 'BLOCKED'].includes(v.status))
}
function refresh(x, gap) {
  const draft = pending(x), live = current(x)
  x.activeVersion = live?.version ?? null
  x.pendingVersion = draft?.version ?? null
  x.title = (live || draft || x.versions.at(-1)).card.title
  x.status = live ? 'ACTIVE' : draft ? draft.status : 'INACTIVE'
  gap.status = live ? 'COVERED' : draft ? 'PROPOSED' : 'OPEN'
}
function report(plan, samples) {
  const complete = samples.length === plan.cases.length
  const gains = samples.map(p => plan.direction === 'higher' ? p.newValue - p.baseValue : p.baseValue - p.newValue)
  const average = gains.reduce((sum, v) => sum + v / gains.length, 0)
  need(Number.isFinite(average), '指标超出数值范围')
  const blockers = []
  for (const [i,p] of samples.entries()) {
    if (!p.comparable) blockers.push(p.caseId + ' 未能控制对照条件')
    if (!p.safeToUse) blockers.push(p.caseId + ' 触及停用条件')
    if (gains[i] < 0) blockers.push(p.caseId + ' 指标退化')
  }
  if (complete && average < plan.minGain) blockers.push('平均改善未达到预定门槛')
  return { complete, average, blockers, eligible: complete && !blockers.length }
}
function samePoint(plan, s) {
  need(plan.checkpoint === s.current.id && plan.treeHash === s.current.treeHash,
    '比较期间背景版本发生变化，请保留原记录，放弃本轮后再立新版本')
}

// Map references to concrete observations, never infer a real-world failure from
// missing data and never write an item merely because it looks like a pattern.
export function signals(state) {
  const suggestions = []
  for (const x of state.values()) {
    if (x.kind === 'gap' && x.status === 'OPEN') {
      suggestions.push({ linked: x.id, scope: x.scope, reason: x.title, action: x.skillId ? 'skill_revise' : 'skill_propose' })
      continue
    }
    if (x.kind !== 'reflection') continue
    const contrary = (x.rounds || []).filter(r => r.result?.outcome === 'contradicts').length
    if (x.status !== 'REFRAME' && x.status !== 'BUDGET_STOP' && contrary < 2) continue
    if ([...state.values()].some(g => g.kind === 'gap' && g.linked === x.id)) continue
    const reason = x.status === 'REFRAME' ? '评价标准待重审' :
      x.status === 'BUDGET_STOP' ? '轮次用尽，先排除环境和目标问题' : '同一问题多次出现相反观察'
    suggestions.push({ linked: x.id, scope: x.scope, reason, action: 'gap_open' })
  }
  return suggestions
}

export function apply(state, a, s) {
  const id = text(a.id,'id',64), actor = text(a.actor,'actor'), stamp = at(s,actor)
  const get = key => text(a[key],key)
  const action = a.action
  need(actions.includes(action), '未知能力操作')
  if (action === 'gap_open') {
    need(!state.has(id), '编号已使用')
    const linked = a.linked === undefined ? null : get('linked')
    if (linked) need(state.has(linked), '缺口来源不存在')
    state.set(id, { id, kind:'gap', owner:actor, status:'OPEN', title:get('title'),
      scope:get('scope'), evidence:get('evidence'), linked, created:stamp })
    return
  }
  if (action === 'gap_dismiss') {
    const g = state.get(id)
    need(g?.kind === 'gap' && g.status === 'OPEN', '只能搁置没有待选或在用技能的缺口')
    g.dismissal = { ...stamp, note:get('note'), evidence:get('evidence') }
    g.status = 'DISMISSED'
    return
  }
  const creating = action === 'skill_propose'
  let x = state.get(id)
  if (creating) {
    need(!x, '新技能编号已存在')
    x = { id, kind:'skill', owner:actor, gap:get('gap'), scope:get('scope'), versions:[], changes:[] }
  }
  need(x?.kind === 'skill', '需要已有技能编号')
  const gap = state.get(x.gap)
  need(gap?.kind === 'gap' && gap.status !== 'DISMISSED', '需要有效的本地能力缺口')
  const live = current(x), draft = pending(x)

  if (creating || action === 'skill_revise') {
    need(!draft, '先处理已有候选版')
    need(!creating || (!gap.skillId && gap.status === 'OPEN'), '该缺口已有技能，请沿用原编号提议新版本')
    const body = card(a)
    need(body.scope === x.scope && body.scope === gap.scope, '卡片适用范围与缺口不一致')
    const candidate = { version:x.versions.length + 1, status:'DRAFT', card:body, proposed:stamp,
      origin:a.origin === undefined ? null : get('origin'), parent:live?.version ?? null,
      reason:creating ? gap.title : get('note'), samples:[] }
    x.versions.push(candidate)
    gap.skillId = id
    state.set(id,x)
  } else if (action === 'skill_plan') {
    need(draft?.status === 'DRAFT', '只能为草稿冻结一次对照方案')
    need(['higher','lower'].includes(a.direction), 'direction 取 higher 或 lower')
    need(Number.isFinite(a.minGain) && a.minGain > 0, '改善门槛必须大于零')
    draft.plan = { ...stamp, baseline:get('baseline'), metric:get('metric'),
      direction:a.direction, minGain:a.minGain, cases:list(a.cases,'cases',2,16) }
    draft.status = 'SAMPLING'
  } else if (action === 'skill_sample') {
    need(draft?.status === 'SAMPLING', '需先冻结对照计划，且尚有未记录的案例')
    samePoint(draft.plan,s)
    const caseId = get('caseId')
    need(draft.plan.cases.includes(caseId) && !draft.samples.some(p => p.caseId === caseId), '案例不在计划内或已经记录')
    need([a.baseValue,a.newValue].every(Number.isFinite), '需要两个有效的实测值')
    need(typeof a.comparable === 'boolean' && typeof a.safeToUse === 'boolean', '必须说明条件可比性及退化情况')
    const refs = [get('baseEvidence'), get('newEvidence')]
    need(refs[0] !== refs[1] && !draft.samples.some(p => refs.includes(p.baseEvidence) || refs.includes(p.newEvidence)),
      '对照双方和不同案例需要各自的证据定位符')
    const samples = [...draft.samples, { ...stamp, caseId, baseValue:a.baseValue, newValue:a.newValue,
      baseEvidence:refs[0], newEvidence:refs[1], comparable:a.comparable, safeToUse:a.safeToUse, note:get('note') }]
    const summary = report(draft.plan,samples)
    draft.samples = samples
    draft.summary = summary
    if (summary.complete) draft.status = summary.eligible ? 'REVIEW' : 'BLOCKED'
  } else if (action === 'skill_adopt') {
    need(draft?.status === 'REVIEW' && report(draft.plan,draft.samples).eligible, '对照尚未满足采纳条件')
    samePoint(draft.plan,s)
    need(actor !== draft.proposed.actor && actor !== draft.plan.actor &&
      draft.samples.every(p => p.actor !== actor), '需由未提出、未制定对照、未录入样本的另一位复核者签署')
    const event = { ...stamp, action, from:live?.version ?? null, to:draft.version, note:get('note'), evidence:get('evidence') }
    if (live) live.status = 'SUPERSEDED'
    draft.status = 'ACTIVE'
    draft.adopted = event
    x.changes.push(event)
  } else if (action === 'skill_discard') {
    need(draft, '没有候选可放弃')
    draft.discarded = { ...stamp, note:get('note') }
    draft.status = 'DISCARDED'
  } else {
    need(live, '需要在用的版本')
    need(!draft, '先记录候选版取舍，再变更生效版本')
    let target
    if (action === 'skill_rollback') {
      target = version(x,a.restoreVersion)
      need(target?.status === 'SUPERSEDED' && target.adopted && target.version < live.version, '仅可回退到本技能曾经采纳并被替换的旧代')
    }
    const event = { ...stamp, action, from:live.version, to:target?.version ?? null,
      note:get('note'), evidence:get('evidence') }
    live.status = target ? 'ROLLED_BACK' : 'RETIRED'
    if (target) target.status = 'ACTIVE'
    x.changes.push(event)
  }
  refresh(x,gap)
}

export function catalog(state) {
  const cards = []
  for (const x of state.values()) {
    if (x.kind !== 'skill') continue
    const live = current(x)
    if (live) cards.push({ id:x.id, version:live.version, ...live.card, steps:[...live.card.steps] })
  }
  return cards
}

export function guide(x, state) {
  if (x.kind === 'gap') {
    if (x.status === 'DISMISSED') return '已搁置，保留否定理由。'
    if (x.status === 'OPEN') return x.skillId ? '可从原技能提议修订，或搁置。' : '排除环境与目标问题后再提议技能。'
    return '查看技能 ' + x.skillId + ' 的版本与待办。'
  }
  if (x.kind !== 'skill') return ''
  const d = pending(x)
  if (!d) return current(x) ? '限定在已声明情境使用，遇反例就复盘。' : '已停用，重新采纳需新一轮对照。'
  if (d.status === 'DRAFT') return '先冻结对照方案，未经授权不收集样本。'
  if (d.status === 'SAMPLING') return d.summary?.blockers.length ? '已出现不利信号，可提前放弃并留存记录。' :
    '尚缺 ' + (d.plan.cases.length - d.samples.length) + ' 组对照。'
  if (d.status === 'REVIEW') return '请未参与提议、计划和录入者依据真实记录复核。'
  return '对照未过，请记录原因并放弃本候选。'
}

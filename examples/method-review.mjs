// Synthetic observations only. No DSH session, downloads, or user ledger required.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from '../plugin/scripts/ledger.js'

const workspace = mkdtempSync(join(tmpdir(), 'node-one-demo-'))
const config = { workspace, project: 'example', revision: 'switch-v1' }
const scope = '版本切换验收'
const write = (action, id, fields) => run(config, { action, id, actor: 'demo', ...fields }).item

try {
  // 1. Assess the acceptance method, not just the UI response.
  write('frame', 'R1', {
    scope, title: '切换后仍在用旧引擎', question: '保存提示能证明切换已经完成吗？',
    assumption: '设置更新后，宿主总会重载引擎',
    metric: '设置页回读目标版本', criterionRisk: '设置页可能只读配置'
  })
  write('forecast', 'R1', {
    method: '只读配置', alternative: '再查实际运行的引擎',
    reason: '配置最容易观察', prediction: '保存后运行版本同步改变',
    counterexample: '配置已变，运行版本没变', probe: '比较同一次切换的两个版本号',
    methodMetric: '同一批切换中，把未生效误判为通过的次数'
  })
  write('observe', 'R1', {
    source: 'external', outcome: 'contradicts', environment: '合成样例',
    observation: '配置为新版，引擎仍为旧版', evidence: 'fixture:missing-reload',
    limit: '仅用于演示验收规则'
  })
  const reflection = write('rethink', 'R1', {
    criterion: 'flawed', choice: 'reframe', rival: '宿主收到设置但没有完成重载',
    revision: '同时核对设置与实际引擎', note: '单查设置会错误放行',
    next: '比较两种验收规则', trigger: '得到正例和反例后'
  })
  assert.equal(reflection.status, 'REFRAME')
  assert.ok(run(config, {action:'radar', scope}).ideas.some(x => x.linked === 'R1'))

  // 2. Find an existing idea offline and freeze both sets before replay.
  write('gap_open', 'G1', {
    scope, linked: 'R1', title: '设置已保存但引擎未切换，缺少反例对照与保留任务',
    evidence: 'fixture:missing-reload'
  })
  const study = write('study', 'S1', {gap:'G1'})
  const ref = study.comparison.approaches.find(a => a.reference === 'dsh-evolution-lab')
  assert.ok(ref)
  const testSet = 'reload-v1'
  write('experiment', 'K1', {
    research: 'S1', reference: ref.reference, title: '核对运行版本', testSet,
    mechanism: '保存后读回实际版本。另留重启场景做对照。',
    omit: '不安装外部插件', falsifier: '仍错误放行，或错拒原本正确的结果',
    baselineChecks: ['saved'], candidateChecks: ['saved','running'],
    caseIds: ['live-ok','missing-reload'], holdouts: ['restart-ok','restart-fallback','not-persisted'],
    minGain: 0.25
  })

  // 3. Supply separate expected labels. Never infer them from the candidate.
  const observations = [
    // case, independently specified outcome, configuration saved, engine matches
    ['live-ok',          true,  true, true],
    ['missing-reload',   false, true, false],
    ['restart-ok',       true,  true, true],
    ['restart-fallback', false, true, false],
    ['not-persisted',    false, false, true]
  ].map(([caseId, expected, saved, running]) => ({
    caseId, expected, facts: { saved, running }, evidence: 'fixture:' + caseId
  }))
  const card = write('replay', 'K1', {testSet, observations})
  const { groups } = card.versions[0].replay
  assert.deepEqual(groups.map(g => [g.base, g.candidate, g.n]), [[1,2,2],[2,3,3]])
  assert.equal(card.status, 'REVIEW')
  const live = run(config,{action:'catalog', scope}).cards
  assert.equal(live.length, 0)
  console.log('合成演示 · 评价标准需要重设', reflection.status)
  console.log('借鉴的方法', ref.transfer)
  for (const [i,g] of groups.entries()) {
    console.log(i ? '保留组' : '常规组', '只看保存', g.base+'/'+g.n, '再查引擎', g.candidate+'/'+g.n)
  }
  console.log('候选状态', card.status, '已采纳技能数', live.length)
} finally {
  rmSync(workspace, {recursive: true, force: true})
}

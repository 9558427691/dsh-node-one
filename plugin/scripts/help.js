import {weeklyUsage} from './weekly.js'
export const usage={
  ...weeklyUsage,
  answer:'body, additions?',
  harvest:'actor, scope?, online?',radar:'scope?',study:'gap, online?',experiment:'research, reference, title, mechanism, omit, falsifier, testSet, baselineChecks, candidateChecks, caseIds, holdouts, minGain',
  replay:'testSet, observations',field_check:'testSet, observations',
  help:'topic?',status:'',inspect:'id',history:'id?, offset?, count?',route:'scope, situation?, clientModel?, forceLab?, batch?, stage?, previousMode?, nativeSufficient?, changesPending?, verificationFailed?, failedAttempts?, deliveryRequested?, requiresIndependentReview?, search?, historyRequested?',handoff:'scope?',
  brief:'scope, id?, body?',recall:'scope',catalog:'scope?',signals:'',review_plan:'partBytes?, focus?',skill_export:'id, label',
  skill_import:'gap, context, packet',
  frame:'title, scope, question, assumption, metric, criterionRisk, budget?, linked?',
  challenge:'linked, title, scope, question, assumption, metric, criterionRisk, baseline, costLimit',
  forecast:'method, alternative, reason, prediction, counterexample, probe, methodMetric?, command?',
  observe:'source, observation, outcome, evidence, environment, limit, debtId?',
  rethink:'criterion, rival, choice, note, next, trigger, revision?, effect?, usefulness?, methodEvidence?',
  pause:'note, next, trigger',
  open:'title, acceptance, command, scope?',submit:'before, coFixers?, expectedCheckpoint?, expectedTreeHash?',
  review:'axis, verdict, evidence, note, complete?, reran?, coverage?, truncated?, expectedSubmission?, expectedCheckpoint?, expectedTreeHash?',
  close:'expectedSubmission?, expectedCheckpoint?, expectedTreeHash?',reopen:'note',
  decision:'title, roleId?, linked?, scope?',resolve:'note, evidence',debt:'title, trigger, roleId?, linked?, scope?',settle:'note, evidence',
  role_start:'hat, scope, question, boundary, allowance, trigger, mandateId?, linked?',
  role_transfer:'targetRole, note',role_merge:'targetRole, note',role_accept:'targetRole, note',role_cancel:'targetRole, note',
  role_retire:'note, evidence',role_return:'question, allowance, note, boundary?, trigger?, mandateId?, linked?',
  gap_open:'title, scope, evidence, linked?',gap_dismiss:'note, evidence',
  skill_propose:'gap, title, scope, when, steps, output, avoid, retireWhen, origin?',
  skill_revise:'title, scope, when, steps, output, avoid, retireWhen, note, origin?',
  skill_plan:'baseline, metric, direction, minGain, cases',
  skill_sample:'caseId, baseValue, newValue, baseEvidence, newEvidence, comparable, safeToUse, note',
  skill_adopt:'note, evidence',skill_discard:'note',skill_retire:'note, evidence',skill_rollback:'restoreVersion, note, evidence',
  term:'title, scope, definition, contrast',redefine:'definition, contrast, note, evidence',
  slice:'title, scope, behavior, boundaryTest, rollback, writes, risk?, depends?',
  begin:'',release:'note',amend:'note',accept:'command, evidence, observation, environment, limit',
  trial:'title, metric',evaluate:'verdict, note, evidence'
}
export const reads=['weekly_history','brief','answer','radar','help','status','inspect','history','route','handoff','recall','catalog','signals','review_plan','skill_export']
export function help(topic,fields){
  const summary='普通台账写操作均加 id、actor，可附 expectedSeq。周反馈使用单独的 reviewId。问号为选填，用 help + topic 查看参数。'
  if(!topic)return {ok:true,summary,readOnly:reads,usage}
  if(!Object.hasOwn(usage,topic))throw Error('未知操作 '+topic)
  const keys=usage[topic].split(', ').filter(Boolean)
  if(topic!=='harvest'&&!reads.includes(topic)&&!Object.hasOwn(weeklyUsage,topic))keys.unshift('id','actor','expectedSeq?')
  return {ok:true,topic,summary,parameters:keys.map(key=>({key,...fields[key.replace('?','')]}))}
}

// These are original local heuristics, never executable content from a third party.
const notes={
 'dsh-evolution-lab':['把保留任务与设计示例分开，避免只记住示例。','若两组只换名字没有换条件，就不能声称泛化。'],
 'dsh-auto-evolve':['让旧策略和新策略重放同一失败片段。','离线重放无法证明多步行动对环境的后续影响。'],
 'dsh-lessons':['保留当时的条件，把经验限定在相应任务范围再召回。','换项目要重新判断，不能自动继承结论。'],
 'dsh-superagent-ptc':['遇到缺失证据时保留未知，按当前版本重读目标。','检查点不能证明外部状态没有变化。'],
 'dsh-master':['交付者和验收者分别负责，验收退回要有明确原因。','同一人切换名称不能当独立验收。']
}
export function synthesize(report){
 const primary=report.shortlist.filter(r=>r.documentHash&&Object.hasOwn(notes,r.name)).slice(0,3)
 const topics=report.needs
 const approaches=primary.map(x=>({reference:x.name,version:x.version,transfer:notes[x.name][0],
    caveat:notes[x.name][1],source:'https://www.npmjs.com/package/'+x.name+'/v/'+x.version}))
 const proposal=topics.includes('holdout')?'按不同路径留出案例，冻结后才查看结果。':
   topics.includes('comparison')?'同一输入复用两套判据，记录错放与退化。':
   topics.includes('coordination')?'冻结一项明确交付物，由未参与实现者验收。':
   topics.includes('reflection')?'记录哪条经验真正改变下一次行动，并比较不使用它时的结果。':
   '构造一个表面成功、实际失败的例子，并补一个真实成功的正对照。'
 return {approaches,proposal,alternative:'能用删掉一个多余步骤解决时，先做减法。',constraint:'来源观点由本地整理。新来源只列出索引线索，须由宿主读原文。'}
}

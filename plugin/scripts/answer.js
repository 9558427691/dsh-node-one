// Read-only answer composer. Only optional additions may be discarded.
export const policy = [
  '节点一代回答约定：先直接回答当前请求，包括必要依据、限制和风险。不要把自己能解决的下一步变成结尾提问。',
  '出现延伸问题时先自行判断和求解，只写有用的结论与依据，不展示内部思维过程，不必显式自问自答。',
  '删除这句话，读者是否少知道一项新事实、判断变化、适用边界或可执行动作？若没有，就删掉。不要用换句话复述、邀约或展望补尾。',
  '证据不足时说明未知及影响。只有缺少用户独有的关键资料或必要授权才直接询问，说明原因，集中在一处，不加泛泛追问。',
  '用户要求的访谈、问题清单、引用与原文照常保留。需要筛选补充句时用 node_one_lab 的 answer 操作，正文放 body，候选结论放 additions；不要发送私密推理或敏感信息。'
].join('\n')
export const answerFields={
  body:{type:'string',description:'完整的必要答复，含限制和用户指定内容。不要放可选收尾。'},
  additions:{type:'array',maxItems:12,items:{type:'object',additionalProperties:false,
    required:['kind','conclusion','basis','impact'],properties:{
      kind:{type:'string',enum:['fact','decision','boundary','action','repeat','invitation']},
      conclusion:{type:'string',description:'可直接展示的新结论，含必要条件'},
      basis:{type:'string',description:'简短公开依据或出处，不能编造'},
      impact:{type:'string',description:'删掉后读者具体会失去的判断或行动信息'}
    }}}
}
const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[\s。，、；,!！：:。*_`#~]/gu,'')
const nonempty=x=>typeof x==='string'&&x.trim().length>0
const invite=/(?:要不要我|需要我再|还需要我|你希望我|要我继续|shall I continue|你想让我|你觉得呢|如果你(?:愿意|想|需要)|我还可以帮你|是否需要我|would you like me|let me know if)/i
const question=/[?？][”’」』"'）)*\s]*$|(?:你怎么看|你觉得呢|你会怎么做|你想选哪个)[。！\s]*$/
export function answer({body,additions=[]}){
  if(!nonempty(body)||!Array.isArray(additions)||additions.length>12)throw Error('需要非空正文，最多 12 条补充')
  const parts=[body],dropped=[],warnings=[]
  if(question.test(body)||invite.test(body))warnings.push('正文可能含追问。保留用户指定文本或必要澄清，其他追问请改成结论或删除。')
  for(const [index,item] of additions.entries()){
    const line=typeof item?.conclusion==='string'?item.conclusion.trim():''
    const key=normalized(line)
    let reason
    if(!['fact','decision','boundary','action'].includes(item?.kind))reason='重复、邀约或无效分类'
    else if(!key||question.test(line)||invite.test(line))reason='缺少结论或把问题转回用户'
    else if(parts.some(p=>normalized(p)===key||p.split(/[。！？\n]/u).some(sentence=>normalized(sentence)===key)))reason='正文已包含'
    else if(!nonempty(item.basis)||!nonempty(item.impact)||[item.basis,item.impact].some(x=>!normalized(x)||normalized(x)===key))reason='缺少不同于结论的依据或影响'
    if(!reason&&normalized(item.basis)===normalized(item.impact))reason='依据和影响重复'
    if(reason)dropped.push({index,reason})
    else {
      if(parts.some(p=>normalized(p).includes(key)))warnings.push('补充第 '+(index+1)+' 条与已有文字部分重合，请核对否定词和适用条件。')
      parts.push(line)
    }
  }
  return {ok:true,answer:parts.join('\n\n'),kept:parts.length-1,dropped,warnings}
}
export function registerAnswer(ctx,config){
  if(config.answerPolicy===false)return
  ctx.skills.register({name:'node-lab-answer',description:'直接作答，筛选信息增量',whenToUse:'起草最终答复或决定是否补充信息时',
    content:policy,source:'bundled',invocation:{modelInvocable:true,userInvocable:true},provider:'node-one-lab'})
  if(typeof ctx.systemPrompt?.section==='function'){
    ctx.systemPrompt.section({name:'node-lab-answer',order:1,interpolate:false,text:()=>policy})
    return
  }
  if(typeof ctx.on!=='function')return
  ctx.on('agent/created',async ({agent}={})=>{
    if(typeof agent?.inject!=='function')return
    try{await agent.inject({content:[{type:'text',text:policy}],source:{kind:'node-one-lab'}})}
    catch{console.warn('node-one-lab: 回答约定注入失败，仍可调用 answer')}
  })
}

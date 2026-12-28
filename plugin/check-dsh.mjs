import * as plugin from './index.js'
export const {name,inject}=plugin
export async function apply(ctx,config){
  const tools=new Map(), skills=new Set()
  const wrap=(service,record)=>new Proxy(service,{
    get(target,key){
      if(key==='register')return item=>{const result=target.register(item);record(item);return result}
      const value=target[key]
      return typeof value==='function'?value.bind(target):value
    }
  })
  const wrapped={
    tools:wrap(ctx.tools,t=>tools.set(t.name,t)),
    skills:wrap(ctx.skills,s=>skills.add(s.name))
  }
  const result=plugin.apply(new Proxy(ctx,{get(target,key){
    if(Object.hasOwn(wrapped,key))return wrapped[key]
    const value=target[key]
    return typeof value==='function'?value.bind(target):value
  }}),config)
  result.catch(e=>{console.error(e.message); process.exitCode=1})
  const tool=tools.get('node_one_lab')
  const answer=await tool.execute({action:'answer',body:'ready'})
  const brief=await tool.execute({action:'brief',scope:'smoke'})
  if(!tools.has('node_one_status')||!tools.has('node_one_checkpoint')||
    !skills.has('node-lab-answer')||!skills.has('node-lab-evolve')||
    answer.answer!=='ready'||!brief.ok||brief.seq!==0)throw Error('Combined DSH probe failed')
  console.log('NODE_LAB_OK '+JSON.stringify({tools:tools.size,skills:[...skills]}))
  return result
}

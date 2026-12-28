import * as lab from './index.js'
export const {name,inject}=lab
export async function apply(ctx,config){
  let tool
  const skills=new Set()
  lab.apply({
    on:ctx.on.bind(ctx),
    tools:{register(t){ctx.tools.register(t);tool=t}},
    skills:{register(s){ctx.skills.register(s);skills.add(s.name)}}
  },config)
  const a=await tool.execute({action:'answer',body:'ready'})
  const b=await tool.execute({action:'brief',scope:'smoke'})
  if(tool.name!=='node_one_lab'||skills.size!==8||a.answer!=='ready'||!b.ok||b.seq!==0)
    throw Error('DSH registration or read-only probe failed')
  console.log('NODE_LAB_OK '+JSON.stringify([...skills]))
}

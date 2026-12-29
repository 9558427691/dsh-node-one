import {Context} from '@deepseek-ai/cordis'
import {ToolsService} from '@deepseek-ai/dsh-tools'
import {apply as registerNative} from '@deepseek-ai/dsh-tool-registry-native'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
export const name='node-one-host-check'
export const inject=['tools','skills','systemPrompt']
export async function apply(ctx,config) {
 const {root,entry,calls,selftest,...opts}=config
 const output=join(root,'report.json')
 try {

  const scope=new Context()
  scope.provide("systemPrompt",{tools(){}})
  const runtime=new ToolsService(scope)
  registerNative({tools:runtime})
  const tools=new Map(),skills=new Set()
  const wrap=(service,fn)=>new Proxy(service,{get(o,k){
   if(k==='register')return obj=>{const ret=o.register(obj);fn(obj);return ret}
   const v=o[k];return typeof v==='function'?v.bind(o):v
  }})
  const services={tools:wrap(ctx.tools,x=>tools.set(x.name,x)),skills:wrap(ctx.skills,x=>skills.add(x.name))}
  const result=await plugin.apply(new Proxy(ctx,{get(o,k){
   if(Object.hasOwn(services,k))return services[k]
   if(k==='get') return name=>name==='llm'?undefined:o.get(name)
   const v=o[k];return typeof v==='function'?v.bind(o):v
  }}),opts)
  for(const x of tools.values())runtime.register(x)
  const rows=[]
  async function call(method,args={}){
   const id='case-'+rows.length
   const raw=await runtime.execute({calls:[{type:'tool_call',id,name:'node_one_'+method,arguments:JSON.stringify(args)}],signal:new AbortController().signal})
   rows.push(raw)
   return raw
  }
  for(const [m,a] of calls)await call(m,a)
  writeFileSync(output,JSON.stringify({tools:tools.size,skills:skills.size,rows}))
  return result
 }catch(e){writeFileSync(output,JSON.stringify({error:String(e.stack||e)+' '+String(e.cause?.stack||'')}))}
}

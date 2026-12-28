import {registerAnswer} from './answer.js'
import {execute} from './learning/connect.js'
import {actions,fields,run} from './ledger.js'
import {skills} from './skills.js'
export const name='dsh-node-one-lab'
export const inject=['tools','skills']
const usage='node_one_lab 管理项目内的方法实验。answer(body,additions?) 筛选可选补充，只转述结果的 answer 字段。help + topic 查看操作字段；route(scope,situation) 初选路径；brief(scope,id?,body?) 汇总研究和复盘证据；inspect(id) 查单条；handoff 查交接。写操作带 id 和 actor。radar 发现缺口，harvest(actor) 自动选一项研究，study 查资料，experiment 冻结，replay 对照，field_check 监测。不会运行外部命令。'
export function apply(ctx,config={}){
  ctx.tools.register({
    name:'node_one_lab',description:usage,
    parameters:{type:'object',additionalProperties:false,required:['action'],properties:{
      action:{type:'string',enum:actions},...fields
    }},
    output:{schema:{type:'object',additionalProperties:true},render:(_,v)=>[{type:'text',text:JSON.stringify(v,null,2)}]},
    isConcurrencySafe:()=>false,timeoutMs:80000,
    execute:async a=>{try{return await execute(config,a)}catch(e){return {ok:false,error:e.message}}}
  })
  registerAnswer(ctx,config)
  for(const [id,description,content] of skills)ctx.skills.register({
    name:'node-lab-'+id,description,whenToUse:description,content:usage+'\n'+content,source:'bundled',
    invocation:{modelInvocable:true,userInvocable:true},provider:name
  })
}

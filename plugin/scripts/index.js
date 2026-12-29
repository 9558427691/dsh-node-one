import {registerAnswer} from './answer.js'
import {execute} from './learning/connect.js'
import {actions,fields,run} from './ledger.js'
import {skills} from './skills.js'
import {reads} from './help.js'
export const name='dsh-node-one-lab'
export const inject=['tools','skills']
const usage='node_one_lab 管理项目内的方法实验。answer(body,additions?) 筛选可选补充，只转述结果的 answer 字段。help + topic 查看操作字段；route(scope,situation?,stage?,nativeSufficient?,...) 按实际信号选择探索、工程或交付，searchOwner 只管搜索，默认一次后交回模型。owner 和 requirements 保留验收义务。search 和 historyRequested 按需传入；brief(scope,id?,body?) 汇总研究和复盘证据；inspect(id) 查单条；handoff 查交接。写操作带 id 和 actor。radar 发现缺口，harvest(actor) 自动选一项研究，study 查资料，experiment 冻结，replay 对照，field_check 监测。不会运行外部命令。'
const weekly='周反馈仅每七天询问一次。看到 weeklyFeedback.due 后选合适时机调用 weekly_decide(reviewId)，由用户本人选择。只按授权摘要提交 weekly_report。weekly_history 查看建议。'
export function apply(ctx,config={}){
  ctx.tools.register({
    name:'node_one_lab',description:usage+weekly,
    parameters:{type:'object',additionalProperties:false,required:['action'],properties:{
      action:{type:'string',enum:actions},...fields
    }},
    output:{schema:{type:'object',additionalProperties:true},render:(_,v)=>[{type:'text',text:JSON.stringify(v,null,2)}]},
    isConcurrencySafe:()=>false,timeoutMs:80000,
    execute:async (a,exec={})=>{
      try{
        let ask
        if(a.action==='weekly_decide'&&exec.agent){
          const service=ctx.get?.('userQuestions')
          if(typeof service?.ask==='function')ask=async question=>service.ask({questions:[question],agent:exec.agent,signal:exec.signal})
        }
        const result=await execute(config,a,ask)
        if(result.ok&&config.weeklyFeedback!==false&&!a.action.startsWith('weekly_')&&
          (!reads.includes(a.action)||['status','handoff','route'].includes(a.action))){
          // Prompt metadata must never turn a successful ledger write into a tool failure.
          try{
            const notice=run(config,{action:'weekly_check'})
            if(notice.due)return {...result,weeklyFeedback:notice}
          }catch{return {...result,weeklyFeedback:{due:false,status:'unavailable'}}}
        }
        return result
      }catch(e){return {ok:false,error:e.message}}
    }
  })
  registerAnswer(ctx,config)
  for(const [id,description,content] of skills)ctx.skills.register({
    name:'node-lab-'+id,description,whenToUse:description,content:usage+'\n'+content,source:'bundled',
    invocation:{modelInvocable:true,userInvocable:true},provider:name
  })
}

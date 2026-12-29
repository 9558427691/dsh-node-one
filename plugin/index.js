import {apply as applyEngine,name,inject} from './scripts/core/index.js'
import {initSelector,currentId,pickEngine,statusContext} from './selector.js'
export {name,inject,applyEngine}
const selector=initSelector()
export const Config=selector.Config
export async function apply(ctx,config={}){
 const {nodeOneRevision,...options}=config
 const selection=await pickEngine(selector.registry,nodeOneRevision,applyEngine)
 // This user-only skill belongs to the chooser, not the selected runtime.
 ctx.skills.register({name:'node-one-version',description:'切换节点一代版本（本人选择）',
  whenToUse:'仅用户主动选择历史版本时查看',
  content:'在 DSH 的「插件」→「节点一代 · 技能」勾选「切换版本」。由用户选择记录并确认。取消不改变版本。不要代用户切换或修改设置。',
  source:'bundled',provider:'dsh-node-one',invocation:{userInvocable:true,modelInvocable:false}})
 if(selector.registry&&ctx.fiber&&typeof ctx.on==='function'){
  const registry=selector.registry
  // Let the host unload the previous engine and its hooks before starting another.
  // Settings-only edits commit the stable volatile reference in place.
  // They never enter the ordinary internal/update waterfall.
  let restarting=false
  ctx.on('loader/volatile-update',paths=>{
   if(restarting||!paths.some(([key])=>key==='nodeOneRevision'))return
   const id=currentId(nodeOneRevision)??registry.catalog().active
   if(id===selection.id)return
   registry.target(id)
   restarting=true
   return ctx.fiber.restart().catch(error=>{
    restarting=false
    console.warn('[node-one] 切换失败，请重新加载插件',error.message)
   })
  })
  ctx.on('internal/update',(candidate,next)=>{
   const id=currentId(candidate.nodeOneRevision)??registry.catalog().active
   if(id===selection.id)return next()
   registry.target(id)
   return ctx.fiber.restart()
  })
  if(typeof ctx.inject==='function')ctx.inject(['settings'],scope=>{
   if(scope.settings?.configure)scope.effect(()=>scope.settings.configure({auto:false},ctx.fiber))
  })
 }
 const result=await selection.engine(statusContext(ctx,selection),options)
 if(selection.id){
  try{selector.registry.logSelection(selection.id)}
  catch(error){console.warn('[node-one] 无法记录版本选择',error.message)}
 }
 return result
}

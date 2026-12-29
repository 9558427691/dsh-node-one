export function need(condition,message){
  if(!condition) throw Error(message)
}
export function text(obj,key,max=4000){
  const v=obj[key]
  need(typeof v==='string' && v.trim().length>0 && v.length<=max,'请提供非空字段 '+key+'，最多 '+max+' 字符')
  return v.trim()
}
export function identifier(obj,key='id'){
  const v=text(obj,key,64)
  need(/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v),'编号仅使用英文字母、数字、点、短横线和下划线，以字母或数字开头')
  return v
}
export function stamp(s,a){
  return {actor:text(a,'actor',128),at:new Date().toISOString(),checkpoint:s.current.id,treeHash:s.current.treeHash}
}
export const stringFields=(descs)=>Object.fromEntries(Object.entries(descs).map(([k,description])=>[k,{type:'string',description}]))
export const oneOf=(...values)=>({type:'string',enum:values})
export function pick(a,k,schema){
  const v=text(a,k)
  need(schema[k].enum.includes(v),'无效 '+k+'，可选 '+schema[k].enum.join(', '))
  return v
}

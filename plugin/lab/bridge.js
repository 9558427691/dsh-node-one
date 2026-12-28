import {need,text,stringFields} from './common.js'
import {apply as evolve,catalog} from './evolution.js'
export const fields={
  ...stringFields({context:'本地与原项目的差异、需要重做的对照',label:'公开的来源别名，不写本地路径'}),
  packet:{type:'object',description:'skill_export 返回的 packet 对象。只把声明式技能带入本地候选',additionalProperties:true},
  partBytes:{type:'integer',minimum:1024,maximum:256000,description:'按清单原始文件字节做初分片，默认 48000'},
  focus:{type:'string',description:'优先显示的项目内相对路径前缀，仍列出其他范围'}
}
export function pack(state,a){
  const item=catalog(state).find(c=>c.id===text(a,'id'))
  need(item,'只能迁移已采纳版本')
  const {id,version,...card}=item
  return {packet:{format:'node-one-lab/card-1',label:text(a,'label',100),id,version,card},
    warning:'只含技能卡，需另行检查正文有无项目私有信息。原项目证据和通过状态不迁移。'}
}
export function receive(state,a,s){
  const p=a.packet
  need(p?.format==='node-one-lab/card-1'&&p.card&&Number.isSafeInteger(p.version)&&p.version>0,'卡片格式不符')
  const g=state.get(text(a,'gap'))
  need(g?.kind==='gap','先登记本地能力缺口')
  const {title,when,steps,output,avoid,retireWhen}=p.card
  const origin=[text(p,'label',100),text(p,'id',64)+'@'+p.version,text(p.card,'scope',400),text(a,'context',800)].join(' / ')
  evolve(state,{action:'skill_propose',id:a.id,actor:a.actor,gap:g.id,scope:g.scope,
    title,when,steps,output,avoid,retireWhen,origin},s)
}
export function plan(s,a){
  const {files,id,treeHash,skipped}=s.current
  need(!s.offline&&Array.isArray(files),'需要原检查点的文件清单')
  const limit=a.partBytes??48000
  need(Number.isInteger(limit)&&limit>=1024&&limit<=256000,'partBytes 范围 1024–256000')
  const focus=a.focus===undefined?'':text(a,'focus')
  const parts=[],separate=[]
  let part
  const rows=files.map(f=>({path:f.path,size:f.size})).sort((p,q)=>Number(q.path.startsWith(focus))-Number(p.path.startsWith(focus)))
  for(const entry of rows){
    const {path:p,size}=entry
    const reason=!Number.isSafeInteger(size)||size<0?'大小未知':
      !/\.(?:[cm]?[jt]sx?|py|vue|svelte|go|rs|java|css|html?|md|txt|json|ya?ml|sh|sql|toml|ini|xml|rb|kt|cs|cpp|c|h|php)$/i.test(p)?'资产或未知格式':
      size>limit?'需单独分段':null
    if(reason){separate.push({...entry,reason});continue}
    if(!part||part.bytes+size>limit||part.paths.length>=24){
      part={part:parts.length+1,bytes:0,paths:[]};parts.push(part)
    }
    part.paths.push(p);part.bytes+=size
  }
  return {checkpoint:id,treeHash,total:files.length,parts,separate,skipped:skipped??null,
    note:'仅提供分工清单，未读取内容。每份保留范围声明，逐一处理另列项和跳过项，最后合并跨模块影响。'}
}

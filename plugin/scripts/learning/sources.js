import fs from 'node:fs'
import {createHash} from 'node:crypto'
export const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export const themes={
 verification:/验收|证据|复验|验证|误判|误报|verification|verify|evidence|acceptance|false.?positive|用例|测试/i,
 comparison:/对照|比较|基线|重放|反事实|paired|benchmark|baseline|counterfactual|replay|a\/b|评测/i,
 holdout:/留出|保留任务|未见|canar(y|ies)|held.out|holdout|unseen/i,
 recovery:/回滚|退役|回退|rollback|roll back|restore/i,
 evolution:/学习|演进|技能|进化|evolv|evolution|self.improv|skill/i,
 reflection:/反思|复盘|元认知|metacog|reflection|lessons/i,
 coordination:/协作|委派|委任|角色|交接|并行|独立评审|handoff|delegat|multi.agent|reviewer/i
}
export const tags=t=>Object.keys(themes).filter(k=>themes[k].test(t))
export function facts(name,version,body){
 const lines=body.split(/\r?\n/)
 const hits=Object.fromEntries(Object.entries(themes).map(([k,re])=>[k,lines.findIndex(l=>re.test(l))+1]).filter(([,n])=>n))
 return {name,version,features:Object.keys(hits),lines:hits,documentHash:digest(body)}
}
const seeds=JSON.parse(fs.readFileSync(new URL('./seed.json',import.meta.url),'utf8'))
const registry='https://registry.npmjs.org/'
async function get(path){
 const response=await fetch(registry+path,{signal:AbortSignal.timeout(12000),redirect:'error'})
 if(!response.ok)throw Error('npm '+response.status)
 let total=0,parts=[]
 for await(const chunk of response.body){
   total+=chunk.length
   if(total>5000000)throw Error('npm response too large')
   parts.push(chunk)
 }
 return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
const valid=n=>typeof n==='string'&&/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]{0,180}$/i.test(n)
export function discover(gap,extra=[]){
 const needs=tags(gap.title+' '+gap.scope).slice(0,6)
 if(!needs.length)needs.push('verification')
 const pool=new Map([...seeds,...extra].map(x=>[x.name,x]))
 const ranked=[...pool.values()].map(x=>{
   const overlap=needs.filter(k=>x.features.includes(k))
   return {...x,overlap,rank:overlap.length*10+(x.documentHash?3:0)+Math.min(2,x.features.length*.2)}
 }).filter(x=>x.overlap.length&&x.name!=='dsh-node-one').sort((a,b)=>b.rank-a.rank||a.name.localeCompare(b.name))
 return {needs,total:pool.size,matched:ranked.length,shortlist:ranked.slice(0,10),
 note:'匹配只用于发现。lines 是 README 中关键词首次出现的行号。只有简介的项目不可直接进入实验。'}
}
// Network is opt-in. Never send a project title, source tree, prompt, or local ledger.
export async function lookup(gap){
 const pool=[],warnings=[]
 const {needs}=discover(gap)
 for(const word of needs.slice(0,2)){
  try{
   const list=await get('-/v1/search?size=60&text='+encodeURIComponent('keywords:dsh-plugin '+word))
   for(const {package:p} of list.objects)if(valid(p.name)&&!seeds.some(s=>s.name===p.name&&s.documentHash))
    pool.push({name:p.name,version:p.version,features:tags(p.name+' '+(p.description||''))})
  }catch(e){warnings.push(e.message)}
 }
 const selected=discover(gap,pool).shortlist.filter(x=>!x.documentHash).slice(0,3)
 for(const p of selected){
  try{
   const data=await get(encodeURIComponent(p.name))
   if(data.name!==p.name||!data.readme||data.readme.length<150)continue
   pool.push({...facts(p.name,data['dist-tags'].latest,data.readme),format:'npm-latest-readme'})
  }catch(e){warnings.push(e.message)}
 }
 return {pool,warnings}
}

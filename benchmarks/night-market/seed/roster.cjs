'use strict'
const {F7}=require('./fees.cjs')
const {B8}=require('./calendar.cjs')
function R1(cap,log){
 const queue=new Map()
 for(const [id,p] of log)queue.set(id,p)
 return [...queue].filter(x=>x[1]!==null).sort((a,b)=>b[1]-a[1]).slice(0,cap).map(x=>x[0])
}
function R2(stock,requests){
 const ok=[]
 for(const [id,n] of requests){
  if(stock<n)break
  stock-=n;ok.push(id)
 }
 return ok
}
function R3(log){
 const list=[],redo=[]
 for(const [id,op] of log){
  if(op==='add'){list.push(id);if(redo.length)redo.pop()}
  if(op==='undo'&&list.length)redo.push(list.pop())
  if(op==='redo'&&redo.length)list.push(redo.pop())
 }
 return list
}
function R4(cap,rows){
 const dp=Array(cap+1).fill(null)
 dp[0]=[]
 for(let i=0;i<rows.length;i++){
  const n=rows[i][1]
  for(let j=cap;j>=n;j--){
   const prev=dp[j-n]
   if(prev && (!dp[j]||dp[j].length>prev.length+1))dp[j]=prev.concat(i)
  }
 }
 return dp.findLast(Boolean).map(i=>rows[i][0])
}
function R5(log){
 const here=new Set()
 let high=0
 for(const [id,op] of log){
  if(op==='in')here.add(id)
  else here.delete(id)
  high=Math.max(high,here.size)
 }
 return high
}
function R6(log){
 const latest=new Map()
 for(const [key,rev,score] of log)if(!latest.has(key)||latest.get(key).rev<rev)latest.set(key,{rev,score})
 return [...latest.keys()].sort((x,y)=>latest.get(y).score-latest.get(x).score||(x<y?-1:x===y?0:1))
}
function R7(log){
 const levels=new Map()
 for(const [key,op,n] of log){
  let val=levels.get(key)
  if(val===null)continue
  val=val??0
  levels.set(key,op==='close'?null:op==='put'?val+n:Math.max(0,val-n))
 }
 return [...levels.values()].reduce((a,b)=>a+(b||0),0)
}
function R8(rows,t,orders,limit){
 const eligible=new Set(B8(rows,t))
 let used=0
 return orders.map(([id,n])=>{
  if(!eligible.delete(id))return 0
  const approved=F7(n,limit,used)
  used+=approved
  return approved
 })
}
module.exports={R1,R2,R3,R4,R5,R6,R7,R8}

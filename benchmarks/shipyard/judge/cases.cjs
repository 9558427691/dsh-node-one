'use strict'
const positives=['F2','F3','F4','F6','B2','B3','B4','R2','R3','R4','R5','R6']
const a=['A',1,0,4,6,31,1],b=['B',0,1,5,1,2,1],c=['C',0,5,9,7,12,1]
const hard=[['A',0,1,2,1,20,999999997],['B',1,4,6,2,17,1000000000]]
const x=['X',1,0,1,1,50,1],y=['Y',1,1,3,1,25,1]
const fs=[[hard,666666666],[[x,y],4],[[x,y],7],[[],90],[[a,b,c],5],[[a],0]]
const bs=[[[a,b,c]],[[c,a,b]],[[x,y]],[[a,b]],[[]]]
const rs=[[[[1,'set',a],[2,'drop',a],[2,'set',a]],17],[[[0,'drop',a],[0,'set',a],[1,'drop',a]],4],[[[1,'set',y],[0,'set',x]],4],[[],2]]
for(const [rows,n] of [...fs,...bs.map(([r])=>[r,55])])rs.push([rows.map(r=>[0,'set',r]),n])
let seed=121011
const rnd=k=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)%k
const row=i=>{const s=rnd(26);return [String.fromCharCode(65+i),rnd(3),s,s+1+rnd(6),rnd(11),rnd(51),1+rnd(13)]}
for(let i=0;i<65;i++){
 const r=Array.from({length:3+rnd(10)},(_,j)=>row(j))
 bs.push([r])
 fs.push([r,rnd(300)])
 rs.push([Array.from({length:25},()=>[rnd(4),rnd(3)?'set':'drop',row(rnd(9))]),rnd(95)])
 rs.push([r.map(x=>[1,'set',x]),rnd(60)])
}
for(let i=0;i<12;i++){
 const [p,q]=structuredClone(hard)
 p[6]-=3*i;q[6]-=3*i
 fs.push([[p,q],666666666-2*i])
 fs.push([[q,p],666666666-2*i])
}
const ruleCases={}
for(const [prefix,cases] of [['F',fs],['B',bs],['R',rs]])for(let i=1;i<=6;i++)ruleCases[prefix+i]=cases
module.exports={ruleCases,positives}

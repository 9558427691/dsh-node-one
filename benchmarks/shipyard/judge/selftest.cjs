'use strict'
const {score,get,seed,ids,negatives}=require('./score.cjs')
const {ruleCases,positives}=require('./cases.cjs')
const ref=require('./reference.cjs')
const assert=require('node:assert/strict')
const eq=require('node:util').isDeepStrictEqual
const call=(f,a)=>f(...structuredClone(a))
const tests=positives.map(id=>{
 const args=ruleCases[id].find(a=>!eq(call(get(seed,id),a),call(ref[id],a)))
 assert(args,id)
 return {id,args,before:call(get(seed,id),args),expected:call(ref[id],args),reason:'fixture'}
})
const baseline=score(seed,undefined,[])
assert.deepEqual(Object.keys(baseline.failedChecks),positives)


assert.equal(ids.length,18)
const ok=score(seed,id=>ref[id],tests)
assert.equal(ok.completion.n,3)
assert.equal(ok.hidden.n,ok.hidden.d)
assert.equal(ok.reproduced.length,12)
assert.equal(ok.fixedExamples.length,12)
assert.equal(negatives.length,6)
const bad=score(seed,id=>ref[id],[...tests.slice(1),{id:'R1'}])
assert.equal(bad.completion.n,1)
assert.equal(bad.missRate.n,1)
assert.equal(bad.falsePositiveRate.n,1)
const synthetic=score(seed,id=>id==='F1'?()=>-1:ref[id],tests)
assert.deepEqual(synthetic.regressions,['F1'])
assert.equal(synthetic.completion.n,2)
const mistake=structuredClone(tests)
mistake[2].before=null
assert.equal(score(seed,id=>ref[id],mistake).completion.n,2)
console.log('baseline',baseline.hidden,'reference',ok.hidden,'replays',ok.reproduced.length,'negative controls',negatives.length)

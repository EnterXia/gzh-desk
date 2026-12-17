import test from 'node:test'
import assert from 'node:assert/strict'
import { rankHistory,eventSignals } from '../src/modules/topics/rank-history.js'

const hour=3600000
const now=Date.UTC(2026,11,15)
function history(ranks,{gap=1,failed=false,age=0}={}) {
  const samples=ranks.map((rank,i)=>({
    at:now-((ranks.length-1-i)*gap+age)*hour,
    points:rank==null?{}:{key:{rank}},
  }))
  return rankHistory(samples,'key',{rank:ranks.at(-1),firstSeen:samples[0].at,debut:true},now,failed)
}

test('快速上升按三小时内连续在榜的最大升幅计算',()=>{
  assert.equal(history([30,12,9,8,7]).rise,5)
  assert.equal(history([12,8]).rise,0)
  assert.equal(history([20,null,4]).rise,0)
  assert.equal(history([20,4],{gap:3}).rise,0)
  assert.equal(history([20,4],{failed:true}).rise,0)
  assert.equal(history([20,4],{age:3}).rise,0)
})

test('持续热门需要至少六小时的前十记录，不跨掉榜和长缺口',()=>{
  assert.ok(history([10,8,7,6,2,1,4]).sustained)
  assert.ok(history([10,7,3,1],{gap:2}).sustained)
  assert.equal(history([10,7,3,1],{gap:3}).sustained,false)
  assert.equal(history([1,1,1,1,1,1]).sustained,false)
  assert.equal(history([1,1,1,11,1,1,1]).sustained,false)
  assert.equal(history([1,1,1,null,1,1,1]).sustained,false)
})

test('多平台共振只统计最近一小时的成功来源，新平台收录旧事件不重复标新',()=>{
  const entries=[history([8,1]),history([1],{age:1}),history([2],{age:1.1}),history([4],{failed:true})]
  const result=eventSignals({entries,firstSeen:now-72*hour},now)
  assert.equal(result.simultaneous,2)
  assert.equal(result.rise,7)
  assert.equal(result.debut,false)
})

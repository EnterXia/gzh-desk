import test from 'node:test'
import assert from 'node:assert/strict'
import { writingFlow } from '../client/writing-flow.js'

const done = {started:1,ended:2,round:0}
test('检索无结果与研究中断分开，保留可跳转的失败调用', () => {
  const research = { started:3, failure:'未知编号' }
  const [lane] = writingFlow({phase:'error',mode:'standard',steps:{
    chief:done,web:{...done,response:{sources:[]}},research,
  }})
  assert.deepEqual(lane.nodes.slice(0,4).map(node=>node.state), ['done','empty','failed','waiting'])
  assert.equal(lane.nodes[2].row,research)
  assert.deepEqual(lane.nodes.filter(node=>node.parallel).map(node=>node.key),['fact','voice'])
})

test('按版本区分修订和复审，重试成功后不再显示过期失败', () => {
  const [first,next] = writingFlow({round:1,phase:'running',mode:'deep',steps:{
    fact:{started:5,round:1,versions:[done,{started:4,round:1,failure:'超时'}]},
    revise:{...done,round:1,started:3},
  }})
  assert.equal(first.nodes[0].row.started,1)
  assert.deepEqual(next.nodes.slice(0,2).map(n=>[n.key,n.state]),[['revise','done'],['fact','live']])
  assert.equal(next.nodes[1].row.started,5)
})

test('快速模式确认停在起草前，补跑定稿不虚构前置步骤', () => {
  const [quick] = writingFlow({mode:'quick',phase:'paused',checkpoint:'outline',steps:{outline:done}})
  assert.deepEqual(quick.nodes.map(n=>n.key),['outline','confirm','draft','review','finalize','gate','reader'])
  const [finish] = writingFlow({phase:'running',finishOnly:true,steps:{}})
  assert.deepEqual(finish.nodes.map(n=>n.key),['finalize','gate','reader'])
})

test('区分宿主请求失败、未启用、空结果和取得资料', () => {
  const status = response => writingFlow({phase:'done',steps:{web:{...done,response}}})[0].nodes[0].state
  assert.equal(status({sources:[],warning:'DeepSeek search request failed: TypeError: fetch failed'}),'searchError')
  assert.equal(status({sources:[],warning:'设置中未开启联网检索'}),'unavailable')
  assert.equal(status({sources:[]}), 'empty')
  assert.equal(status({sources:[{title:'新闻'}]}),'done')
})

test('新流程只在主线上展示方案、正文、风格和定稿，事实顾问独立于进度',()=>{
  for(const mode of ['quick','standard','deep']) {
    const [lane]=writingFlow({planFirst:true,leader:true,mode,phase:'running',steps:{chief:done}})
    assert.deepEqual(lane.nodes.map(n=>n.key),['chief','outline','draft','voice','finalize','gate','reader'])
    const [saved]=writingFlow({planFirst:true,mode,phase:'done',steps:{reader:done,fact:{...done,advisory:true}}})
    assert.deepEqual(saved.nodes.map(n=>n.key),['reader'])
  }
})

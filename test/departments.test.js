import test from 'node:test'
import assert from 'node:assert/strict'
import { groupDesks, departmentMode } from '../client/departments.js'
import { teamFor } from '../client/pipeline.js'

for (const mode of ['quick','standard','deep']) {
  test(mode+' 每个步骤只归一个角色，阿 Q 负责调度',()=>{
    const desks = teamFor(mode,{code:{}})
    for (const key of ['web']) {
      if (!desks.some(([id])=>id===key)) desks.push([key])
    }
    const groups = groupDesks(desks)
    assert.equal(groups.length,5)
    assert.deepEqual(groups.map(row=>row.name),['研究员','写手','风格编辑','定稿编辑','事实顾问'])
    assert.deepEqual(groups[1].members.map(([key])=>key),['outline','draft','revise'])
    assert.deepEqual(groups[3].members.map(([key])=>key),['finalize','gate','reader'])
    assert.deepEqual(groups[0].members.map(([key])=>key),['web','research'])
    assert.ok(groups.every(({members})=>members.length>=1 && members.length<=3))
    assert.deepEqual(groups.flatMap(g=>g.members.map(([id])=>id)).sort(), desks.map(([id])=>id).sort())
  })
}

test('负责人的状态随实际任务更新，包含并行审稿、暂停和独立检索',()=>{
  const members = [['fact'],['voice']]
  const steps = {fact:{ended:1}, voice:{started:1}}
  assert.equal(departmentMode(members,steps,'running'),'live')
  assert.equal(departmentMode(members,steps,'stopped'),'halt')
  steps.voice.ended = 2
  assert.equal(departmentMode(members,steps,'running'),'done')
  assert.equal(departmentMode([['web']],{},undefined,'web'),'live')
  assert.equal(departmentMode(members,{},'running','web'),'wait')
})

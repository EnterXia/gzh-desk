import test from 'node:test'
import assert from 'node:assert/strict'
import { groupDesks, departmentMode } from '../client/departments.js'
import { teamFor } from '../client/pipeline.js'

for (const mode of ['quick','standard','deep']) {
  test(mode+' 每个工位只属于一个部门，最多五位成员加阿 Q',()=>{
    const desks = teamFor(mode,{code:{},research:{}})
    for (const key of ['hunter','web','articles','schedule','dna']) {
      if (!desks.some(([id])=>id===key)) desks.push([key])
    }
    const groups = groupDesks(desks)
    assert.equal(groups.length,4)
    assert.ok(groups.every(({members})=>members.length>=2 && members.length<=5))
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

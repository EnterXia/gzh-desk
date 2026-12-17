import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, getAgent, editorialJobs, prepareJob } from '../src/agents/registry.js'
import { roleCatalog, skills, finalSteps } from '../shared/editorial/roles.js'
import { writingAttachments } from '../shared/attachments.js'
import { teamFor } from '../client/pipeline.js'

test('注册时拒绝重复、缺少校验函数和未声明的角色', () => {
  const reader = getAgent('reader')
  assert.throws(() => createRegistry([reader, reader]), /重复注册/)
  assert.throws(() => createRegistry([{ ...reader, validate: null }]), /定义不完整/)
  assert.throws(() => createRegistry([{ ...reader, id: 'unknown' }]), /公共元数据/)
  assert.equal(getAgent('constructor'), undefined)
  for (const task of editorialJobs) assert.ok(roleCatalog[task].name)
})

test('盲审和代码校对只取授权字段，默认不注入附件、热点和风格', async () => {
  const body = { title: '标题', draft: '正文', direction: '内部要求', review: '意见', evidence: '资料' }
  const article = { body: '原稿', topic: { title: '热点' } }
  for (const task of ['reader', 'code']) {
    const result = await prepareJob(task, body, article, {})
    assert.deepEqual(JSON.parse(result.user), task === 'reader' ? { 标题: '标题', 正文: '正文' } : { 待核稿: '正文' })
    assert.equal(getAgent(task).topic, undefined)
    assert.equal(getAgent(task).focus, undefined)
    assert.deepEqual(writingAttachments(task, [{ text: '附件' }]), {})
  }
})

test('工作流中的工位均有图标与说明，定稿阶段顺序一致', () => {
  for (const mode of ['standard', 'quick', 'deep']) {
    const ids = teamFor(mode, { code: {}, web: {}, review: {} }).map(([id]) => id)
    for (const id of ids) assert.ok(skills[id]?.length && roleCatalog[id].description)
    assert.deepEqual(ids.filter(id => finalSteps.includes(id)), finalSteps)
  }
})

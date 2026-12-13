import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSeed } from '../src/seed.js'
import { applyOps, opLabel } from '../src/ops.js'

test('创建、更新、排期、发布与删除文章', () => {
  const state = buildSeed()
  const before = state.articles.length
  const [created] = applyOps(state, [{ type: 'article.add', article: { title: '测试文章', status: 'drafting', tags: ['测试'] } }])
  assert.equal(state.articles.length, before + 1)
  assert.equal(created.article.title, '测试文章')
  const id = created.id

  applyOps(state, [{ type: 'article.update', id, patch: { title: '改过的标题', body: '正文' } }])
  assert.equal(state.articles.find(row => row.id === id).title, '改过的标题')

  applyOps(state, [{ type: 'article.schedule', id, at: '2026-12-20T12:00:00.000Z' }])
  assert.equal(state.articles.find(row => row.id === id).status, 'scheduled')
  assert.equal(state.articles.find(row => row.id === id).scheduledAt, '2026-12-20T12:00:00.000Z')

  applyOps(state, [{ type: 'article.publish', id }])
  assert.equal(state.articles.find(row => row.id === id).status, 'published')

  applyOps(state, [{ type: 'article.delete', id }])
  assert.equal(state.articles.some(row => row.id === id), false)
})

test('选题转文章并标记已用', () => {
  const state = buildSeed()
  const idea = state.ideas.find(row => row.status !== 'used')
  const [receipt] = applyOps(state, [{ type: 'idea.toArticle', id: idea.id }])
  assert.equal(receipt.article.status, 'drafting')
  assert.equal(state.ideas.find(row => row.id === idea.id).status, 'used')
  assert.equal(state.articles[0].title, idea.title)
})

test('选题带上热搜词，转文章时丢掉它', () => {
  const state = buildSeed()
  const [receipt] = applyOps(state, [{
    type: 'idea.add',
    idea: { title: '早八人的早餐', hot: '  早八人  ', angle: '从时间成本写', heat: 4, keywords: ['早餐'] },
  }])
  assert.equal(receipt.idea.hot, '早八人')
  applyOps(state, [{ type: 'idea.update', id: receipt.id, patch: { hot: 'x'.repeat(60) } }])
  assert.equal(state.ideas.find(row => row.id === receipt.id).hot.length, 24)
  applyOps(state, [{ type: 'idea.update', id: receipt.id, patch: { hot: '通勤' } }])
  const [toArticle] = applyOps(state, [{ type: 'idea.toArticle', id: receipt.id }])
  assert.equal(toArticle.article.title, '早八人的早餐')
  assert.equal(toArticle.article.hot, undefined)
  // 没给热搜词就是空串，不是 undefined，前端不用判空
  const [plain] = applyOps(state, [{ type: 'idea.add', idea: { title: '没有热搜词' } }])
  assert.equal(plain.idea.hot, '')
})

test('非法操作不写入并抛错', () => {
  const state = buildSeed()
  const before = JSON.stringify(state)
  assert.throws(() => applyOps(state, [{ type: 'article.update', id: 'missing', patch: {} }]), /文章不存在/)
  assert.throws(() => applyOps(state, [{ type: 'nope' }]), /未知操作/)
  assert.equal(JSON.stringify(state), before)
  assert.equal(opLabel([{ type: 'article.add' }]), '新建文章')
})

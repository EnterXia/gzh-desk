import test from 'node:test'
import assert from 'node:assert/strict'
import { createSaveQueue } from '../client/features/writing/save-queue.js'
import { applyOps, makeArticle } from '../src/ops.js'
import { blankDraft, editBlankDraft } from '../client/blank-draft.js'

test('同一稿件合并重复保存，正文和元数据按回执版本串行写入', async () => {
  const state = { articles: [makeArticle({ title: '示例', id: 'a' }, {}, 'v0')] }
  const calls = []
  const queue = createSaveQueue('v0', async (patch, expectedUpdatedAt, label) => {
    calls.push([expectedUpdatedAt, label])
    await Promise.resolve()
    return applyOps(state, [{ type: 'article.update', id: 'a', patch, expectedUpdatedAt }], 'v' + calls.length)
  })
  const first = queue.save({ body: '正文' }, '自动保存')
  assert.equal(queue.save({ body: '正文' }, '立即保存'), first)
  const cover = queue.save({ cover: 'cover.jpg' }, '更换封面')
  const next = queue.save({ body: '第二版' }, '继续编辑')
  queue.sync('过期渲染')
  await Promise.all([first, cover, next])
  assert.deepEqual(calls, [['v0', '自动保存'], ['v1', '更换封面'], ['v2', '继续编辑']])
  assert.equal(state.articles[0].body, '第二版')
  assert.equal(state.articles[0].cover, 'cover.jpg')
  assert.equal(queue.pending, 0)
})

test('网络失败不推进版本，外部修改触发冲突，刷新后可重试', async () => {
  const state = { articles: [makeArticle({ title: '示例', id: 'a', body: '外部稿件' }, {}, 'v2')] }
  let failed = false
  const queue = createSaveQueue('v1', async (patch, expectedUpdatedAt) => {
    if (!failed) {
      failed = true
      throw Error('断网')
    }
    return applyOps(state, [{ type: 'article.update', id: 'a', patch, expectedUpdatedAt }], 'v3')
  })
  const patch = { body: '本地稿件' }
  await assert.rejects(queue.save(patch), /断网/)
  await assert.rejects(queue.save(patch), /文章已修改/)
  assert.equal(state.articles[0].body, '外部稿件')
  queue.sync('v2')
  await queue.save(patch)
  assert.equal(state.articles[0].body, '本地稿件')
})

test('临时稿先改栏目再首次落盘，后续保存使用创建回执', async () => {
  let draft = blankDraft({})
  const id = draft.id
  const state = { articles: [], profile: {} }
  const queue = createSaveQueue(draft.updatedAt, async (patch, expectedUpdatedAt) => {
    const ops = [{ type: 'article.update', id, patch, expectedUpdatedAt }]
    if (!draft) return applyOps(state, ops, 'v2')
    const result = editBlankDraft(draft, ops)
    draft = result.draft
    return draft ? [] : applyOps(state, result.ops, 'v1')
  })
  await Promise.all([queue.save({ column: '开发' }), queue.save({ body: '正文' }), queue.save({ body: '修改后' })])
  assert.equal(state.articles.length, 1)
  assert.equal(state.articles[0].column, '开发')
  assert.equal(state.articles[0].body, '修改后')
})

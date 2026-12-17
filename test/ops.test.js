import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSeed, migrateState } from '../src/seed.js'
import { applyOps, opLabel } from '../src/ops.js'

test('创建、更新、发布与删除文章', () => {
  const state = buildSeed()
  const before = state.articles.length
  const [created] = applyOps(state, [{ type: 'article.add', article: { title: '测试文章', status: 'drafting', tags: ['测试'] } }])
  assert.equal(state.articles.length, before + 1)
  assert.equal(created.article.title, '测试文章')
  const id = created.id

  applyOps(state, [{ type: 'article.update', id, patch: { title: '改过的标题', body: '正文' } }])
  assert.equal(state.articles.find(row => row.id === id).title, '改过的标题')

  applyOps(state, [{ type: 'article.publish', id }])
  assert.equal(state.articles.find(row => row.id === id).status, 'published')

  applyOps(state, [{ type: 'article.delete', id }])
  assert.equal(state.articles.some(row => row.id === id), false)
})

test('选题转文章并标记写作中', () => {
  const state = buildSeed()
  const idea = state.ideas.find(row => row.status !== 'used')
  const [receipt] = applyOps(state, [{ type: 'idea.toArticle', id: idea.id }])
  assert.equal(receipt.article.status, 'drafting')
  assert.equal(state.ideas.find(row => row.id === idea.id).status, 'writing')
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

test('开始创作是一步：记下选题、建好草稿、把文章 id 交回来', () => {
  const state = buildSeed()
  const ideasBefore = state.ideas.length
  const articlesBefore = state.articles.length
  const [receipt] = applyOps(state, [{
    type: 'idea.begin',
    idea: {
      title: 'AI 宠物视频月入 10 万，能抄的是哪一段',
      hot: 'AI 宠物视频',
      angle: '从成本结构讲清楚哪一段能抄',
      audience: '内容创作者、想做 AI 副业的人',
      keywords: ['AI', '短视频'],
      heat: 4,
      source: '头条热榜',
      why: '今天头条热榜第 5，是最能刺激独立创作者的那类题。',
    },
  }])

  assert.equal(receipt.type, 'idea.begin')
  assert.equal(state.ideas.length, ideasBefore + 1)
  assert.equal(state.articles.length, articlesBefore + 1)

  // 选题与稿件关联，正文完成前保持写作中
  const idea = state.ideas[0]
  assert.equal(idea.status, 'writing')
  assert.equal(idea.articleId,receipt.id)
  assert.equal(idea.hot, 'AI 宠物视频')
  assert.equal(idea.heat, 4)
  assert.equal(idea.source, '头条热榜')
  assert.equal(receipt.idea.id, idea.id)

  // 拿到的这个 id 就是刚建好的草稿，页面靠它直接跳去写
  const article = state.articles[0]
  assert.equal(receipt.id, article.id)
  assert.equal(article.title, 'AI 宠物视频月入 10 万，能抄的是哪一段')
  assert.equal(article.status, 'drafting')
  assert.equal(article.digest, '从成本结构讲清楚哪一段能抄')
  assert.deepEqual(article.tags, ['AI', '短视频'])
  assert.equal(receipt.article.id, article.id)
})

test('开始创作没有标题就报错，不留半成品', () => {
  const state = buildSeed()
  const ideasBefore = state.ideas.length
  const articlesBefore = state.articles.length
  assert.throws(() => applyOps(state, [{ type: 'idea.begin', idea: { title: '   ' } }]), /选题标题不能为空/)
  assert.equal(state.ideas.length, ideasBefore)
  assert.equal(state.articles.length, articlesBefore)
})

test('opLabel 把开始创作说成人话', () => {
  assert.equal(opLabel([{ type: 'idea.begin' }]), '开始创作')
})

test('助手结果存在文章上，重新打开还能看到，不清也不动 updatedAt', () => {
  const state = buildSeed()
  const [{ article }] = applyOps(state, [{ type: 'article.add', article: { title: '助手结果落在哪', status: 'drafting' } }])
  const id = article.id
  const updatedAt = state.articles.find(row => row.id === id).updatedAt

  applyOps(state, [{
    type: 'article.assist',
    id,
    task: 'outline',
    entry: { engine: 'model', model: 'claude-opus-5-5', data: { thesis: '先拆成本', structure: [{ heading: '一、先说钱' }] } },
  }])
  const row = state.articles.find(item => item.id === id)
  assert.equal(row.assist.outline.data.thesis, '先拆成本')
  assert.equal(row.assist.outline.engine, 'model')
  assert.equal(row.assist.outline.model, 'claude-opus-5-5')
  assert.ok(row.assist.outline.at, '要记下生成时间，界面靠它显示「几分钟前生成」')
  assert.equal(row.updatedAt, updatedAt, '只是存建议，不该把正文改成「刚编辑过」')

  // 第二次生成覆盖同一格，其他格子不受影响
  applyOps(state, [{ type: 'article.assist', id, task: 'title', entry: { engine: 'local', warning: '模型没有返回 JSON', data: { titles: ['标题 A'] } } }])
  applyOps(state, [{ type: 'article.assist', id, task: 'outline', entry: { engine: 'model', data: { thesis: '换个说法' } } }])
  const next = state.articles.find(item => item.id === id)
  assert.equal(next.assist.outline.data.thesis, '换个说法')
  assert.deepEqual(next.assist.title.data.titles, ['标题 A'])
  assert.equal(next.assist.title.engine, 'local')

  // 清除只删一格
  applyOps(state, [{ type: 'article.assist', id, task: 'outline', entry: null }])
  const cleared = state.articles.find(item => item.id === id)
  assert.equal(cleared.assist.outline, undefined)
  assert.ok(cleared.assist.title)
})

test('助手结果有大小上限，坏数据进不来', () => {
  const state = buildSeed()
  const [{ article }] = applyOps(state, [{ type: 'article.add', article: { title: '上限', status: 'drafting' } }])
  const id = article.id
  // 空内容等于清除，不写进 state
  applyOps(state, [{ type: 'article.assist', id, task: 'digest', entry: { data: null, text: '   ' } }])
  assert.equal(state.articles.find(row => row.id === id).assist.digest, undefined)
  // 超大的结构化结果丢掉 data，草稿只留前 60000 字
  const huge = { blob: 'x'.repeat(30_000) }
  applyOps(state, [{ type: 'article.assist', id, task: 'outline', entry: { data: huge } }])
  assert.equal(state.articles.find(row => row.id === id).assist.outline.data, null)
  applyOps(state, [{ type: 'article.assist', id, task: 'draft', entry: { text: 'y'.repeat(70_000) } }])
  assert.equal(state.articles.find(row => row.id === id).assist.draft.text.length, 60_000)
  assert.throws(() => applyOps(state, [{ type: 'article.assist', id, task: 'polish', entry: { text: '正文' } }]), /不支持的助手任务/)
})

test('旧数据里的已排期文章迁移为待发布', () => {
  const state = buildSeed()
  state.articles.push({ id: 'art_old', title: '旧稿', status: 'scheduled', scheduledAt: '2026-12-20T12:00:00.000Z' })
  const migrated = migrateState(state)
  const article = migrated.articles.find(row => row.id === 'art_old')
  assert.equal(article.status, 'ready')
  assert.equal('scheduledAt' in article, false)
})

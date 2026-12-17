import test from 'node:test'
import assert from 'node:assert/strict'

const { DIRECTIONS, HOT_SOURCES, directionOf, directionLabel, normalizeDirection, hotQueries, keywordQueries } = await import('../src/directions.js')

test('方向表固定：id 唯一，第一个是综合，养生和 AI 都在里面', () => {
  assert.equal(new Set(DIRECTIONS.map(row => row.id)).size, DIRECTIONS.length)
  assert.equal(DIRECTIONS[0].id, 'general')
  const labels = DIRECTIONS.map(row => row.label)
  assert.ok(labels.includes('AI 与科技'))
  assert.ok(labels.includes('健康养生'))
  assert.ok(labels.includes('自定义'))
  for (const row of DIRECTIONS) {
    assert.ok(row.label.length <= 8, `${row.id} 的标签太长，页面上一排放不下`)
    assert.ok(row.hint.length > 0)
  }
})

test('认不出来的方向退回综合，不抛错', () => {
  assert.equal(normalizeDirection('health'), 'health')
  assert.equal(normalizeDirection('nope'), 'general')
  assert.equal(normalizeDirection(undefined), 'general')
  assert.equal(normalizeDirection(42), 'general')
  assert.equal(directionOf('nope').id, 'general')
  assert.equal(directionOf('custom').id, 'custom')
  assert.equal(directionLabel('ai'), 'AI 与科技')
})

test('综合方向直接搜三张热榜', () => {
  assert.deepEqual(hotQueries({ directionId: 'general' }), [
    '百度热搜榜 今天',
    '头条热榜 今天',
    '抖音热榜 今天',
  ])
  assert.equal(HOT_SOURCES.length, 3)
})

test('有主线的方向把词分给不同榜单，避免三条查询撞在一张榜上', () => {
  assert.deepEqual(hotQueries({ directionId: 'health' }), [
    '百度热搜榜 养生 今天',
    '头条热榜 健康 今天',
  ])
  assert.deepEqual(hotQueries({ directionId: 'ai' }), [
    '百度热搜榜 AI 今天',
    '头条热榜 大模型 今天',
    '抖音热榜 人工智能 今天',
  ])
})

test('自定义方向读设置里的关注词，没填就退回热榜', () => {
  assert.deepEqual(hotQueries({ directionId: 'custom', keywords: '咖啡、露营、宠物' }), [
    '百度热搜榜 咖啡 今天',
    '头条热榜 露营 今天',
    '抖音热榜 宠物 今天',
  ])
  assert.deepEqual(hotQueries({ directionId: 'custom', keywords: '   ' }), [
    '百度热搜榜 今天',
    '头条热榜 今天',
    '抖音热榜 今天',
  ])
  // 自定义词最多三条，多了也不加检索成本
  assert.equal(hotQueries({ directionId: 'custom', keywords: 'a,b,c,d,e' }).length, 3)
})

test('limit 夹在 0..热榜数之间，未知输入不炸', () => {
  assert.deepEqual(hotQueries({ directionId: 'ai', limit: 0 }), [])
  assert.equal(hotQueries({ directionId: 'ai', limit: 99 }).length, 3)
  assert.deepEqual(hotQueries(), ['百度热搜榜 今天', '头条热榜 今天', '抖音热榜 今天'])
  assert.equal(hotQueries({ directionId: 'ai', limit: 'x' }).length, 3)
})

test('推荐方向隐藏自定义，旧设置在推荐页回到综合热榜', async () => {
  const { recommendationDirections, recommendationDirection } = await import('../client/recommendation-directions.js')
  assert.ok(!recommendationDirections.some(row => row.id === 'custom'))
  assert.equal(recommendationDirection('custom'), 'general')
  assert.equal(recommendationDirection('ai'), 'ai')
  assert.equal(normalizeDirection('custom'), 'custom')
})

test('关注词盖过方向自带的词：填了 Claude Code，两条检索都绕着它', () => {
  assert.deepEqual(hotQueries({ directionId: 'ai', keywords: 'Claude Code、Agent' }), [
    '百度热搜榜 Claude Code 今天',
    '头条热榜 Agent 今天',
    '抖音热榜 AI 今天',
  ])
  // 关注词只有一个，剩下的名额用方向自带的词补
  assert.deepEqual(hotQueries({ directionId: 'ai', keywords: 'Sora' }), [
    '百度热搜榜 Sora 今天',
    '头条热榜 AI 今天',
    '抖音热榜 大模型 今天',
  ])
  // 综合方向本来没词，填了就全用关注词
  assert.deepEqual(hotQueries({ directionId: 'general', keywords: '咖啡' }), ['百度热搜榜 咖啡 今天'])
})

test('关键词展开成多条检索词，planner 挂了也有得搜', () => {
  const out = keywordQueries('Claude Code、Agent')
  assert.equal(out.length, 4)
  assert.ok(out.some(q => q.startsWith('Claude Code') && q.includes('最新')))
  assert.ok(out.some(q => q.startsWith('Agent') && q.includes('官方')))
  assert.deepEqual(keywordQueries(''), [])
  assert.deepEqual(keywordQueries('   '), [])
  assert.deepEqual(keywordQueries(undefined), [])
})

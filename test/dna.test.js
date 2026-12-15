import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeArticle, aggregateAnalyses, buildLocalLayers, qualityOf, localWritingLayer, stripMarkdown } from '../src/dna-stats.js'

const sources = [
  { id: 'a', title: '把 AI 当实习生', date: '2026-01-02', text: '我一直觉得，工具不是答案。它更像一个需要交代清楚的实习生。\n\n先把问题写下来，再决定要不要问。' },
  { id: 'b', title: '信息差正在变成做过', date: '2026-02-03', text: '真正的信息差，不是知道，而是做过。\n\n我用了三个月，才学会不把 AI 当搜索引擎。' },
  { id: 'c', title: '一人公司需要日更吗', date: '2026-03-04', text: '日更不是万能药。内容库存、选题密度和业务阶段，决定了你该不该日更。\n\n先活下来，再谈频率。' },
]

test('单篇分析输出句长、小标题和关键词', () => {
  const row = analyzeArticle(sources[0])
  assert.equal(row.title, '把 AI 当实习生')
  assert.ok(row.words > 10)
  assert.ok(row.sentences >= 2)
  assert.ok(row.avgSentence > 0)
  assert.ok(Array.isArray(row.topWords))
  assert.ok(row.topWords.length > 0)
})

test('汇总与本地六层可用', () => {
  const analyses = sources.map(analyzeArticle)
  const agg = aggregateAnalyses(analyses)
  assert.equal(agg.articles, 3)
  assert.ok(agg.totalWords > 40)
  const layers = buildLocalLayers(sources, analyses, agg)
  for (const key of ['l1', 'l2', 'l3', 'l4', 'l5', 'l6']) {
    assert.ok(layers[key].length > 0, `${key} 应有本地回退文档`)
  }
  const writing = localWritingLayer(layers, agg)
  assert.match(writing, /写作总纲/)
  const quality = qualityOf({ sources, analyses, agg, layers, writing })
  assert.ok(quality.checks.length >= 5)
  const wrapped = Object.fromEntries(Object.entries(layers).map(([key, markdown]) => [key, { markdown, engine: 'local' }]))
  assert.doesNotThrow(() => qualityOf({ sources, analyses, agg, layers: wrapped, writing }))
})

test('stripMarkdown 清理常见记号', () => {
  assert.equal(stripMarkdown('## 标题\n**重点** [链接](https://a.com)').replace(/\s+/g, ' '), '标题 重点 链接')
})

test('老档案展示和导出使用新名称，保留原记录', async () => {
  const { dnaDocument } = await import('../src/export.js')
  const { styleText } = await import('../shared/style-text.js')
  const old = { name:'山窗札记 · 写作 DNA', layers:{ writing:{ markdown:'# Writing-DNA\n写作DNA · 语言 DNA' } } }
  assert.equal(styleText(old.name), '山窗札记')
  const doc = dnaDocument(old)
  assert.doesNotMatch(doc, /DNA/i)
  assert.match(doc, /写作总纲/)
  assert.match(doc, /语言风格/)
  assert.equal(old.name, '山窗札记 · 写作 DNA')
})

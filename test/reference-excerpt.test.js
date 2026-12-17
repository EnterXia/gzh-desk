import test from 'node:test'
import assert from 'node:assert/strict'

const { pageExcerpt, fetchExcerpt } = await import('../src/sources.js')
const { fillReferenceExcerpts } = await import('../src/topics.js')

test('pageExcerpt 去掉脚本、样式和标签，保留正文并截断', () => {
  const html = '<html><head><style>.a{color:red}</style><script>alert(1)</script></head>'
    + '<body><h1>标题</h1><p>第一段正文。</p><p>第二段&nbsp;内容，带&amp;符号。</p></body></html>'
  const text = pageExcerpt(html, 600)
  assert.ok(text.includes('第一段正文'))
  assert.ok(text.includes('第二段 内容，带&符号'))
  assert.ok(!text.includes('alert'))
  assert.ok(!text.includes('<p'))
  assert.ok(pageExcerpt(html, 5).length <= 5)
  assert.equal(pageExcerpt('', 600), '')
})

test('fetchExcerpt 抓不到或不是网页链接时返回空串，不抛错', async () => {
  assert.equal(await fetchExcerpt('not-a-url'), '')
  assert.equal(await fetchExcerpt('https://a.example/1', { fetchText: async () => { throw new Error('HTTP 403') } }), '')
  const text = await fetchExcerpt('https://a.example/2', { fetchText: async () => '<p>正文节选</p>' })
  assert.equal(text, '正文节选')
})

test('只给被选题引用、且还没有摘要的来源补抓正文节选', async () => {
  const calls = []
  const fetchText = async (spec) => {
    calls.push(spec.url)
    return '<p>报道正文：微信 Mac 版会被强制登出，触发动作未公开。</p>'
  }
  const sources = [
    { title: 'A', url: 'https://a.example/1', snippet: '' },
    { title: 'B', url: 'https://a.example/2', snippet: '已有摘要' },
    { title: 'C', url: 'https://a.example/3', snippet: '' },
    { title: 'D', url: 'https://a.example/4', snippet: '' },
  ]
  const topics = [{ basis: ['[1]'] }, { basis: ['2'] }]
  await fillReferenceExcerpts(topics, sources, { fetchText })
  assert.deepEqual(calls, ['https://a.example/1'])
  assert.match(sources[0].snippet, /微信 Mac 版会被强制登出/)
  assert.equal(sources[1].snippet, '已有摘要')
  assert.equal(sources[2].snippet, '')
})

test('被引用的来源太多时最多补抓 6 条', async () => {
  let calls = 0
  const sources = Array.from({ length: 10 }, (_, i) => ({ title: 'T' + i, url: `https://a.example/${i}`, snippet: '' }))
  const topics = [{ basis: sources.map((_, i) => String(i + 1)) }]
  await fillReferenceExcerpts(topics, sources, { fetchText: async () => { calls += 1; return '<p>节选</p>' } })
  assert.equal(calls, 6)
})

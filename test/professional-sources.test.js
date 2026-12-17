import test from 'node:test'
import assert from 'node:assert/strict'
import { professionalSources } from '../src/professional-sources.js'
import { readBoard, fetchHotlist, normalizeSources } from '../src/sources.js'
import { safeQueries } from '../src/intelligence.js'

const settings = { enabled: Object.fromEntries(professionalSources.map(row => [row.id, true])) }
const rss = domain => '<rss><item><title><![CDATA[发布 &amp; 更新]]></title><link>https://'+domain+'/a</link><pubDate>2026-12-17 18:43:43  +0800</pubDate><description>正文关键词</description></item></rss>'
const samples = {
  anthropic: '<a href="/news/one"><h3>Claude 发布</h3></a><a href="/news/one"><p>说明</p></a>',
  deepseek: '<h2 id="d">时间: 2026-12-14</h2><h3 id="flash">Flash 更新</h3>',
  producthunt: '<entry><link href="https://www.producthunt.com/products/example"/><title>新产品</title><published>2026-12-15</published></entry>',
  github: '{"items":[{"full_name":"user/project","html_url":"https://github.com/user/project","stargazers_count":42}]}',
  huggingface: '[{"id":"org/model","likes":8,"createdAt":"2026-12-10"}]',
  v2ex: '[{"title":"讨论","url":"https://www.v2ex.com/t/1","created":1700000000,"replies":9}]',
}
async function fetchSample(spec) {
  if (spec.id === 'hackernews') return spec.url.endsWith('topstories.json') ? '[1,2]' : spec.url.endsWith('/1.json') ? 'null' : '{"id":2,"title":"讨论主题","score":123}'
  return samples[spec.id] ?? rss(spec.domain)
}

test('所有专业源都能从原站响应解析真实链接，移除失效源及旧开关', async () => {
  const config = normalizeSources({ enabled: { ...settings.enabled, jiqizhixin: true, weibosearch: true } })
  assert.equal(config.enabled.jiqizhixin, undefined)
  assert.equal(config.enabled.weibosearch, undefined)
  assert.deepEqual(safeQueries(['site:jiqizhixin.com 新闻'], ['AI news']), ['AI news'])
  for (const spec of professionalSources) {
    assert.notEqual(spec.transport, 'search')
    const board = await readBoard(config, spec.id, fetchSample)
    assert.equal(board.total, 1, spec.id)
    assert.ok(new URL(board.items[0].link).hostname.endsWith(spec.domain))
    assert.match(board.notice, /原站/)
  }
})

test('原站关键词搜索只发送到对应接口，特殊字符保持在单一参数内', async () => {
  for (const [id, key] of [['github', 'q'], ['huggingface', 'search']]) {
    const board = await readBoard(settings, id, async spec => {
      const url = new URL(spec.url)
      assert.equal(url.searchParams.get(key), 'AI &sort=abc')
      assert.notEqual(url.searchParams.get('sort'), 'abc')
      return fetchSample(spec)
    }, 'AI &sort=abc')
    assert.equal(board.total, 1)
    assert.equal((await readBoard(settings, id, async () => id === 'github' ? '{"items":[]}' : '[]', '不存在')).total, 0)
  }
})

test('订阅保留发布日期和摘要，拒绝站外地址、验证页面及无效数据', async () => {
  const fetchText = async spec => {
    assert.equal(spec.url, 'https://www.36kr.com/feed')
    return rss('36kr.com') + rss('36kr.com.example.org')
  }
  const board = await readBoard(settings, 'kr36', fetchText)
  assert.equal(board.total, 1)
  assert.equal(board.items[0].publishedAt, '2026-12-17T10:43:43.000Z')
  assert.equal(board.items[0].title, '发布 & 更新')
  assert.equal(board.items[0].snippet, '正文关键词')
  await assert.rejects(readBoard(settings, 'openai', async () => '<html>验证</html>'), /验证/)
  await assert.rejects(readBoard(settings, 'v2ex', async () => '<html>验证</html>'), /JSON/)
})

test('一个原站不可用不影响其他榜单', async () => {
  const result = await fetchHotlist({ sources: professionalSources, fetchText: async spec => {
    if (spec.id === 'openai') throw Error('HTTP 503')
    return fetchSample(spec)
  } })
  assert.equal(result.reports.filter(r => r.ok).length, 10)
  assert.match(result.reports[0].error, /OpenAI 直连失败：HTTP 503/)
  assert.ok(result.items.length)
})

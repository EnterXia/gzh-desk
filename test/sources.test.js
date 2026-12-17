import test from 'node:test'
import assert from 'node:assert/strict'

const {
  SOURCE_PRESETS,
  PRESET_IDS,
  SOURCES_DEFAULTS,
  normalizeSource,
  normalizeSources,
  resolveSources,
  readPath,
  parseHotItems,
  aggregate,
  prioritize,
  fetchHotlist,
  readBoard,
  directionTerms,
} = await import('../src/sources.js')

const weiboBody = JSON.stringify({
  ok: 1,
  data: { realtime: [{ word: '供暖第一天', num: 4821000, note: '热' }, { word: '早八人', num: 1200000 }, { word: '' }] },
})

test('内置源：id 唯一、都有 url 和读取规则', () => {
  const ids = SOURCE_PRESETS.map(row => row.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const row of SOURCE_PRESETS) {
    assert.match(row.url, /^https:\/\//, `${row.id} 必须走 https`)
    assert.ok(row.name && row.name.length <= 24)
    assert.ok(['json', 'html'].includes(row.format))
    assert.ok(row.path || row.pattern || ['api', 'rss', 'atom', 'html'].includes(row.transport), `${row.id} 要能读出条目`)
  }
  // 默认开启的必须是现在真能抓到的榜，别让用户第一次扫就看到一排失败
  assert.equal(SOURCE_PRESETS[0].id, 'baidu')
  const onByDefault = SOURCE_PRESETS.filter(row => row.enabled !== false).map(row => row.id)
  assert.deepEqual(onByDefault, ['baidu', 'toutiao', 'douyin', 'ithome', 'sspai', 'douban'])
})

test('readPath 支持点号和数字下标，空路径返回原值', () => {
  const value = { data: { cards: [{ content: [{ word: 'a' }] }] } }
  assert.equal(readPath(value, 'data.cards.0.content.0.word'), 'a')
  assert.deepEqual(readPath({ a: 1 }, ''), { a: 1 })
  assert.equal(readPath(value, 'data.nope.deep'), undefined)
  assert.equal(readPath(null, 'a.b'), undefined)
})

test('解析微博式 JSON：标题、热度、编号，空标题丢掉', () => {
  const rows = parseHotItems(weiboBody, { format: 'json', path: 'data.realtime', title: 'word', heat: 'num' })
  assert.deepEqual(rows.map(row => row.title), ['供暖第一天', '早八人'])
  assert.equal(rows[0].heat, '4821000')
  assert.equal(rows[0].rank, 1)
  assert.equal(rows[1].rank, 2)
})

test('解析嵌套字段与默认字段名', () => {
  const body = JSON.stringify({ data: [{ target: { title: '知乎问题' }, detail_text: '1200 万热度' }] })
  const nested = parseHotItems(body, { format: 'json', path: 'data', title: 'target.title', heat: 'detail_text' })
  assert.equal(nested[0].title, '知乎问题')
  assert.equal(nested[0].heat, '1200 万热度')
  // 没写 title 字段时按常见字段名依次试
  const loose = parseHotItems(JSON.stringify([{ word: '甲' }, { name: '乙' }, { query: '丙' }, { title: '丁' }]), { format: 'json', path: '' })
  assert.deepEqual(loose.map(row => row.title), ['甲', '乙', '丙', '丁'])
})

test('榜单套两层数组也能自己找到条目，不用把路径写到底', () => {
  const body = JSON.stringify({
    data: { cards: [{ component: 'tabTextList', content: [{ content: [{ word: '甲', url: 'https://x/1' }, { word: '乙' }] }] }] },
  })
  const rows = parseHotItems(body, { format: 'json', path: 'data.cards', title: 'word' })
  assert.deepEqual(rows.map(row => row.title), ['甲', '乙'])
  // 路径写对了就先信路径：别跑到别的嵌套数组里捡东西
  const direct = parseHotItems(
    JSON.stringify({ data: [{ title: '对的' }], extra: { list: [{ title: '不该出现' }] } }),
    { format: 'json', path: 'data' },
  )
  assert.deepEqual(direct.map(row => row.title), ['对的'])
})

test('JSON 里找不到数组时退到常见的几层，坏 JSON 返回空', () => {
  const wrapped = parseHotItems(JSON.stringify({ result: { items: [{ title: '藏在 items 里' }] } }), { format: 'json', path: 'nope' })
  assert.deepEqual(wrapped.map(row => row.title), ['藏在 items 里'])
  assert.deepEqual(parseHotItems('<html>', { format: 'json', path: 'data' }), [])
  assert.deepEqual(parseHotItems('null', { format: 'json', path: '' }), [])
})

test('解析 HTML：命名分组、相对链接补全、没 pattern 就空', () => {
  const html = `<ul>
    <li><a href="/hot/1">话题一</a><em>999万</em></li>
    <li><a href="https://other.example/2">话题二</a><em>12万</em></li>
  </ul>`
  const rows = parseHotItems(html, {
    format: 'html',
    url: 'https://list.example/rank',
    pattern: '<li><a href="(?<link>[^"]+)"[^>]*>(?<title>[^<]+)</a><em>(?<heat>[^<]+)</em></li>',
  })
  assert.deepEqual(rows.map(row => row.title), ['话题一', '话题二'])
  assert.equal(rows[0].link, 'https://list.example/hot/1')
  assert.equal(rows[1].link, 'https://other.example/2')
  assert.equal(rows[0].heat, '999万')
  assert.deepEqual(parseHotItems(html, { format: 'html' }), [])
})

test('纯文本源：一行一条，去掉序号和井号', () => {
  const rows = parseHotItems('# 供暖第一天\n2. 早八人\n\n 3、泡脚包 \n', { format: 'text' })
  assert.deepEqual(rows.map(row => row.title), ['供暖第一天', '早八人', '泡脚包'])
})

test('超长标题截断，标题里的空白收成一个空格', () => {
  const rows = parseHotItems(JSON.stringify([{ title: `  ${'长'.repeat(80)}  ` }, { title: 'a    b' }]), { format: 'json' })
  assert.equal(rows[0].title.length, 60)
  assert.equal(rows[1].title, 'a b')
})

test('normalizeSource 认 url、限制长度、没 name 用域名兜底，坏 url 返回 null', () => {
  const row = normalizeSource({ name: '  我的榜  ', url: 'https://x.example/list', format: 'html', pattern: '<a>(?<title>[^<]+)</a>', path: 'a.b' })
  assert.equal(row.name, '我的榜')
  assert.equal(row.format, 'html')
  assert.match(row.id, /^custom_/)
  assert.equal(normalizeSource({ url: 'ftp://x.example' }), null)
  assert.equal(normalizeSource({ url: '' }), null)
  assert.equal(normalizeSource({ url: 'https://x.example/a' }).name, 'x.example')
  assert.equal(normalizeSource({ url: 'https://x.example/a', format: 'xml' }).format, 'json')
  assert.equal(normalizeSource(null), null)
})

test('normalizeSources 只认已知预设，自定义源夹到 8 个、id 不重复', () => {
  const value = normalizeSources({
    enabled: { douban: false, baidu: false, 不存在: true },
    custom: [
      { name: '我的榜', url: 'https://a.example/1' },
      { name: '我的榜', url: 'https://a.example/1' },
      { url: '' },
      { name: '三', url: 'https://c.example/3' },
      { name: '四', url: 'https://d.example/4' },
      { name: '五', url: 'https://e.example/5' },
      { name: '六', url: 'https://f.example/6' },
      { name: '七', url: 'https://g.example/7' },
      { name: '八', url: 'https://h.example/8' },
      { name: '九', url: 'https://i.example/9' },
      { name: '十', url: 'https://j.example/10' },
    ],
    limit: 999,
  })
  assert.equal(value.enabled.douban, false)
  assert.equal(value.enabled.baidu, false)
  assert.equal(value.enabled['不存在'], undefined)
  assert.ok(value.enabled.toutiao, '没提到的预设保持默认开启')
  assert.equal(value.custom.length, 8)
  assert.equal(new Set(value.custom.map(row => row.id)).size, 8)
  assert.equal(value.limit, 80)
  // 缺字段时补默认，脏输入不炸
  assert.deepEqual(normalizeSources(null), SOURCES_DEFAULTS)
  assert.equal(normalizeSources({ limit: 0 }).limit, SOURCES_DEFAULTS.limit)
})

test('resolveSources 只返回开着的：预设 + 自定义，保持顺序', () => {
  const list = resolveSources({ enabled: { baidu: false, toutiao: false }, custom: [{ name: '我的榜', url: 'https://a.example/1' }] })
  assert.deepEqual(list.map(row => row.id), ['douyin', 'ithome', 'sspai', 'douban', list[4].id])
  assert.equal(list[4].custom, true)
  assert.deepEqual(resolveSources({
    enabled: { baidu: false, toutiao: false, douyin: false, ithome: false, sspai: false, douban: false, juejin: false },
    custom: [],
  }), [])
})

test('aggregate 轮着取各源的第 1 名，去重、截断、报告丢了几个', () => {
  const rows = [
    { title: '微博第1', sourceId: 'weibo', rank: 1 },
    { title: '微博第2', sourceId: 'weibo', rank: 2 },
    { title: '微博第3', sourceId: 'weibo', rank: 3 },
    { title: '百度第1', sourceId: 'baidu', rank: 1 },
    { title: '百度第2', sourceId: 'baidu', rank: 2 },
    { title: '百度第1', sourceId: 'baidu', rank: 3 },
  ]
  const { items, dropped } = aggregate(rows, { limit: 4 })
  assert.deepEqual(items.map(row => row.title), ['微博第1', '百度第1', '微博第2', '百度第2'])
  assert.equal(dropped, 2)
})

test('aggregate 去重不分源，标题只差标点和空格也算重复', () => {
  const rows = [
    { title: '供暖 第一天！', sourceId: 'weibo' },
    { title: '供暖第一天', sourceId: 'baidu' },
    { title: '另一条', sourceId: 'zhihu' },
  ]
  const { items } = aggregate(rows, { limit: 10 })
  assert.deepEqual(items.map(row => row.title), ['供暖 第一天！', '另一条'])
})

test('prioritize 把方向相关的排前面，不丢其余条目', () => {
  const items = [{ title: '降温来了' }, { title: '养生壶卖爆' }, { title: '泡脚包' }, { title: '新手机' }]
  const sorted = prioritize(items, ['养生', '泡脚'])
  assert.deepEqual(sorted.map(row => row.title), ['养生壶卖爆', '泡脚包', '降温来了', '新手机'])
  assert.deepEqual(prioritize(items, []).map(row => row.title), items.map(row => row.title))
  assert.deepEqual(prioritize(items, ['不存在']).map(row => row.title), items.map(row => row.title))
})

test('fetchHotlist 并发抓、单个源失败不影响其他源、报告每个源的状态', async () => {
  const calls = []
  const fetchText = async spec => {
    calls.push(spec.id)
    if (spec.id === 'baidu') throw new Error('403 被挡了')
    if (spec.id === 'zhihu') return '{"data":[]}'
    return weiboBody
  }
  const result = await fetchHotlist({
    sources: [
      { id: 'weibo', name: '微博热搜', format: 'json', path: 'data.realtime', title: 'word', heat: 'num' },
      { id: 'baidu', name: '百度热搜', format: 'json', path: 'data' },
      { id: 'zhihu', name: '知乎热榜', format: 'json', path: 'data' },
    ],
    fetchText,
  })
  assert.deepEqual(calls.sort(), ['baidu', 'weibo', 'zhihu'])
  assert.equal(result.used, true)
  assert.equal(result.items.length, 2)
  assert.deepEqual(result.reports.map(row => [row.id, row.ok, row.count]), [['weibo', true, 2], ['baidu', false, 0], ['zhihu', true, 0]])
  assert.match(result.reports[1].error, /403/)
})

test('fetchHotlist 一个源都没配时给明确原因，不假装抓过', async () => {
  const empty = await fetchHotlist({ sources: [], fetchText: async () => '' })
  assert.equal(empty.used, false)
  assert.deepEqual(empty.items, [])
  assert.equal(empty.error, '没有启用的热点源')
  const allFailed = await fetchHotlist({
    sources: [{ id: 'weibo', name: '微博热搜', format: 'json', path: 'data' }],
    fetchText: async () => { throw new Error('超时') },
  })
  assert.equal(allFailed.used, false)
  assert.match(allFailed.error, /超时/)
})

test('fetchHotlist 带上 limit 和方向词：先截断再排先后', async () => {
  const body = JSON.stringify([
    { title: '降温来了' }, { title: '养生壶卖爆' }, { title: '第三条' }, { title: '第四条' },
  ])
  const result = await fetchHotlist({
    sources: [{ id: 's', name: '源', format: 'json', path: '' }],
    fetchText: async () => body,
    limit: 3,
    terms: ['养生'],
  })
  assert.deepEqual(result.items.map(row => row.title), ['养生壶卖爆', '降温来了', '第三条'])
})

test('内置榜里不留要登录的源：微博 403、知乎 401、B 站风控，全部拿掉', () => {
  assert.deepEqual(SOURCE_PRESETS.filter(r=>!r.transport).map(r=>r.id), ['baidu', 'toutiao', 'douyin', 'ithome', 'sspai', 'douban', 'juejin'])
  assert.equal(SOURCE_PRESETS.filter(r=>r.transport).length,11)
  for (const dead of ['weibo', 'zhihu', 'bilibili', 'jiqizhixin', 'weibosearch']) {
    assert.ok(!PRESET_IDS.includes(dead), `${dead} 不该再出现在内置榜里`)
  }
  // 每个留下的源都得有名字、说明、地址和格式，别留半成品
  for (const row of SOURCE_PRESETS) {
    assert.match(row.url, /^https:\/\//, `${row.id} 的地址`)
    assert.ok(row.name && row.note !== undefined, `${row.id} 的名字和说明`)
    assert.ok(['json', 'html', 'text'].includes(row.format), `${row.id} 的格式`)
  }
})

test('新加的三个源真能读出条目：IT之家 / 少数派 / 豆瓣', () => {
  const ithome = parseHotItems(
    JSON.stringify({ newslist: [{ title: '中科院发布新成果', hitcount: '1200', url: 'https://www.ithome.com/0/1.htm' }, { title: '' }] }),
    SOURCE_PRESETS.find(row => row.id === 'ithome'),
  )
  assert.deepEqual(ithome.map(row => row.title), ['中科院发布新成果'])
  assert.equal(ithome[0].heat, '1200')
  assert.equal(ithome[0].link, 'https://www.ithome.com/0/1.htm')

  const sspai = parseHotItems(
    JSON.stringify({ error: 0, data: [{ id: 118271, slug: 'abc', title: '设备真的属于我们吗', like_count: 42 }] }),
    SOURCE_PRESETS.find(row => row.id === 'sspai'),
  )
  assert.deepEqual(sspai.map(row => row.title), ['设备真的属于我们吗'])
  assert.equal(sspai[0].heat, '42')
  assert.equal(sspai[0].link, 'https://sspai.com/post/118271')

  const douban = parseHotItems(
    JSON.stringify({ subjects: [{ id: '37154591', title: '泥面人', rate: '7.6', url: 'https://movie.douban.com/subject/37154591/' }] }),
    SOURCE_PRESETS.find(row => row.id === 'douban'),
  )
  assert.deepEqual(douban.map(row => row.title), ['泥面人'])
  assert.equal(douban[0].heat, '7.6')
  assert.equal(douban[0].link, 'https://movie.douban.com/subject/37154591/')
})

test('掘金这种标题藏在 content.title 里的也能读，链接按 content_id 拼', () => {
  const rows = parseHotItems(
    JSON.stringify({ data: [{ content: { content_id: '7717548407396532267', title: 'Code Review 还 Review 个球啊' }, content_counter: { hot_rank: 1692 } }] }),
    SOURCE_PRESETS.find(row => row.id === 'juejin'),
  )
  assert.deepEqual(rows.map(row => row.title), ['Code Review 还 Review 个球啊'])
  assert.equal(rows[0].link, 'https://juejin.cn/post/7717548407396532267')
})

test('分榜只读取指定的启用源，保留排名和重复标题，不受模型输入条数限制', async () => {
  const words = Array.from({ length: 90 }, (_, index) => ({ word: '话题' + Math.floor(index / 2), hot_value: 100 - index }))
  const calls = []
  const fetchText = async spec => {
    calls.push(spec.id)
    return JSON.stringify({ word_list: words })
  }
  const settings = { limit: 10, enabled: { douyin: true, baidu: false } }
  const result = await readBoard(settings, 'douyin', fetchText)
  assert.equal(result.total, 90)
  assert.equal(result.items.length, 80)
  assert.equal(result.items[1].title, '话题0')
  assert.equal(result.items[10].rank, 11)
  assert.equal(result.items[10].heat, '90')
  assert.equal(await readBoard(settings, 'baidu', fetchText), null)
  assert.equal(await readBoard(settings, 'unknown', fetchText), null)
  assert.deepEqual(calls, ['douyin'])
})

test('自定义分榜可区分空数据与请求失败', async () => {
  const settings = { custom: [{ id: 'custom_test', name: '测试榜', format: 'text', url: 'https://example.org/test' }] }
  assert.equal((await readBoard(settings, 'custom_test', async () => '')).total, 0)
  await assert.rejects(readBoard(settings, 'custom_test', async () => { throw new Error('HTTP 503') }), /HTTP 503/)
})

test('方向的关注词：填了就排在前面，和方向自带词合并；自定义只认自己填的', () => {
  assert.deepEqual(directionTerms('ai', 'Claude Code、Agent'), ['Claude Code', 'Agent', 'AI', '大模型', '人工智能'])
  assert.deepEqual(directionTerms('ai', ''), ['AI', '大模型', '人工智能'])
  assert.deepEqual(directionTerms('general', '咖啡'), ['咖啡'])
  assert.deepEqual(directionTerms('custom', '咖啡、露营'), ['咖啡', '露营'])
  assert.deepEqual(directionTerms('custom', ''), [])
  // 最多六个词
  assert.equal(directionTerms('ai', 'a,b,c,d,e,f,g').length, 6)
})

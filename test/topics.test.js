import test from 'node:test'
import assert from 'node:assert/strict'

const { normalizeTopics, topicPrompt, gatherWeb, gatherHotlist, discoverTopics, salvageTopics, enforceHot } = await import('../src/topics.js')

const profile = { name: '山窗札记', vertical: 'AI · 内容 · 个体成长', audience: '内容创作者、独立开发者', intro: '写 AI 和内容系统' }
const dna = { niche: 'AI 与内容系统', layers: { l3: { markdown: '选题逻辑：先有判断，再找例子。' } } }

test('normalizeTopics 去空、去重、去已有、夹热度、限量', () => {
  const { topics, dropped } = normalizeTopics({
    topics: [
      { title: '当 AI 写得更快，编辑还剩下什么', heat: 9, keywords: ['AI', '', '编辑'], basis: ['1', '2'] },
      { title: '当 AI 写得更快，编辑还剩下什么' },
      { title: '   ' },
      { title: '一人公司的内容库存', heat: 0 },
      { title: '第三个', heat: 5 },
      { title: '第四个', heat: 1 },
    ],
  }, { limit: 3, existing: [{ title: '一人公司的内容库存' }] })
  assert.deepEqual(topics.map(row => row.title), ['当 AI 写得更快，编辑还剩下什么', '第三个', '第四个'])
  assert.equal(topics[0].heat, 5)
  assert.deepEqual(topics[0].keywords, ['AI', '编辑'])
  assert.deepEqual(topics[0].basis, ['1', '2'])
  assert.equal(topics[0].source, 'AI 候选')
  assert.equal(topics[0].hot, '')
  assert.equal(dropped, 3)
})

test('normalizeTopics 带上热搜词，脏值收成空串', () => {
  const { topics } = normalizeTopics({
    topics: [
      { title: '甲', hot: '  早八人  ' },
      { title: '乙', hot: 42 },
      { title: '丙' },
      { title: '丁', hot: 'x'.repeat(60) },
    ],
  })
  assert.equal(topics[0].hot, '早八人')
  assert.equal(topics[1].hot, '')
  assert.equal(topics[2].hot, '')
  assert.equal(topics[3].hot.length, 24)
})

test('normalizeTopics 容忍数组、缺字段和脏类型', () => {
  const { topics } = normalizeTopics([{ title: '只有标题' }, null, 42])
  assert.equal(topics.length, 1)
  assert.equal(topics[0].heat, 3)
  assert.deepEqual(topics[0].keywords, [])
  assert.equal(normalizeTopics('nope').topics.length, 0)
  assert.equal(normalizeTopics({ topics: null }).topics.length, 0)
})

test('提示里带日期、定位、方向、已有选题和材料编号', () => {
  const { system, user } = topicPrompt({
    profile,
    dna,
    ideas: [{ title: '已经写过的题' }],
    sources: [{ title: 'A 报道', snippet: '细节点', url: 'https://a.example/1', publishedAt: '2026-12-10' }],
    discovery: { keywords: 'AI 编程', direction: 'health' },
    count: 4,
    now: new Date('2026-12-13T02:00:00Z'),
  })
  assert.match(system, /只输出 JSON/)
  assert.match(user, /今天是 2026-12-13/)
  assert.match(user, /热点方向：健康养生/)
  assert.match(user, /AI · 内容 · 个体成长/)
  assert.match(user, /已经写过的题/)
  assert.match(user, /\[1\] A 报道/)
  assert.match(user, /https:\/\/a\.example\/1/)
  assert.match(user, /给出 4 个新选题/)
  assert.match(user, /AI 编程/)
  // 热搜词是选题页上最重要的一格，提示里必须要求模型填
  assert.match(user, /"hot"/)
})

test('没有材料时明确说明，不让模型假装检索过', () => {
  const { user } = topicPrompt({ profile, dna, ideas: [], sources: [], discovery: {}, count: 6 })
  assert.match(user, /没有检索到外部材料/)
  assert.match(user, /选题池还是空的/)
  assert.match(user, /热点方向：综合热榜/)
})

test('gatherWeb 在没有 ctx.web 时降级', async () => {
  const result = await gatherWeb({ get: () => null }, { queries: ['x'] })
  assert.equal(result.used, false)
  assert.deepEqual(result.sources, [])
  assert.match(result.error, /不在|没有提供/)
})

test('gatherWeb 在检索不可用时降级并带上原因', async () => {
  const ctx = { get: () => ({ searchReady: async () => false, search: async () => ({ sources: [] }) }) }
  const result = await gatherWeb(ctx, { queries: ['x'] })
  assert.equal(result.used, false)
  assert.match(result.error, /配置/)
})

test('gatherWeb 合并多路结果、按 URL 去重、丢空链接', async () => {
  const ctx = {
    get: () => ({
      searchReady: async () => true,
      search: async ({ query }) => ({
        sources: query === 'a'
          ? [{ url: 'https://a/1', title: 'A1', snippet: 's' }, { url: 'https://a/1', title: '重复' }]
          : [{ url: 'https://b/2', title: '' }, { title: '没有链接' }],
      }),
    }),
  }
  const result = await gatherWeb(ctx, { queries: ['a', 'b'], provider: 'deepseek' })
  assert.equal(result.used, true)
  assert.deepEqual(result.sources.map(row => row.url), ['https://a/1', 'https://b/2'])
  assert.equal(result.sources[1].title, 'https://b/2')
  assert.equal(result.error, null)
})

test('gatherWeb 某一路失败不算整体失败', async () => {
  const ctx = {
    get: () => ({
      searchReady: async () => true,
      search: async ({ query }) => {
        if (query === 'bad') throw new Error('rate limited')
        return { sources: [{ url: 'https://ok/1', title: '好的' }] }
      },
    }),
  }
  const result = await gatherWeb(ctx, { queries: ['bad', 'good'] })
  assert.equal(result.used, true)
  assert.equal(result.sources.length, 1)
})

/**
 * 热榜抓取器：测试里不出网。默认六个源各回一条，方便断言聚合与顺序；
 * 只想看一个源的时候用 onlyBaidu。
 */
const baiduPayload = JSON.stringify({ data: { cards: [{ content: [{ content: [{ word: '供暖第一天', num: 9 }, { word: '早八人' }] }] }] } })
const othersPayload = {
  toutiao: JSON.stringify({ data: [{ Title: '头条条目' }] }),
  douyin: JSON.stringify({ word_list: [{ word: '抖音条目' }] }),
  ithome: JSON.stringify({ newslist: [{ title: 'IT之家条目' }] }),
  sspai: JSON.stringify({ data: [{ id: 1, title: '少数派条目' }] }),
  douban: JSON.stringify({ subjects: [{ title: '豆瓣条目' }] }),
  juejin: JSON.stringify({ data: [] }),
}
const hotStub = async spec => (spec.id === 'baidu' ? baiduPayload : (othersPayload[spec.id] ?? '{}'))
const onlyBaidu = async spec => (spec.id === 'baidu' ? baiduPayload : '{}')
const quietSources = { enabled: { baidu: false, toutiao: false, douyin: false, ithome: false, sspai: false, douban: false, juejin: false }, custom: [] }
const baiduOnly = { enabled: { baidu: true, toutiao: false, douyin: false, ithome: false, sspai: false, douban: false, juejin: false }, custom: [] }

function fakeCtx({ reply = '{"topics":[{"title":"新题","heat":4}]}', web = null } = {}) {
  const calls = []
  return {
    calls,
    ctx: {
      get(name) {
        if (name === 'llm') return {
          prepareCall: async (config) => ({
            config,
            stream: async function* () {
              calls.push(config)
              if (typeof reply === 'function') yield* reply(calls.length)
              else yield { type: 'text-delta', text: reply }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        }
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) }
        if (name === 'web') return web
        return null
      },
    },
  }
}

const demoState = { profile, dnAs: [{ ...dna, id: 'dna_1' }], activeDnaId: 'dna_1', ideas: [] }

test('discoverTopics 走 topics 用途，返回候选与检索状态', async () => {
  const { ctx, calls } = fakeCtx()
  const result = await discoverTopics(ctx, { state: demoState, discovery: { useWeb: false }, count: 3, fetchText: hotStub })
  assert.equal(result.topics.length, 1)
  assert.equal(result.topics[0].title, '新题')
  assert.equal(result.model, 'deepseek-chat')
  assert.equal(result.web.used, false)
  assert.deepEqual(result.queries, ['百度热搜榜 今天', '头条热榜 今天', '抖音热榜 今天'])
  assert.equal(result.direction, 'general')
  assert.equal(calls[0].provider, 'deepseek')
  assert.equal(calls[0].maxTokens, 5200)
})

test('检索词跟着设置的热点方向走，不再从定位猜', async () => {
  const { ctx } = fakeCtx()
  const health = await discoverTopics(ctx, { state: demoState, discovery: { useWeb: false, direction: 'health' }, count: 3, fetchText: hotStub })
  assert.deepEqual(health.queries, ['百度热搜榜 养生 今天', '头条热榜 健康 今天'])
  assert.equal(health.direction, 'health')
  // 方向里的词优先于手填的关注词：方向是主开关
  const custom = await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: false, direction: 'custom', keywords: '咖啡、露营' },
    count: 3,
    fetchText: hotStub,
  })
  assert.deepEqual(custom.queries, ['百度热搜榜 咖啡 今天', '头条热榜 露营 今天'])
})

test('扫描阶段通过 onPhase 推给调度器，页面靠它转圈', async () => {
  const web = {
    searchReady: async () => true,
    search: async () => ({ sources: [{ url: 'https://a/1', title: '热搜条目' }] }),
  }
  const { ctx } = fakeCtx({ web })
  const phases = []
  await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: true, direction: 'health' },
    count: 3,
    fetchText: hotStub,
    onPhase: patch => phases.push({ phase: patch.phase, queries: patch.queries }),
  })
  assert.deepEqual(phases.map(row => row.phase), ['sources', 'searching', 'thinking'])
  assert.deepEqual(phases[0].queries, ['百度热搜榜 养生 今天', '头条热榜 健康 今天'])
})

test('关掉联网时不假装检索，阶段直接进模型', async () => {
  const { ctx } = fakeCtx()
  const phases = []
  await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: false, direction: 'ai' },
    count: 3,
    fetchText: hotStub,
    onPhase: patch => phases.push(patch.phase),
  })
  assert.deepEqual(phases, ['sources', 'thinking'])
})

test('输出被截断时捞回完整的候选，并标记 partial', async () => {
  const reply = '{"topics":[{"title":"第一条完整","why":"有理由"},{"title":"第二条完整","heat":5},{"title":"第三条写到一半'
  const { ctx } = fakeCtx({ reply })
  const result = await discoverTopics(ctx, { state: { profile, ideas: [] }, discovery: { useWeb: false, sources: quietSources }, count: 6, fetchText: hotStub })
  assert.equal(result.partial, true)
  assert.deepEqual(result.topics.map(row => row.title), ['第一条完整', '第二条完整'])
})

test('salvageTopics 不把字符串里的花括号当成对象', () => {
  const text = '{"topics":[{"title":"a {b} c","why":"x"},{"title":"坏\"的"}'
  assert.deepEqual(salvageTopics(text).map(row => row.title), ['a {b} c'])
})

test('没有可用模型时给出能照着做的报错', async () => {
  const ctx = { get: (name) => (name === 'llm' ? null : null) }
  await assert.rejects(() => discoverTopics(ctx, { state: {}, discovery: {} }), /热点与选题.*模型/)
})

test('模型给不出可用选题时直接失败，不返回空列表', async () => {
  const { ctx } = fakeCtx({ reply: '{"topics":[]}' })
  await assert.rejects(() => discoverTopics(ctx, { state: { profile, ideas: [] }, discovery: { useWeb: false, sources: quietSources }, fetchText: hotStub }), /没有给出可用的选题/)
})

test('提示里带热榜：名次、来源、条数，并要求 hot 从榜上挑', () => {
  const { user } = topicPrompt({
    profile,
    ideas: [],
    sources: [],
    hotItems: [
      { title: '供暖第一天', sourceName: '百度热搜', rank: 1, heat: '482万' },
      { title: '泡脚包卖爆', sourceName: '豆瓣电影', rank: 1 },
    ],
    hotReports: [{ id: 'baidu', name: '百度热搜', ok: true, count: 2 }, { id: 'douban', name: '豆瓣电影', ok: true, count: 1 }],
    discovery: {},
    count: 3,
  })
  assert.match(user, /今天各热榜/)
  assert.match(user, /共 2 条/)
  assert.match(user, /百度热搜 第 1/)
  assert.match(user, /供暖第一天/)
  assert.match(user, /482万/)
  assert.match(user, /必须从上面热榜里原样挑/)
  const empty = topicPrompt({ profile, ideas: [], sources: [], hotItems: [], discovery: {} })
  assert.match(empty.user, /这一轮没有抓到热榜/)
})

test('gatherHotlist 按设置里的源聚合，透传每源状态', async () => {
  const result = await gatherHotlist({
    discovery: { sources: { enabled: { baidu: true, douban: true, toutiao: false, douyin: false, ithome: false, sspai: false, juejin: false }, custom: [] }, direction: 'general' },
    fetchText: async spec => (spec.id === 'baidu'
      ? JSON.stringify({ data: { cards: [{ content: [{ content: [{ word: '百度条目' }] }] }] } })
      : JSON.stringify({ subjects: [{ title: '豆瓣条目', rate: '8.1' }] })),
  })
  assert.equal(result.items.length, 2)
  assert.deepEqual(result.reports.map(row => row.id), ['baidu', 'douban'])
  assert.equal(result.items[0].title, '百度条目')
  assert.equal(result.items[0].sourceName, '百度热搜')
  assert.equal(result.items[1].title, '豆瓣条目')
  assert.equal(result.items[1].heat, '8.1')
})

test('discoverTopics 把热榜喂进提示，并在返回值里带上来源状态', async () => {
  const { ctx } = fakeCtx()
  const seen = []
  const result = await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: false },
    count: 3,
    fetchText: hotStub,
    onPhase: patch => seen.push(patch),
  })
  assert.equal(result.hotlist.count, 7)
  assert.equal(result.hotlist.reports.length, 6, '六个默认源各抓一次')
  assert.ok(result.hotlist.reports.every(row => row.ok))
  const sourcesPhase = seen.find(row => row.phase === 'sources')
  assert.ok(sourcesPhase, '先推一个 sources 阶段，页面才知道在抓榜')
  const thinking = seen.find(row => row.phase === 'thinking')
  assert.equal(thinking.hotlist.count, 7)
  // 轮着取：六个源的第 1 名先来，百度那条多出来的第 2 名排最后
  assert.deepEqual(result.hotlist.items.map(row => row.title), [
    '供暖第一天', '头条条目', '抖音条目', 'IT之家条目', '少数派条目', '豆瓣条目', '早八人',
  ])
})

test('热榜全挂时不挡住选题：报告写清楚原因，照样出候选', async () => {
  const { ctx } = fakeCtx()
  const result = await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: false },
    count: 3,
    fetchText: async () => { throw new Error('HTTP 403') },
  })
  assert.equal(result.hotlist.count, 0)
  assert.ok(result.hotlist.reports.every(row => row.ok === false))
  assert.match(result.hotlist.error || result.hotlist.reports[0].error, /403/)
  assert.equal(result.topics.length, 1)
})

test('模型编出来的热搜词会被清掉：hot 必须真的在榜上', async () => {
  const reply = JSON.stringify({
    topics: [
      { title: '甲', hot: '早八人' },
      { title: '乙', hot: '编出来的热搜' },
      { title: '丙', hot: '供暖' },
    ],
  })
  const { ctx } = fakeCtx({ reply })
  const result = await discoverTopics(ctx, {
    state: demoState,
    discovery: { useWeb: false, sources: baiduOnly },
    count: 3,
    fetchText: onlyBaidu,
  })
  const byTitle = Object.fromEntries(result.topics.map(row => [row.title, row.hot]))
  assert.equal(byTitle['甲'], '早八人')
  assert.equal(byTitle['乙'], '')
  assert.equal(byTitle['丙'], '供暖第一天')
})

test('榜上那条太长就截到 24 字，徽标不会被一条长热搜撑破', () => {
  const long = '某地某部门就某某事件发布情况通报并回应公众关切的三点说明与后续安排'
  const result = enforceHot([{ title: '题', hot: '某地某部门' }], [{ title: long }])
  assert.equal(result.topics[0].hot.length, 24)
  assert.ok(long.startsWith(result.topics[0].hot))
  // 榜上没有这条热榜时不做任何替换，也不报错
  assert.deepEqual(enforceHot([{ title: '题', hot: '随便写的' }], []).topics[0].hot, '')
})

const isolatedScan = { state:demoState, discovery:{useWeb:false,sources:quietSources,direction:'ai'}, fetchText:hotStub }

test('工具返回空列表时仍检查正文，不重复请求', async () => {
  const {ctx,calls} = fakeCtx({reply:()=>[
    {type:'tool-call-delta',argumentsDelta:'{"topics":[]}'},
    {type:'text-delta',text:'{"topics":[{"title":"正文里的选题"}]}'},
  ]})
  const result = await discoverTopics(ctx, isolatedScan)
  assert.equal(result.topics[0].title,'正文里的选题')
  assert.equal(calls.length,1)
})

test('选题格式不完整只补一次，重试仍异常时提示格式问题',async()=>{
  const {ctx,calls}=fakeCtx({reply:n=>[{type:'text-delta',text:n===1?'格式异常':'{"topics":[{"title":"补回的新题"}]}'}]})
  assert.equal((await discoverTopics(ctx,isolatedScan)).topics[0].title,'补回的新题')
  assert.equal(calls.length,2)
  const broken=fakeCtx({reply:'模型没有输出结构化内容'})
  await assert.rejects(discoverTopics(broken.ctx,isolatedScan),/格式异常/)
  assert.equal(broken.calls.length,2)
})

test('空列表、全部重复各自说明原因，不重复消费',async()=>{
  const empty=fakeCtx({reply:'{"topics":[]}'})
  await assert.rejects(discoverTopics(empty.ctx,isolatedScan),/空列表/)
  assert.equal(empty.calls.length,1)
  const duplicate=fakeCtx()
  await assert.rejects(discoverTopics(duplicate.ctx,{...isolatedScan,state:{ideas:[{title:'新题'}]}}),/重复/)
  assert.equal(duplicate.calls.length,1)
})

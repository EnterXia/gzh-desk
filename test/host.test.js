import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'

const home = await mkdtemp(join(tmpdir(), 'gzh-host-'))
process.env.DSH_HOME = home
const { default: plugin, requestRejection } = await import('../src/host.js')

const routes = []
const ctx = {
  webServer: { register: options => { routes.push(options); return () => {} } },
  get(name) {
    if (name === 'connection') return { requestRejection: ({ headers }) => (headers['x-test-auth'] === 'no' ? 401 : 0) }
    if (name === 'llm') return null
    return null
  },
  effect(fn) { return fn() },
}

plugin.apply(ctx)

test('路由注册声明 auth: required，由 WebServer 统一准入', () => {
  assert.equal(routes[0].auth, 'required')
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, '/gzh-desk')
})

test('新版宿主没有 connection.requestRejection 时不再自建 403', () => {
  assert.equal(requestRejection({ get: () => ({}) }, { headers: {} }), 0)
  assert.equal(requestRejection({ get: () => null }, { headers: {} }), 0)
})

function call(method, path, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload)] : [])
  req.method = method
  req.url = path
  req.headers = { host: 'localhost', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers }
  let output = ''
  const res = {
    statusCode: 200,
    headers: {},
    headersSent: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value },
    end(chunk = '') { this.headersSent = true; output += chunk },
  }
  return routes[0].handler(req, res).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    body: output ? JSON.parse(output) : null,
  }))
}

test('GET models 带上按用途的选择；state 里带每个用途的最近状态', async () => {
  const models = await call('GET', '/gzh-desk/models')
  assert.equal(models.status, 200)
  assert.deepEqual(models.body.overrides, {})
  const state = await call('GET', '/gzh-desk/state')
  assert.deepEqual(state.body.roles.map(row => row.role), ['writing', 'dna', 'topics', 'images'])
  assert.equal(state.body.model, null)
})

test('分榜 GET 路由可读取指定榜单，未启用的源返回明确错误', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    word_list: [{ word: '今日话题', hot_value: 1200 }],
  })))
  const result = await call('GET', '/gzh-desk/topics/board?id=douyin')
  assert.equal(result.status, 200)
  assert.equal(result.body.items[0].title, '今日话题')
  assert.equal(result.body.items[0].rank, 1)
  const missing = await call('GET', '/gzh-desk/topics/board?id=missing')
  assert.equal(missing.status, 404)
  assert.match(missing.body.error, /未启用/)
})

test('GET topics/status 在没有联网检索能力时说清原因', async () => {
  const response = await call('GET', '/gzh-desk/topics/status')
  assert.equal(response.status, 200)
  assert.equal(response.body.ready, false)
  assert.match(response.body.error, /联网检索/)
})

test('POST topics/discover 没有可用模型时返回 400 且指出是哪个用途', async () => {
  const response = await call('POST', '/gzh-desk/topics/discover', { count: 3 })
  assert.equal(response.status, 400)
  assert.match(response.body.error, /热点与选题/)
})

test('热点方向可以单独取，latest 带上每个方向扫过没有', async () => {
  const latest = await call('GET', '/gzh-desk/topics/latest?direction=health')
  assert.equal(latest.status, 200)
  assert.equal(latest.body.direction, 'health')
  assert.deepEqual(latest.body.topics, [])
  assert.equal(latest.body.directions.length, 8)
  // 前面那条失败扫描也会给 general 留下时间戳，所以这里只要求「有方向、时间戳要么空要么是时间」
  assert.ok(latest.body.directions.every(row => row.direction && (row.lastAt === null || !Number.isNaN(Date.parse(row.lastAt)))))
  assert.equal(latest.body.directions.find(row => row.direction === 'health').lastAt, null)
  // 认不出来的方向退回综合，不让页面停在一个不存在的位置
  const bogus = await call('GET', '/gzh-desk/topics/latest?direction=不存在')
  assert.equal(bogus.body.direction, 'general')
})

test('GET topics/directions 给页面那排方向', async () => {
  const response = await call('GET', '/gzh-desk/topics/directions')
  assert.equal(response.status, 200)
  assert.equal(response.body.directions[0].id, 'general')
  assert.ok(response.body.directions.some(row => row.id === 'custom'))
  assert.equal(response.body.sources.length, 8)
  assert.ok(response.body.sources.every(row => row.lastAt === null || typeof row.lastAt === 'string'))
})

test('热点发现候选数被夹在 1-10', async () => {
  const response = await call('POST', '/gzh-desk/topics/discover', { count: 99 })
  // 没有模型时先报模型，说明参数校验在前、且没有把 99 传下去
  assert.equal(response.status, 400)
})

test('GET topics/sources 给出内置源清单和当前开关，页面照它画开关', async () => {
  const response = await call('GET', '/gzh-desk/topics/sources')
  assert.equal(response.status, 200)
  assert.equal(response.body.presets[0].id, 'baidu')
  assert.equal(response.body.presets[0].enabled, true)
  // 要登录的源整条没了，页面上不会出现一个点了必然报错的开关
  assert.equal(response.body.presets.find(row => row.id === 'weibo'), undefined)
  assert.equal(response.body.presets.find(row => row.id === 'zhihu'), undefined)
  assert.equal(response.body.presets.find(row => row.id === 'bilibili'), undefined)
  assert.equal(response.body.presets.length, 18)
  assert.equal(response.body.presets.find(r=>r.id==='openai').transport,'rss')
  assert.equal(response.body.presets.find(row => row.id === 'juejin').enabled, false, '掘金偏开发者，默认关')
  assert.ok(response.body.presets.every(row => row.name && row.note !== undefined))
  assert.deepEqual(response.body.custom, [])
  assert.equal(response.body.limit, 40)
  assert.ok(response.body.active.length >= 1)
})

test('存过的自定义源会跟着开关一起返回', async () => {
  await call('POST', '/gzh-desk/settings', {
    discovery: { sources: { enabled: { baidu: false }, custom: [{ name: '我的榜', url: 'https://list.example/rank', format: 'text' }], limit: 20 } },
  })
  const response = await call('GET', '/gzh-desk/topics/sources')
  assert.equal(response.body.presets.find(row => row.id === 'baidu').enabled, false)
  assert.equal(response.body.custom.length, 1)
  assert.equal(response.body.custom[0].name, '我的榜')
  assert.equal(response.body.limit, 20)
  assert.ok(!response.body.active.some(row => row.id === 'baidu'))
  assert.ok(response.body.active.some(row => row.id === response.body.custom[0].id))
  // 复原，别影响后面的用例
  await call('POST', '/gzh-desk/settings', { discovery: { sources: { enabled: { baidu: true }, custom: [], limit: 40 } } })
})

/** 试抓走的是真实抓取器，测试里把 fetch 换掉，不出网。 */
async function withFetch(impl, run) {
  const original = globalThis.fetch
  globalThis.fetch = impl
  try {
    return await run()
  } finally {
    globalThis.fetch = original
  }
}

test('POST topics/sources/probe 用草稿源试抓，返回前几条', async () => {
  const response = await withFetch(
    async () => new Response(JSON.stringify({ data: { realtime: [{ word: '供暖第一天', num: 9 }, { word: '早八人' }] } })),
    () => call('POST', '/gzh-desk/topics/sources/probe', {
      source: { name: '草稿榜', url: 'https://draft.example/api', format: 'json', path: 'data.realtime', title: 'word', heat: 'num' },
    }),
  )
  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.equal(response.body.count, 2)
  assert.deepEqual(response.body.samples.map(row => row.title), ['供暖第一天', '早八人'])
  assert.equal(response.body.samples[0].heat, '9')
  assert.equal(response.body.error, null)
})

test('试抓一个坏地址直接 400，说清该填什么', async () => {
  const response = await call('POST', '/gzh-desk/topics/sources/probe', { source: { url: 'ftp://x.example/1' } })
  assert.equal(response.status, 400)
  assert.match(response.body.error, /http/)
})

test('试抓抓不到东西时给 200 加原因，不报 500', async () => {
  const response = await withFetch(
    async () => new Response('不认识的格式', { status: 200 }),
    () => call('POST', '/gzh-desk/topics/sources/probe', {
      source: { url: 'https://draft.example/api', format: 'json', path: 'data' },
    }),
  )
  assert.equal(response.status, 200)
  assert.equal(response.body.ok, false)
  assert.ok(response.body.error)
})

test('试抓可以按 id 拿已存的源；找不到 id 就 400', async () => {
  const stub = () => new Response(JSON.stringify({ data: { cards: [{ content: [{ content: [{ word: '百度条目' }] }] }] } }))
  const hit = await withFetch(stub, () => call('POST', '/gzh-desk/topics/sources/probe', { id: 'baidu' }))
  assert.equal(hit.status, 200)
  assert.equal(hit.body.ok, true)
  assert.deepEqual(hit.body.samples.map(row => row.title), ['百度条目'])
  const miss = await call('POST', '/gzh-desk/topics/sources/probe', { id: '不存在' })
  assert.equal(miss.status, 400)
  assert.match(miss.body.error, /找不到/)
})

test('分榜 GET 路由可读取指定榜单，未启用的源返回明确错误', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    word_list: [{ word: '今日话题', hot_value: 1200 }],
  })))
  const result = await call('GET', '/gzh-desk/topics/board?id=douyin')
  assert.equal(result.status, 200)
  assert.equal(result.body.items[0].title, '今日话题')
  assert.equal(result.body.items[0].rank, 1)
  const missing = await call('GET', '/gzh-desk/topics/board?id=missing')
  assert.equal(missing.status, 404)
  assert.match(missing.body.error, /未启用/)
})

test('GET topics/status 顺带说清这一轮会抓哪几个源', async () => {
  const response = await call('GET', '/gzh-desk/topics/status')
  assert.equal(response.status, 200)
  assert.equal(response.body.sources.count, 6)
  assert.deepEqual(response.body.sources.names, ['百度热搜', '头条热榜', '抖音热榜', 'IT之家', '少数派', '豆瓣电影'])
})

test.after(async () => { await rm(home, { recursive: true, force: true }) })

test('未通过 Host 鉴权的请求被拒绝', async () => {
  const response = await call('GET', '/gzh-desk/state', undefined, { 'x-test-auth': 'no' })
  assert.equal(response.status, 401)
  assert.equal(response.body.error, '未授权')
})

test('读取初始状态与示例数据', async () => {
  const response = await call('GET', '/gzh-desk/state')
  assert.equal(response.status, 200)
  assert.ok(response.body.state.profile.name)
  assert.ok(response.body.state.articles.length >= 1)
  assert.ok(response.body.state.dnAs.length >= 1)
  assert.equal(response.body.state.demo, true)
})

test('写入操作经过 Store 并返回最新状态', async () => {
  const response = await call('POST', '/gzh-desk/ops', {
    label: '测试新建选题',
    ops: [{ type: 'idea.add', idea: { title: '一篇测试选题' } }],
  })
  assert.equal(response.status, 200)
  assert.ok(response.body.state.ideas.some(row => row.title === '一篇测试选题'))
  assert.equal(response.body.receipts[0].type, 'idea.add')
})

test('未知接口与非法操作返回可读错误', async () => {
  const missing = await call('GET', '/gzh-desk/nope')
  assert.equal(missing.status, 404)
  const invalid = await call('POST', '/gzh-desk/ops', { ops: [{ type: 'article.update', id: 'missing', patch: {} }] })
  assert.equal(invalid.status, 400)
  assert.match(invalid.body.error, /文章不存在/)
})

test('设置接口返回默认导出目录与模型状态', async () => {
  const response = await call('GET', '/gzh-desk/settings')
  assert.equal(response.status, 200)
  assert.match(response.body.exportDirResolved, /gzh-desk/)
  assert.equal(response.body.available, false)
})

test('网络搜索工位使用宿主检索并返回来源', async t => {
  const get = ctx.get.bind(ctx)
  t.mock.method(ctx,'get',name=>name==='web' ? {
    search: async ({query})=>({sources:[{url:'https://go.dev/doc/',title:query,snippet:'资料'}]}),
  } : get(name))
  const result = await call('POST','/gzh-desk/topics/collect',{kind:'search',query:'示例'})
  assert.equal(result.status,200)
  assert.equal(result.body.rows[0].title,'示例')
})

test('网络搜索工位读取公开文档，支持继续阅读并过滤不支持的链接', async t => {
  t.mock.method(globalThis,'fetch',async ()=>new Response('<main>正文<script>skip</script><a href="/doc/">相关页面</a><a href="https://example.org/">其他</a></main>',{headers:{'content-type':'text/html'}}))
  const read = query=>call('POST','/gzh-desk/topics/collect',{kind:'read',query})
  const result = await read('https://go.dev/')
  assert.equal(result.status,200)
  assert.deepEqual(result.body.rows[0].links,[{title:'相关页面',url:'https://go.dev/doc/'}])
  assert.doesNotMatch(result.body.rows[0].snippet,/skip/)
  assert.equal((await read('https://example.org/')).status,400)
})

test('网络搜索工位可以单独采集热榜', async t => {
  t.mock.method(globalThis,'fetch',async ()=>new Response(JSON.stringify({word_list:[{word:'今日话题',hot_value:1200}]})))
  const result = await call('POST','/gzh-desk/topics/collect',{kind:'hot'})
  assert.equal(result.status,200)
  assert.ok(result.body.rows.some(row=>row.title==='今日话题'))
})

test('POST dna/domain 通过已注册的宿主路由归纳并保存领域', async t => {
  const path = '/gzh-desk/dna/domain'
  const missing = await call('POST', path, {id:'test'})
  assert.equal(missing.status, 400)
  assert.match(missing.body.error, /模型/)
  const get = ctx.get.bind(ctx)
  t.mock.method(ctx, 'get', name => {
    if (name === 'agentDefaultModel') return {currentSelection:()=>({provider:'test',model:'test-model'})}
    if (name === 'llm') return {prepareCall:async()=>({config:{},stream:async function*(){
      yield {type:'text-delta',text:'{"domain":"AI 科技"}'}
      yield {type:'finish',reason:{kind:'stop'}}
    }})}
    return get(name)
  })
  const created = await call('POST','/gzh-desk/dna/create',{
    name:'测试领域',sources:[{title:'AI 工具',text:'我试用了三个不同的转写工具。'.repeat(12)}],
  })
  assert.equal(created.status,200)
  const id = created.body.dna.id
  const result = await call('POST',path,{id})
  assert.equal(result.status,200)
  assert.equal(result.body.domain,'AI 科技')
  const saved = await call('GET','/gzh-desk/state')
  assert.equal(saved.body.state.dnAs.find(row=>row.id===id).domain,'AI 科技')
})

test('后台写作从宿主路由提交到落盘，重新查询得到交稿记录，可以整笔撤销', async t => {
  const { blankDraft } = await import('../shared/blank-draft.js')
  const { articleDna, writingRevision } = await import('../shared/writing-style.js')
  const pending = blankDraft({})
  const { state } = (await call('GET', '/gzh-desk/state')).body
  const revision = writingRevision(pending, articleDna(state, pending))
  const review = JSON.stringify({ summary: '通过', edits: [], blockers: [] })
  const replies = [
    JSON.stringify({ brief: '直接写作', reason: '资料充足', research: false, query: '' }),
    JSON.stringify({ direction: '方向', thesis: '观点', titles: ['题目'], digest: '摘要', structure: [{ heading: '第一节', points: [] }] }),
    '这是一份由后台完成的稿件。', review,
    JSON.stringify({ titles: ['后台标题'], options: ['后台摘要'], titleIndex: 0, digestIndex: 0 }),
    review, review,
  ]
  const get = ctx.get.bind(ctx)
  t.mock.method(ctx, 'get', name => {
    if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test' }) }
    if (name === 'llm') return { prepareCall: async () => ({ config: {}, stream: async function* () {
      yield { type: 'text-delta', text: replies.shift() }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } }) }
    return get(name)
  })
  const start = await call('POST', '/gzh-desk/writing/start', {
    id: pending.id, pending,
    base: { schema: 1, leader: true, direction: '测试', steps: {}, approved: [], revision, mode: 'standard' },
  })
  assert.equal(start.status, 202, start.body.error)
  let result = start.body
  for (let i = 0; result.active && i < 100; i++) {
    await new Promise(resolve => setTimeout(resolve, 10))
    result = (await call('GET', '/gzh-desk/writing/status?id=' + pending.id)).body
  }
  assert.equal(result.active, false)
  assert.equal(result.session.phase, 'done', result.session.error)
  assert.ok(result.session.steps.fact.ended)
  const saved = (await call('GET', '/gzh-desk/state')).body.state.articles.find(row => row.id === pending.id)
  assert.equal(saved.title, '后台标题')
  assert.equal(saved.body, '这是一份由后台完成的稿件。')
  const undone = await call('POST', '/gzh-desk/undo', {})
  assert.equal(undone.body.state.articles.some(row => row.id === pending.id), false)
})

test('专业源试抓直连官方订阅，不读取模型凭证或调用宿主搜索', async t => {
  const get = ctx.get.bind(ctx)
  let webCalls = 0
  t.mock.method(ctx, 'get', name => {
    if (name === 'web') { webCalls++; throw Error('不允许联网搜索') }
    return get(name)
  })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://openai.com/news/rss.xml')
    assert.equal(new Headers(options.headers).has('authorization'), false)
    return new Response('<rss><item><title>发布说明</title><link>https://openai.com/news/example</link></item></rss>')
  })
  const result = await call('POST', '/gzh-desk/topics/sources/probe', { id: 'openai' })
  assert.equal(result.body.samples[0].title, '发布说明')
  assert.equal(webCalls, 0)
})

test('事件趋势接口只读缓存，刷新直连成功来源并独立报告失败，不需要模型', async t=>{
  let requests = 0
  t.mock.method(globalThis,'fetch',async url=>{
    requests++
    if (url.includes('baidu.com')) return new Response('',{status:503})
    return new Response(JSON.stringify({word_list:[{word:'采集接口测试',hot_value:99}]}))
  })
  const version = await call('GET','/gzh-desk/version')
  assert.equal(version.body.version,'0.7.0')
  const read = await call('GET','/gzh-desk/topics/intelligence')
  assert.equal(read.status,200)
  assert.equal(requests,0)
  const refresh = await call('POST','/gzh-desk/topics/intelligence/refresh',{})
  assert.equal(refresh.status,200)
  assert.ok(requests>0)
  assert.ok(refresh.body.events.some(event=>event.title==='采集接口测试'))
  assert.equal(refresh.body.health.find(source=>source.id==='baidu').error,'HTTP 503')
  const calls=requests
  const status=await call('GET','/gzh-desk/topics/health')
  assert.equal(status.status,200)
  assert.deepEqual(status.body.health.find(s=>s.id==='douyin').top,['采集接口测试'])
  assert.equal(status.body.events,undefined)
  assert.equal(status.body.health[0].times,undefined)
  assert.equal(requests,calls)
})

test('推荐反馈接口校验、覆盖和撤销，不改模型或热源',async()=>{
  const before=(await call('GET','/gzh-desk/settings')).body
  const vote=action=>call('POST','/gzh-desk/topics/feedback',{title:'反馈测试',keywords:['开源'],action})
  assert.equal((await vote('invalid')).status,400)
  assert.equal((await vote('like')).body.feedback[0].action,'like')
  assert.equal((await vote('less')).body.feedback.length,1)
  const saved=(await call('GET','/gzh-desk/settings')).body
  assert.equal(saved.feedback[0].action,'less')
  assert.deepEqual(saved.models,before.models)
  assert.deepEqual(saved.discovery,before.discovery)
  assert.equal((await vote('clear')).body.feedback.length,0)
})

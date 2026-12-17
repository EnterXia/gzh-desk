import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const { Radar, shouldRun } = await import('../src/radar.js')

/** 热榜抓取器：测试里不出网。两个源各一条，合成两条。 */
/** 每个源给一条不一样的，方便断言聚合顺序；不认识的源回空。 */
const hotFetch = async spec => ({
  baidu: JSON.stringify({ data: { cards: [{ content: [{ content: [{ word: '百度条目' }] }] }] } }),
  toutiao: JSON.stringify({ data: [{ Title: '头条条目', HotValue: 8 }] }),
  douyin: JSON.stringify({ word_list: [{ word: '抖音条目', hot_value: 9 }] }),
  ithome: JSON.stringify({ newslist: [{ title: 'IT之家条目', hitcount: 7 }] }),
  sspai: JSON.stringify({ data: [{ id: 1, title: '少数派条目' }] }),
  douban: JSON.stringify({ subjects: [{ title: '豆瓣条目', rate: '8.1' }] }),
}[spec.id] ?? '{}')

const home = await mkdtemp(join(tmpdir(), 'gzh-radar-'))
process.env.DSH_HOME = home

/** 本地时间造时间戳，跨时区跑测试也稳定。 */
const at = (day, hour = 9, minute = 0) => new Date(2026, 11, day, hour, minute, 0).getTime()

test('没开自动就不跑', () => {
  assert.equal(shouldRun({ auto: false, mode: 'daily' }, null, at(13)), false)
  assert.equal(shouldRun(undefined, at(12), at(13)), false)
})

test('每天一轮：跨天就跑，同一天内跑过就不再跑', () => {
  const settings = { auto: true, mode: 'daily' }
  assert.equal(shouldRun(settings, null, at(13, 9)), true)
  assert.equal(shouldRun(settings, new Date(at(13, 0)).toISOString(), at(13, 23)), false)
  assert.equal(shouldRun(settings, new Date(at(12, 23)).toISOString(), at(13, 0, 5)), true)
  assert.equal(shouldRun(settings, new Date(at(13, 9)).toISOString(), at(14, 0, 1)), true)
  // 系统时间乱跳、存了坏值，宁可重跑一次
  assert.equal(shouldRun(settings, 'not-a-date', at(13)), true)
})

test('间隔模式按小时算，0 和过大的值都夹回 1..168', () => {
  const settings = { auto: true, mode: 'interval', hours: 6 }
  const noon = at(13, 12)
  assert.equal(shouldRun(settings, new Date(at(13, 7)).toISOString(), noon), false)
  assert.equal(shouldRun(settings, new Date(at(13, 5)).toISOString(), noon), true)
  assert.equal(shouldRun({ auto: true, mode: 'interval', hours: 0 }, new Date(at(13, 11, 30)).toISOString(), noon), false)
  assert.equal(shouldRun({ auto: true, mode: 'interval', hours: 0.2 }, new Date(at(13, 10, 30)).toISOString(), noon), true)
  // 999 小时夹到 168 小时（7 天）：4 天没到，9 天到了
  assert.equal(shouldRun({ auto: true, mode: 'interval', hours: 999 }, new Date(at(6, 12)).toISOString(), at(10, 12)), false)
  assert.equal(shouldRun({ auto: true, mode: 'interval', hours: 999 }, new Date(at(1, 12)).toISOString(), at(10, 12)), true)
  // 认不出来的 mode 当每天一轮处理
  assert.equal(shouldRun({ auto: true, mode: 'nope' }, new Date(at(12, 9)).toISOString(), at(13, 9)), true)
})

test('Radar.tick 到了点但没有 topics 模型时安静跳过', async () => {
  const settings = { get: async () => ({ discovery: { auto: true, hours: 1, direction: 'general' } }) }
  const store = { read: async () => ({}) }
  const radar = new Radar({ ctx: { get: () => null }, store, settings, fetchText: hotFetch })
  assert.equal(await radar.tick(at(13)), null)
  assert.equal(radar.snapshot('general').running, false)
  assert.deepEqual(radar.snapshot('general').topics, [])
})

test('Radar.tick 没开自动就不读状态', async () => {
  let reads = 0
  const settings = { get: async () => { reads += 1; return { discovery: { auto: false, mode: 'daily' } } } }
  const store = { read: async () => { throw new Error('不该读状态') } }
  const radar = new Radar({ ctx: { get: () => null }, store, settings, fetchText: hotFetch })
  assert.equal(await radar.tick(at(13)), null)
  assert.equal(reads, 1)
})

test.after(async () => { await rm(home, { recursive: true, force: true }) })

test('Radar.run 在模型失败时保留错误，不吞掉上一次的候选来源', async () => {
  const settings = { get: async () => ({ discovery: { auto: false, hours: 6, direction: 'general' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx: { get: () => null }, store, settings, fetchText: hotFetch })
  await assert.rejects(() => radar.run({ count: 3 }), /模型/)
  const snapshot = radar.snapshot('general')
  assert.equal(snapshot.ok, false)
  assert.equal(snapshot.running, false)
  assert.match(snapshot.error, /模型/)
  assert.deepEqual(snapshot.topics, [])
})

/** 用提示词里有没有「养生」来判断这一轮是哪个方向，验证每个方向各存一份结果。 */
function directionCtx({ delay = 0 } = {}) {
  const started = []
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          prepareCall: async (config) => ({
            config,
            stream: async function* (input) {
              /* callModel 把提示放在 stream 的参数里，不在 prepareCall 的 config 上。 */
              const prompt = [
                input?.system ?? '',
                ...(input?.messages ?? []).map(row => (typeof row.content === 'string'
                  ? row.content
                  : (row.content ?? []).map(part => part.text ?? '').join(''))),
              ].join('\n')
              started.push(prompt)
              if (delay) await new Promise(resolve => setTimeout(resolve, delay))
              const title = /健康养生/.test(prompt) ? '养生题' : '科技题'
              yield { type: 'text-delta', text: `{"topics":[{"title":"${title}","heat":4}]}` }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        }
      }
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p', model: 'm' }) }
      return null
    },
  }
  return { ctx, started }
}

test('Radar 每个方向各存一份结果，不互相覆盖', async () => {
  const { ctx } = directionCtx()
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'ai' } }) }
  const store = { read: async () => ({ profile: { vertical: 'AI' }, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  await radar.run({ direction: 'health', count: 3 })
  assert.deepEqual(radar.snapshot('health').topics.map(row => row.title), ['养生题'])
  assert.deepEqual(radar.snapshot('ai').topics, [])
  await radar.run({ direction: 'ai', count: 3 })
  assert.deepEqual(radar.snapshot('ai').topics.map(row => row.title), ['科技题'])
  const overview = radar.overview()
  assert.equal(overview.find(row => row.direction === 'health').count, 1)
  assert.equal(overview.find(row => row.direction === 'ai').count, 1)
})

test('同一个方向并发点两次只跑一轮，不同方向各跑各的', async () => {
  const { ctx, started } = directionCtx({ delay: 20 })
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'ai' } }) }
  const store = { read: async () => ({ profile: { vertical: 'AI' }, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  const [a, b] = await Promise.all([
    radar.run({ direction: 'health', count: 3 }),
    radar.run({ direction: 'health', count: 3 }),
  ])
  assert.equal(started.length, 5)
  assert.equal(a.topics[0].title, b.topics[0].title)
  assert.equal(a.ok, true)
  assert.equal(a.direction, 'health')
  assert.equal(a.source, 'manual')
  const other = await radar.run({ direction: 'ai', count: 3 })
  assert.equal(started.length, 10)
  assert.equal(other.direction, 'ai')
})

test('扫描过程中把阶段和检索词推出来，页面才能显示在转圈', async () => {
  const { ctx } = directionCtx({ delay: 15 })
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'health' } }) }
  const store = { read: async () => ({ profile: { vertical: '养生' }, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  const running = radar.run({ direction: 'health', count: 3 })
  await new Promise(resolve => setTimeout(resolve, 1))
  const mid = radar.snapshot('health')
  assert.equal(mid.running, true)
  assert.equal(mid.phase, 'planner')
  assert.deepEqual(mid.queries, ['百度热搜榜 养生 今天', '头条热榜 健康 今天'])
  await running
  assert.equal(radar.snapshot('health').running, false)
  assert.equal(radar.snapshot('health').phase, null)
})

test('Radar.tick 按设置里的方向跑一轮', async () => {
  const { ctx, started } = directionCtx()
  const settings = { get: async () => ({ discovery: { auto: true, mode: 'daily', useWeb: false, direction: 'health' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  const result = await radar.tick(at(13))
  assert.equal(started.length, 5)
  assert.equal(result.direction, 'health')
  assert.equal(result.source, 'auto')
})

test('已经跑过一轮的方向，同一天不再自动跑', async () => {
  const { ctx, started } = directionCtx()
  const settings = { get: async () => ({ discovery: { auto: true, mode: 'daily', useWeb: false, direction: 'health' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  await radar.run({ direction: 'health', source: 'auto' })
  // run() 记的是真实时间；这里的断言写死在 12 月 13 日，跨过零点就会假失败，
  // 所以把 lastAt 换成同一天的可控值——测的是「同一天不再跑」，不是「今天几号」。
  radar.states.get('health').lastAt = new Date(at(13, 1)).toISOString()
  assert.equal(await radar.tick(at(13, 20)), null)
  assert.equal(started.length, 5)
  assert.ok(await radar.tick(at(14, 8)))
  assert.equal(started.length, 10)
})

test('扫描时先把 sources 阶段推出来，页面靠它转第一圈', async () => {
  const { ctx } = directionCtx({ delay: 15 })
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'health' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  const phases = []
  radar.states.set('health', { ...radar.stateOf('health'), phase: null })
  const running = radar.run({ direction: 'health', count: 3 })
  // 抓榜是异步的，等它把 hotlist 塞进来
  await new Promise(resolve => setTimeout(resolve, 1))
  phases.push(radar.snapshot('health').phase)
  await running
  assert.equal(phases[0], 'planner')
  assert.equal(radar.snapshot('health').hotlist.count, 6)
})

test('一轮结束后快照里带热榜明细，页面不用再单独请求', async () => {
  const { ctx } = directionCtx()
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'ai' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: hotFetch })
  const done = await radar.run({ direction: 'ai', count: 3 })
  assert.equal(done.hotlist.used, true)
  assert.deepEqual(done.hotlist.items.map(row => row.title), ['百度条目', '头条条目', '抖音条目', 'IT之家条目', '少数派条目', '豆瓣条目'])
  assert.ok(done.hotlist.reports.every(row => row.ok))
  assert.equal(done.hotlist.reports.length, 6)
})

test('抓榜全挂也要照常出候选，快照里留着失败原因', async () => {
  const { ctx } = directionCtx()
  const settings = { get: async () => ({ discovery: { auto: false, useWeb: false, direction: 'ai' } }) }
  const store = { read: async () => ({ profile: {}, ideas: [], dnAs: [] }) }
  const radar = new Radar({ ctx, store, settings, fetchText: async () => { throw new Error('HTTP 403') } })
  const done = await radar.run({ direction: 'ai', count: 3 })
  assert.equal(done.ok, true)
  assert.equal(done.hotlist.count, 0)
  assert.equal(done.topics.length, 1)
  assert.match(done.hotlist.reports[0].error, /403/)
})

test('还没扫过的方向，快照里 hotlist 是 null 而不是空对象', () => {
  const radar = new Radar({ ctx: { get: () => null }, store: { read: async () => ({}) }, settings: { get: async () => ({}) } })
  assert.equal(radar.snapshot('health').hotlist, null)
})

test('仅开启每小时采集不调用模型，旧版允许联网也不会让推荐自动调用宿主搜索', async () => {
  let samples = 0, searches = 0
  const {ctx,started} = directionCtx({delay:1})
  const get = ctx.get.bind(ctx)
  ctx.get = name=>name==='web' ? {search:async()=>{searches++;return []}} : get(name)
  const settings = {get:async()=>({discovery:{auto:false,sampleHourly:true,useWeb:true,direction:'ai'}})}
  const store = {read:async()=>({profile:{},ideas:[],dnAs:[]})}
  const radar = new Radar({ctx,store,settings,collector:{sample:async()=>{samples++}}})
  for (const minute of [0,15,60]) await radar.tick(at(13,9,minute))
  assert.equal(samples,2)
  assert.equal(started.length,0)
  const manual = new Radar({ctx,store,settings,fetchText:hotFetch})
  const [result] = await Promise.all(['咖啡','露营'].map(keywords=>manual.run({keywords})))
  assert.deepEqual(result.web.supplement,{enabled:false,count:0})
  assert.equal(started.length,10)
  assert.equal(searches,0)
  settings.get = async()=>({discovery:{useWeb:true,supplementWeb:true,direction:'ai'}})
  await manual.run({keywords:'咖啡'})
  assert.ok(searches>0)
})

test('重启恢复推荐、相同条件不重复计费、强制重跑、关键词隔离及历史删除',async t=>{
  const {RecommendationHistory}=await import('../src/modules/topics/recommendation-history.js')
  const dir=await mkdtemp(join(tmpdir(),'gzh-recs-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const {ctx,started}=directionCtx()
  const state={activeDnaId:'A',ideas:[],dnAs:[]}
  const settings={get:async()=>({discovery:{direction:'ai',useWeb:false,count:3,keywords:'芯片'}})}
  const create=()=>new Radar({ctx,store:{read:async()=>state},settings,fetchText:hotFetch,history:new RecommendationHistory(join(dir,'history.json'))})
  const result=await create().run()
  const radar=create()
  const restored=await radar.latest('ai')
  assert.equal(restored.recordId,result.recordId)
  assert.equal(restored.activity,undefined)
  assert.equal((await radar.run()).cached,true)
  assert.equal(started.length,5)
  const fresh=await radar.run({force:true})
  assert.notEqual(fresh.recordId,result.recordId)
  await radar.run({keywords:'机器人'})
  assert.equal(started.length,15)
  assert.equal((await radar.history.list('A')).length,3)
  assert.equal((await radar.latest('ai','芯片')).recordId,fresh.recordId)
  state.activeDnaId='B'
  assert.equal((await radar.latest('ai')).topics.length,0)
  await assert.rejects(()=>radar.removeRecord(fresh.recordId),/不存在/)
  state.activeDnaId='A'
  await radar.removeRecord(fresh.recordId)
  assert.equal((await create().latest('ai')).recordId,result.recordId)
})

test('历史文件损坏时允许推荐，提示保存失败并保留原文件',async t=>{
  const {RecommendationHistory}=await import('../src/modules/topics/recommendation-history.js')
  const dir=await mkdtemp(join(tmpdir(),'gzh-recs-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=join(dir,'history.json')
  await writeFile(file,'[null]')
  const {ctx}=directionCtx()
  const store={read:async()=>({ideas:[],dnAs:[]})}
  const settings={get:async()=>({discovery:{direction:'ai'}})}
  const radar=new Radar({ctx,store,settings,fetchText:hotFetch,history:new RecommendationHistory(file)})
  assert.equal((await radar.latest('ai')).topics.length,0)
  const result=await radar.run()
  assert.ok(result.topics.length)
  assert.match(result.saveWarning,/未能写入/)
  assert.equal(await readFile(file,'utf8'),'[null]')
})

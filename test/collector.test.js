import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Collector } from '../src/modules/topics/collector.js'
import { groupEvents } from '../src/modules/topics/events.js'
import { resolveSources, readBoard, fetchHotlist } from '../src/sources.js'
import { writingTopic } from '../shared/writing-topic.js'

const settings = { enabled:{github:true} }
const github = resolveSources(settings).find(s => s.id==='github')
const hour = 3600000
const response = (stars=1,reverse=false) => {
  const items = ['a','b'].map(name=>({full_name:'owner/'+name,html_url:'https://github.com/owner/'+name,stargazers_count:stars}))
  return JSON.stringify({items:reverse ? items.reverse() : items})
}
async function setup(t,fetchText) {
  const root = await mkdtemp(join(tmpdir(),'gzh-cache-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  let at = Date.UTC(2026,0,1)
  const restart = () => new Collector({root,now:()=>at,fetchText})
  return { collector:restart(), root, restart, advance:h=>{at+=h*hour} }
}

test('榜单与推荐合并请求，搜索隔离且不落盘，过期返回旧值并在后台更新',async t=>{
  let count = 0, release
  const {collector,root,advance} = await setup(t,async spec=>{
    count++
    if (count===3) await new Promise(resolve=>{release=resolve})
    return new URL(spec.url).searchParams.get('q')==='私有词' ? '{"items":[]}' : response(count)
  })
  const board = () => readBoard(settings,'github',undefined,'',{collector})
  const [a,b] = await Promise.all([board(),fetchHotlist({sources:[github],collector})])
  assert.equal(a.items[0].stars,1)
  assert.equal(b.items[0].stars,1)
  assert.equal((await board()).cached,true)
  assert.equal(count,1)
  assert.equal((await collector.collect(github,{query:'私有词'})).rows.length,0)
  assert.equal((await readdir(root)).length,1)
  advance(0.26)
  const stale = await board()
  assert.equal(stale.stale,true)
  assert.equal(stale.items[0].stars,1)
  const waiting = collector.collect(github,{force:true})
  release()
  assert.equal((await waiting).rows[0].stars,3)
  assert.equal(count,3)
})

test('解析失败保留旧榜与时间，失败退避，重启和手动恢复后状态正确',async t=>{
  let raw = response()
  const {collector,restart,advance} = await setup(t,async()=>raw)
  const first = await collector.collect(github)
  advance(1)
  raw = '<html>verify</html>'
  const failed = await collector.collect(github,{force:true})
  assert.equal(failed.fetchedAt,first.fetchedAt)
  assert.equal(failed.stale,true)
  assert.match(failed.error,/JSON/)
  const next = restart()
  assert.equal((await next.collect(github)).rows.length,2)
  assert.equal((await next.dashboard([github])).health[0].failures,1)
  raw = response(6)
  const restored = await next.dashboard([github],true)
  assert.equal(restored.health[0].failures,0)
  assert.equal(restored.events[0].stars,6)
  assert.deepEqual(await next.dashboard([]),{events:[],health:[]})
})

test('GitHub 从历史快照计算增减，缺样本不算增长，排名独立于 Star',async t=>{
  let raw = response(100)
  const {collector,restart,advance} = await setup(t,async()=>raw)
  const initial = (await collector.collect(github)).rows[0]
  assert.equal(initial.day,null)
  assert.equal(initial.rankChange,null)
  advance(24)
  raw = response(97,true)
  const second = (await collector.collect(github,{force:true})).rows[1]
  assert.equal(second.day,-3)
  assert.equal(second.rankChange,-1)
  assert.equal(second.week,null)
  advance(144)
  raw = response(180)
  const week = (await restart().collect(github,{force:true})).rows[0]
  assert.equal(week.firstSeen,initial.firstSeen)
  assert.equal(week.day,null)
  assert.equal(week.week,80)
})

test('跨源归并保留原文，版本号不同的事件和不同锚点不误合并',()=>{
  const row = (sourceId,title,link)=>({sourceId,sourceName:sourceId,title,link,rank:1,firstSeen:10})
  const events = groupEvents([
    row('a','大模型工具 2.0 正式发布','https://a.test/post?utm_source=a'),
    row('b','大模型工具 2.0 正式发布！','https://b.test/post'),
    row('c','另一篇标题','https://a.test/post'),
    row('d','大模型工具 2.1 正式发布','https://b.test/post#update'),
  ])
  assert.equal(events.length,2)
  assert.equal(events[0].sourceCount,3)
  assert.equal(writingTopic(events[0]).references[1].url,'https://b.test/post')
})

test('同一小时的新上榜保留上一批基线，重启后可读取，首次整榜不标新',async t=>{
  let raw=response()
  const {collector,restart,advance}=await setup(t,async()=>raw)
  const initial=await collector.dashboard([github],true)
  assert.ok(initial.events.every(e=>!e.debut))
  advance(0.25)
  raw=response().replaceAll('owner/b','owner/c')
  const next=await collector.dashboard([github],true)
  assert.deepEqual(next.events.filter(e=>e.debut).map(e=>e.title),['owner/c'])
  const restored=await restart().dashboard([github])
  assert.equal(restored.health[0].times.length,2)
  assert.deepEqual(restored.events.find(e=>e.debut).entries[0].ranks,[null,2])
  assert.deepEqual(restored.health[0].top,['owner/a','owner/c'])
  advance(25)
  const expired=await collector.dashboard([github],true)
  assert.ok(expired.events.every(e=>!e.debut))
})

test('读取状态不发起抓取，只暴露启用来源的前三条，旧数据超出七天不绘制',async t=>{
  let calls=0
  const {collector,advance}=await setup(t,async()=>{calls++;return response()})
  const before=await collector.status([github])
  assert.equal(calls,0)
  assert.deepEqual(before.health[0].top,[])
  await collector.collect(github)
  advance(169)
  const report=await collector.dashboard([github])
  assert.equal(calls,1)
  assert.equal(report.health[0].stale,true)
  assert.deepEqual(report.health[0].times,[])
  assert.equal(report.events[0].simultaneous,0)
  assert.deepEqual((await collector.status([])).health,[])
})

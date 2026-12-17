import test from 'node:test'
import assert from 'node:assert/strict'
import { publicationDate, publicationInfo } from '../shared/publication.js'
import { boardTopic, recommendation } from '../shared/writing-topic.js'
import { parseHotItems } from '../src/sources.js'

test('发布时间识别秒、毫秒、时区和日期，忽略无效日期',()=>{
  const iso = '2026-12-16T08:23:00.000Z'
  for (const value of [Date.parse(iso),String(Date.parse(iso)/1000),'2026-12-16T16:23:00+08:00','Wed, 16 Dec 2026 08:23:00 GMT']) {
    assert.equal(publicationDate(value),iso)
  }
  assert.equal(publicationDate('2026/5/3'),'2026-05-03')
  for (const value of ['2026-02-30',null,0,'刚刚']) assert.equal(publicationDate(value),'')
})

test('优先展示原文发布时间，只比较该选题引用的资料，不拿扫描时间或模型日期当发布时间',()=>{
  const result = { generatedAt:'2026-12-16',web:{sources:['2026-12-11','2026-12-15','2026-12-16'].map((publishedAt,i)=>({publishedAt,url:'https://example.org/'+i}))}}
  const row = {title:'推荐',hot:'原文',publishedAt:'2026-12-16'}
  assert.equal(publicationInfo(recommendation(row,result)),null)
  row.basis=['2','1']
  assert.deepEqual(publicationInfo(recommendation(row,result)),{label:'最新参考资料发布',date:'2026-12-15'})
  const items=parseHotItems('[{"title":"原文","publish_time":"2026-12-10"},{"title":"上榜","updatedAt":"2026-12-16"}]',{title:'title'})
  result.hotlist={items}
  assert.deepEqual(publicationInfo(recommendation(row,result)),{label:'原文发布',date:'2026-12-10'})
  assert.equal(boardTopic(items[0],'热榜').publishedAt,'2026-12-10')
  assert.equal(publicationInfo(boardTopic(items[1],'热榜')),null)
})

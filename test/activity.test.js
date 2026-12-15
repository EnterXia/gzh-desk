import test from 'node:test'
import assert from 'node:assert/strict'
import { calendar, participation, activityRows } from '../client/activity.js'
import { applyOps, makeArticle } from '../src/ops.js'

const time = day => +new Date(2026,11,day,12)
const stamp = day => new Date(time(day)).toISOString()

test('周日开周，月历对齐星期并覆盖闰日', () => {
  assert.deepEqual(calendar(new Date(2026,0,1),'week').slice(2,5), ['2025-12-30','2025-12-31','2026-01-01'])
  const month = calendar(new Date(2024,1,1),'month')
  assert.equal(month[4],'2024-02-01')
  assert.equal(month.at(-1),'2024-02-29')
})

test('按参与日筛选角色，保留重写前及重试的活动，按稿件去重', () => {
  const activity = participation({steps:{draft:{started:time(12),versions:[{started:time(11)}]}}})
  const days = participation({activity,steps:{reader:{started:time(15)}}})
  const records = new Map([['a',{days}]])
  const rows = (role,dates) => activityRows([{id:'a'}],records,role,dates)
  assert.equal(rows('draft',['2026-12-15']).length,0)
  assert.equal(rows('draft',['2026-12-11']).length,1)
  assert.equal(rows('chief',null).length,1)
  assert.deepEqual(rows('',null)[0].participants,['draft','reader'])
  assert.equal(activity['2026-12-15'],undefined)
})

test('空白稿和排期不占用写作日，同日多次正文修改只记一次', () => {
  const article = makeArticle({title:'稿件'}, {},stamp(10))
  const articles = [article]
  const rows = () => activityRows(articles,new Map(),'',null)
  assert.equal(rows().length,0)
  for (const day of [11,11,13]) {
    applyOps({articles},[{type:'article.update',id:article.id,patch:{body:article.body+'字'}}],stamp(day))
  }
  applyOps({articles},[{type:'article.schedule',id:article.id}],stamp(15))
  assert.deepEqual(rows()[0].dates,['2026-12-11','2026-12-13'])
  assert.equal(article.writingTimes.length,2)
})

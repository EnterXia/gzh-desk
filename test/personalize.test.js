import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assess, authorContext, duplicateOf, feedbackEntry, rankTopics, trendContext, evidence } from '../src/modules/topics/personalize.js'
import { Settings } from '../src/settings.js'
import { recommendation } from '../shared/writing-topic.js'

const title='新一代开源模型正式发布'
const row={title:'新一代开源模型正式发布，如何选择？',hot:title,basis:['[1]'],keywords:['开源模型'],assessment:{score:80}}
const rows=['a','b','c'].map((id,i)=>({title,sourceId:id,sourceName:id,rank:i+1,rankChange:i===2?50:3,link:'https://'+id+'.test/news',firstSeen:10,stale:i===2}))
const refs=rows.map(r=>({title,url:r.link}))
test('多源报道在榜单去重后仍能补全证据，过期缓存不计入上升幅度',()=>{
  const events=trendContext(rows,[rows[0]])
  const enriched=evidence(row,refs,events)
  assert.equal(enriched.row.trend.sourceCount,2)
  assert.equal(enriched.row.trend.rise,3)
  assert.equal(enriched.row.trend.platform,'a')
  assert.equal(recommendation(enriched.row,{web:{sources:refs}}).references[1].url,refs[1].url)
  assert.equal(evidence({...row,hot:'',basis:['1e0']},refs,events).row.trend,undefined)
  assert.equal(trendContext(rows,[]).length,0)
})

test('分项评分不推测日期、过滤重复材料、限制模型分数范围',()=>{
  const now=Date.parse('2026-12-10T00:00:00Z')
  const ref={...refs[0],publishedAt:'2026-12-09T20:00:00Z',snippet:'摘要'}
  const value=assess({fit:130,reach:80},[ref,ref],now)
  assert.deepEqual(value.dimensions,{freshness:100,fit:100,reach:80,evidence:60})
  assert.equal(value.score,85)
  assert.equal(assess(null,[],now).score,null)
  assert.deepEqual(assess({fit:50,reach:60},[],now).dimensions,{freshness:null,fit:50,reach:60,evidence:0})
  assert.equal(assess({score:88},[ref],now-86400000).dimensions.freshness,null)
})

test('相近历史稿和同一热点提醒，保留不同切口，趋势与反馈影响排序',()=>{
  const another={...row,title:'周末徒步路线',hot:'',keywords:['户外']}
  const duplicate=duplicateOf(row,[{title:'新一代开源模型正式发布，如何选型？'}])
  assert.equal(duplicate.reason,'标题相近')
  assert.equal(duplicateOf(row,[{title:'其他切口',topic:{hot:title}}]).reason,'同一热点')
  assert.equal(duplicateOf(row,[another]),null)
  const first=(rows,feedback=[])=>rankTopics(rows,[],feedback,1)[0].title
  assert.equal(first([{...row,duplicate},another]),another.title)
  assert.equal(first([another,{...row,trend:{signal:2}}]),row.title)
  const vote={title:'我关注的模型',keywords:['开源模型']}
  assert.equal(first([row,another],[{...vote,action:'less'}]),another.title)
  assert.equal(first([another,row],[{...vote,action:'like'}]),row.title)
  assert.equal(first([row,another],[{...vote,action:'like'},{...row,action:'dismiss'}]),another.title)
})
test('反馈按作者保存，重启后仍可撤销，历史只提交标题与标签',async t=>{
  const root=await mkdtemp(join(tmpdir(),'gzh-preferences-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=join(root,'settings.json')
  const settings=new Settings(file)
  const vote=feedbackEntry({...row,dnaId:'a',action:'like'})
  await Promise.all([settings.save({},vote),settings.save({discovery:{keywords:'新方向'}}),
    settings.save({},{...vote,dnaId:'b',action:'less'})])
  const reopened=new Settings(file)
  const saved=await reopened.get()
  const context=authorContext([{title,dnaId:'a',body:'私密正文'},{title:'其他',dnaId:'b'}],'a',saved.feedback)
  assert.deepEqual(context.history,[{title,tags:[]}])
  assert.deepEqual(context.preferences,[vote])
  assert.equal(saved.discovery.keywords,'新方向')
  const cleared=await reopened.save({},{...vote,action:'clear'})
  assert.equal(cleared.feedback.length,1)
  assert.equal(cleared.feedback[0].dnaId,'b')
})

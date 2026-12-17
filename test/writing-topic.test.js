import test from 'node:test'
import assert from 'node:assert/strict'
import { boardTopic, recommendation } from '../shared/writing-topic.js'
import { applyOps } from '../src/ops.js'
import { migrateState } from '../src/seed.js'
import { blankDraft, editBlankDraft } from '../client/blank-draft.js'

const source = {title:'一篇参考',url:'https://example.org/1',snippet:'一段参考摘要'}
const row = {title:'更新之后值得换吗',hot:'新版本',source:'科技榜',angle:'角'.repeat(350),why:'近期发布',audience:'普通读者',keywords:['版本','更新'],heat:4,basis:['2','99']}
const result = {web:{sources:[{url:'https://example.org/not-used'},source]},hotlist:{items:[{title:'新版本发布',link:'https://example.org/hot'}]}}

test('推荐直接创作或经过话题库都保留完整角度、热点及对应材料',()=>{
  for (const direct of [true,false]) {
    const state={articles:[],ideas:[]}
    const idea=recommendation(row,result)
    const [created]=applyOps(state,[{type:direct?'idea.begin':'idea.add',idea}])
    if (!direct) applyOps(state,[{type:'idea.toArticle',id:created.id}])
    const article=state.articles[0]
    assert.deepEqual(article.topic,idea)
    assert.equal(article.topic.hot,'新版本发布')
    assert.equal(article.topic.angle.length,350)
    assert.deepEqual(article.topic.references.map(r=>r.url),[source.url])
    applyOps(state,[{type:'idea.delete',id:state.ideas[0].id}])
    assert.equal(article.topic.why,row.why)
    assert.equal(article.body,'')
  }
})

test('选择榜单只更新素材；正文开始后热点锁定，换题和移除都不覆盖正文',()=>{
  const topic=boardTopic({title:'榜单条目',rank:2,heat:'10万',link:'https://example.org/post'},'榜单')
  const draft=blankDraft({})
  const op={type:'article.update',id:draft.id,patch:{topic}}
  const pending=editBlankDraft(draft,[op])
  assert.equal(pending.ops,undefined)
  const state={articles:[]}
  applyOps(state,editBlankDraft(pending.draft,[{...op,patch:{body:'手写段落'}}]).ops)
  assert.deepEqual(state.articles[0].topic,topic)
  for (const next of [recommendation(row,result),null]) {
    assert.throws(()=>applyOps(state,[{...op,patch:{topic:next}}]),/正文已开始，热点已锁定/)
    assert.deepEqual(state.articles[0].topic,topic)
    assert.equal(state.articles[0].body,'手写段落')
  }
})

test('还没有正文的稿件可以更换或移除热点',()=>{
  const first=boardTopic({title:'第一篇选题',rank:1,heat:'10万'},'榜单')
  const next=boardTopic({title:'换一个选题',rank:2,heat:'8万'},'榜单')
  const state={articles:[],ideas:[]}
  const [created]=applyOps(state,[{type:'idea.begin',idea:first}])
  assert.equal(state.articles[0].body,'')
  applyOps(state,[{type:'article.update',id:created.id,patch:{topic:next}}])
  assert.deepEqual(state.articles[0].topic,next)
  applyOps(state,[{type:'article.update',id:created.id,patch:{topic:null}}])
  assert.equal(state.articles[0].topic,null)
  assert.equal(state.articles[0].topicDetached,true)
})

test('旧稿丢失热点时按同标题、同时创建的选题补回，手动移除后不再带回',()=>{
  const topic=boardTopic({title:'一篇旧稿',rank:1,heat:'12万'},'榜单')
  const state={
    profile:{},
    articles:[{id:'art_old',title:topic.title,status:'drafting',createdAt:'2026-12-16T02:18:45.654Z',updatedAt:'2026-12-16T02:18:45.654Z'}],
    ideas:[{...topic,id:'idea_old',status:'used',createdAt:'2026-12-16T02:18:41.883Z'}],
  }
  const migrated=migrateState(state)
  assert.deepEqual(migrated.articles[0].topic,topic)
  applyOps(migrated,[{type:'article.update',id:'art_old',patch:{topic:null}}])
  assert.equal(migrated.articles[0].topic,null)
  const reloaded=migrateState(structuredClone(migrated))
  assert.equal(reloaded.articles[0].topic,null)
  assert.equal(reloaded.articles[0].topicDetached,true)
})

test('推荐来源已包含热搜来源时去重，双向包含都只保留更长的一条',()=>{
  const hitResult={...result,hotlist:{items:[{title:'新版本',link:'https://example.org/hot',sourceName:'IT之家'}]}}
  assert.equal(recommendation({...row,source:'检索材料 [13] + IT之家热榜'},hitResult).source,'检索材料 [13] + IT之家热榜')
  const longerHit={...result,hotlist:{items:[{title:'新版本',link:'https://example.org/hot',sourceName:'IT之家热榜'}]}}
  assert.equal(recommendation({...row,source:'IT之家'},longerHit).source,'IT之家热榜')
  assert.equal(recommendation({...row,source:'',hot:'新版本'},{...hitResult,hotlist:{items:[{title:'新版本',sourceName:'少数派'}]}}).source,'少数派')
})

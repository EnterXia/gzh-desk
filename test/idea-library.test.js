import test from 'node:test'
import assert from 'node:assert/strict'
import {applyOps} from '../src/ops.js'
import {migrateState} from '../src/seed.js'
import {similarIdeas,selectIdeas} from '../shared/idea-library.js'
import {eventIndex,baseline,changesSince} from '../src/modules/topics/tracking.js'

function execute(state,op) {return applyOps(state,[op])[0]}

test('重复建稿只打开已有稿件，写作、完成、归档和删除不丢稿',()=>{
  const state={ideas:[],articles:[]}
  const input={type:'idea.begin',idea:{title:'工具实测',angle:'比较成本'}}
  const {article,idea}=execute(state,input)
  assert.equal(execute(state,input).id,article.id)
  assert.equal(execute(state,{type:'idea.toArticle',id:idea.id}).id,article.id)
  assert.equal(state.articles.length,1)
  execute(state,{type:'article.update',id:article.id,patch:{status:'ready',title:'改了标题'}})
  assert.equal(idea.status,'used')
  execute(state,{type:'article.update',id:article.id,patch:{status:'review'}})
  assert.equal(idea.status,'writing')
  execute(state,{type:'article.publish',id:article.id})
  assert.equal(idea.status,'used')
  execute(state,{type:'idea.update',id:idea.id,patch:{status:'archived'}})
  execute(state,{type:'article.delete',id:article.id})
  assert.equal(idea.status,'archived')
  assert.equal(idea.articleId,null)
})

test('迁移仅绑定唯一同步创建的稿件，手动解绑后不再推断，关联不覆盖正文',()=>{
  const state={ideas:[],articles:[]}
  const {idea,article}=execute(state,{type:'idea.begin',idea:{title:'旧稿'}})
  delete idea.articleId
  idea.status='used'
  article.body='保留正文'
  const migrated=migrateState(state)
  assert.equal(idea.articleId,article.id)
  execute(migrated,{type:'idea.update',id:idea.id,patch:{articleId:null}})
  assert.equal(migrateState(migrated).ideas[0].articleId,null)
  execute(migrated,{type:'idea.update',id:idea.id,patch:{articleId:article.id}})
  assert.equal(idea.status,'writing')
  assert.equal(article.body,'保留正文')
  delete idea.articleId
  idea.status='used'
  state.articles.push({...article,id:'second'})
  assert.equal(migrateState(state).ideas[0].articleId,undefined)
})

test('相似选题合并归档原内容，已链接不同文章时拒绝合并',()=>{
  const state={ideas:[],articles:[]}
  const add=(suffix,url)=>execute(state,{type:'idea.add',idea:{title:'开发者如何比较模型成本'+suffix,tags:[suffix],link:url}}).idea
  const a=add('一','https://a.test'), b=add('二','https://b.test')
  assert.ok(similarIdeas(a,b))
  execute(state,{type:'idea.update',id:b.id,patch:{status:'research',notes:'采访记录',pinned:true}})
  execute(state,{type:'idea.merge',id:a.id,from:b.id})
  assert.equal(b.status,'archived')
  assert.equal(b.notes,'采访记录')
  assert.deepEqual(a.tags,['一','二'])
  assert.ok(a.pinned)
  assert.equal(a.references[0].url,b.link)
  const c=add('三','https://c.test')
  for (const idea of [a,c]) execute(state,{type:'idea.toArticle',id:idea.id})
  assert.throws(()=>execute(state,{type:'idea.merge',id:a.id,from:c.id}),/不同稿件/)
})

test('分类过滤组合搜索，置顶优先且不改原数组',()=>{
  const ideas=[{title:'模型 A',tags:['AI'],heat:5,assessment:{score:70}},{title:'模型 B',tags:['AI'],heat:2,assessment:{score:80}},{title:'C',pinned:true}]
  assert.deepEqual(selectIdeas(ideas,{tag:'AI',query:'模型',sort:'score'}),[ideas[1],ideas[0]])
  assert.deepEqual(selectIdeas(ideas,{sort:'heat'}),[ideas[2],ideas[0],ideas[1]])
})

test('收藏基线比较只在同一来源计算名次，保留来源变化和真实 Star 差值',()=>{
  const idea={link:'https://github.com/owner/repo?utm_source=test',title:'仓库'}
  const first={stars:100,entries:[{title:'仓库',link:'https://github.com/owner/repo',sourceId:'github',sourceName:'GitHub',rank:12}]}
  idea.tracking=baseline(idea,first)
  const next={stars:128,entries:[{sourceId:'a',sourceName:'新闻',rank:1,title:'报道'},{...first.entries[0],rank:6}]}
  assert.deepEqual(changesSince(idea,eventIndex([next])(idea)),['GitHub 上升 6 位','Star +28','新增来源 新闻'])
  assert.deepEqual(changesSince(idea,{entries:[next.entries[0]]}),['新增来源 新闻'])
  assert.deepEqual(changesSince(idea,null),[])
})

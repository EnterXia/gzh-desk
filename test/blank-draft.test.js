import test from 'node:test'
import assert from 'node:assert/strict'
import { blankDraft, editBlankDraft, hasContent } from '../client/blank-draft.js'
import { applyOps } from '../src/ops.js'
import { compose } from '../client/compose.js'

const empty = {title:'未命名文章',status:'drafting'}
test('未命名、空格、只选风格和栏目不会生成文章',()=>{
  const draft = blankDraft(empty)
  assert.equal(hasContent(draft),false)
  for (const patch of [{},{title:'  ',body:' \n',digest:' '},{column:'随笔',tags:['生活'],dnaId:'风格'}]) {
    const result = editBlankDraft(draft,[{type:'article.update',id:draft.id,patch}])
    assert.equal(result.ops,undefined)
    assert.equal(result.draft.id,draft.id)
  }
})
test('第一次写入内容保留配置，重复创建不会产生同 ID 的两篇文章',()=>{
  for (const patch of [{title:'自定标题'},{digest:'摘要'},{body:'正文',title:''},{cover:'gzh-desk/files/a.jpg'}]) {
    const draft = blankDraft({...empty,dnaId:'dna1'})
    const state = {articles:[]}
    const {ops} = editBlankDraft(draft,[patch.cover ? {type:'article.cover',id:draft.id,...patch} :
      {type:'article.update',id:draft.id,patch}])
    applyOps(state,ops)
    assert.equal(state.articles[0].dnaId,'dna1')
    assert.equal(state.articles[0].title,patch.title || empty.title)
    assert.throws(()=>applyOps(state,ops),/已存在/)
    assert.equal(state.articles.length,1)
  }
})
test('临时稿协作中断不落库，成稿与助手结果一次保存',async()=>{
  const draft = blankDraft(empty)
  const state = {articles:[]}
  await assert.rejects(compose(draft,'要求',async()=>{throw Error('中断')},()=>{}),/中断/)
  assert.equal(state.articles.length,0)
  const ops = await compose(draft,'要求',async({task})=>({
    engine:'model',text:'生成正文',data:{
      outline:{structure:[{heading:'起笔'}]},review:{summary:'通过',edits:[],blockers:[]},
      finalize:{titles:['成稿','标题二','标题三'],options:['摘要','摘要二','摘要三'],titleIndex:0,digestIndex:0},
      reader:{summary:'通过',edits:[],blockers:[]},
    }[task],
  }),()=>{})
  applyOps(state,editBlankDraft(draft,ops).ops)
  assert.equal(state.articles.length,1)
  assert.equal(state.articles[0].body,'生成正文')
  assert.equal(state.articles[0].assist.title.data.titles[0],'成稿')
})

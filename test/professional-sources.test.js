import test from 'node:test'
import assert from 'node:assert/strict'
import {professionalSources} from '../src/professional-sources.js'
import {sourceFetcher,readBoard,fetchHotlist,resolveSources} from '../src/sources.js'
import {safeQueries} from '../src/intelligence.js'

test('专业信息源统一开关，试读和榜单只显示指定站点的真实结果',async()=>{
 const queries=[]
 const ctx={get:name=>name==='web'?{search:async({query})=>{
   queries.push(query)
   return {sources:[{title:'官方更新',url:'https://openai.com/news/update',publishedAt:'2026-12-16'}, {title:'其他站转载',url:'https://other.org/repost'}]}
 }}:null}
 const config={enabled:{...Object.fromEntries(resolveSources().map(s=>[s.id,false])),openai:true}}
 const fetcher=sourceFetcher(ctx,()=>{throw Error('不应直接请求网页')})
 const board=await readBoard(config,'openai',fetcher)
 assert.equal(board.total,1)
 assert.equal(board.items[0].link,'https://openai.com/news/update')
 assert.equal(board.items[0].publishedAt,'2026-12-16')
 assert.match(board.notice,/不代表原站/)
 assert.match(queries[0],/^site:openai.com/)
 assert.equal(await readBoard({...config,enabled:{...config.enabled,openai:false}},'openai',fetcher),null)
 assert.equal(professionalSources.length,13)
 assert.deepEqual(safeQueries(['site:anthropic.com news'],['AI news'],[['OpenAI','openai.com']]),['AI news'])
})

test('专业检索未就绪时给出错误，其他源仍能交稿',async()=>{
 const result=await fetchHotlist({sources:[professionalSources[0],{id:'custom_ok',name:'榜',format:'text',url:'https://example.org'}],fetchText:sourceFetcher({get:()=>null},async()=> '一条真实榜单')})
 assert.equal(result.items.length,1)
 assert.match(result.reports[0].error,/联网搜索/)
})

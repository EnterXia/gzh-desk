import test from 'node:test'
import assert from 'node:assert/strict'
import {parseFeed,safeQueries,sourcePool} from '../src/intelligence.js'
import {discoverTopics} from '../src/topics.js'

test('订阅源解析保留原文、日期，检索词和材料池限制数量',()=>{
 const rows=parseFeed('<rss><item><title><![CDATA[New &amp; useful]]></title><link>https://example.org/1</link><pubDate>Wed, 16 Dec 2026 08:23:00 GMT</pubDate></item></rss>')
 assert.equal(rows[0].title,'New & useful')
 assert.ok(rows[0].publishedAt.startsWith('2026-12-16'))
 assert.deepEqual(safeQueries(['http://private','site:private.org secret'],['AI release']),['AI release'])
 assert.deepEqual(sourcePool([[{url:'a'},{url:'b'}],[{url:'a'},{url:'c'}]]).map(x=>x.url),['a','b','c'])
})

test('情报规划、分析、策划、评估和选题主编依次交稿，真实材料编号可追溯',async()=>{
 const roles=[],phases=[]
 const answers=[
  {queries:['site:github.com AI agent','AI official release'],reason:'官方与开源'},
  {events:[{event:'新项目',basis:[1],change:'发布'}]},
  {topics:[{title:'值得测试的项目',basis:[1],why:'有新材料'}]},
  {ratings:[{title:'值得测试的项目',score:88,reason:'适合工具实测',experiment:'跑一个真实任务',risk:'需要复现'}]},
  {titles:['值得测试的项目'],reason:'证据充分'},
 ]
 const ctx={get(name){
  if(name==='agentDefaultModel')return {currentSelection:()=>({provider:'test',model:'mock'})}
  if(name==='web')return {search:async()=>({sources:[{title:'项目发布',url:'https://github.com/example',publishedAt:'2026-12-16'}]})}
  if(name==='llm')return {prepareCall:async()=>({config:{},stream:async function*(r){
   roles.push(r);yield {type:'text-delta',text:JSON.stringify(answers[roles.length-1])}
  }})}
 }}
 const result=await discoverTopics(ctx,{state:{profile:{},activeDnaId:'a',dnAs:[{id:'a',name:'作者',domain:'AI',layers:{l3:{markdown:'规则'.repeat(1500)+'末尾规则'}}}],ideas:[]},discovery:{intelligence:true,useWeb:true,direction:'ai'},fetchText:async()=>'<rss/>',onPhase:p=>phases.push(p.phase)})
 assert.equal(roles.length,5)
 assert.deepEqual(result.activity.map(r=>r.status),Array(5).fill('done'))
 assert.match(roles[2].messages[0].content[0].text,/末尾规则/)
 assert.equal(result.topics[0].assessment.score,88)
 assert.equal(result.web.sources[0].url,'https://github.com/example')
 assert.ok(phases.includes('evaluator'))
})

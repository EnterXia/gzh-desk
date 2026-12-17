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

test('智能推荐把直连趋势、作者历史和偏好带入评估，补全跨源原文并排除已隐藏题目',async()=>{
  const hot='本地模型部署工具推出新版本'
  const title='普通电脑如何测试这次更新'
  const prompts=[]
  const answers=[
    {queries:['本地部署']},{events:[]},
    {topics:[{title,hot,basis:[1],keywords:['模型部署']},{title:'不想再看的题目'}]},
    {ratings:[{title,fit:90,reach:70,reason:'适合现有读者'}]},
    {titles:['不想再看的题目',title]},
  ]
  const ctx={get(name){
    if(name==='agentDefaultModel')return {currentSelection:()=>({provider:'test',model:'mock'})}
    if(name==='llm')return {prepareCall:async()=>({config:{},stream:async function*(request){
      const answer=answers[prompts.length]
      prompts.push(request.messages[0].content[0].text)
      yield {type:'text-delta',text:JSON.stringify(answer)}
    }})}
  }}
  const collector={collect:async spec=>({rows:['baidu','douyin'].includes(spec.id)
    ? [{title:hot,rank:2,rankChange:5,firstSeen:10,link:'https://'+spec.id+'.test/post',snippet:'原站摘要'}] : []})}
  const state={profile:{vertical:'数码'},activeDnaId:'author',dnAs:[{id:'author'}],ideas:[],
    articles:[{title:'部署工具的首次实测',tags:['本地推理'],body:'不可发送的正文',dnaId:'author'}]}
  const feedback=[{title:'不想再看的题目',action:'dismiss',keywords:[],dnaId:'author'}]
  const result=await discoverTopics(ctx,{state,feedback,collector,discovery:{intelligence:true,useWeb:false}})
  assert.match(prompts[2],/本地推理/)
  assert.match(prompts[2],/不想再看的题目/)
  assert.doesNotMatch(prompts.join(''),/不可发送的正文/)
  assert.equal(result.topics.length,1)
  const topic=result.topics[0]
  assert.equal(topic.trend.sourceCount,2)
  assert.equal(topic.trend.rise,5)
  assert.equal(topic.basis.length,2)
  assert.deepEqual(topic.assessment.dimensions,{fit:90,reach:70,evidence:80,freshness:null})
  assert.equal(topic.assessment.score,80)
})

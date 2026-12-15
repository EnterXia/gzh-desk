import test from 'node:test'
import assert from 'node:assert/strict'
import { chatTurn } from '../src/host.js'

const ARTICLE = {
  id: 'art_1',
  title: '月入十万的AI宠物视频',
  body: '## 一、先说数字\n\n她把流水线拆成了四步。\n\n## 二、选题库\n\n按周排产。',
  digest: '从这条热搜切入，把生产环节拆开看。',
  column: '',
  tags: [],
}

function ctxWith(replies) {
  const prompts = []
  return {
    prompts,
    ctx: {
      get(name) {
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
        if (name !== 'llm') return undefined
        return {
          prepareCall: async () => ({
            config: {},
            stream: async function* (request) {
              const user = (request.messages?.[0]?.content ?? []).find(part => part.type === 'text')?.text ?? ''
              prompts.push(user)
              yield { type: 'text-delta', text: replies[Math.min(prompts.length - 1, replies.length - 1)] }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        }
      },
    },
  }
}

const store = { read: async () => ({ articles: [ARTICLE], dnAs: [], activeDnaId: null }) }
const PLAN = JSON.stringify({
  thesis: '把流水线拆开看',
  titles: ['我把她的流水线拆成了四步'],
  structure: [{ heading: '一、先说数字', points: ['收入构成'] }],
  opening: '从一条热搜的截图讲起',
  ending: '落在一个今天就能做的动作上',
  materials: [],
})

test('写作方案第一次回了散文，补一次提醒后就拿到 JSON', async () => {
  const { ctx, prompts } = ctxWith(['好的，我先帮你梳理一下这篇的思路：先从数字讲起，再拆流水线……', PLAN])
  const result = await chatTurn(ctx, store, { articleId: 'art_1', task: 'outline' })
  assert.equal(result.engine, 'model')
  assert.equal(result.data.thesis, '把流水线拆开看')
  assert.equal(prompts.length, 2, '散文回一次就够了，不该无限重试')
  assert.match(prompts[0], /只输出 JSON 对象本身/)
  assert.match(prompts[1], /<retry>/)
})

test('两次都写成散文才退回本地结构，并说明原因', async () => {
  const { ctx, prompts } = ctxWith(['这是一篇讲 AI 宠物视频的稿子，建议从收入数字切入，再讲选题库。'])
  const result = await chatTurn(ctx, store, { articleId: 'art_1', task: 'outline' })
  assert.equal(result.engine, 'local')
  assert.match(result.warning, /没有返回 JSON/)
  assert.equal(prompts.length, 2)
  assert.equal(result.data.thesis, ARTICLE.digest)
})

test('第一次就给了 JSON，不会多花一次调用', async () => {
  const { ctx, prompts } = ctxWith([PLAN])
  const result = await chatTurn(ctx, store, { articleId: 'art_1', task: 'outline' })
  assert.equal(result.engine, 'model')
  assert.equal(prompts.length, 1)
})

test('一键成文按 AI 选择写入，完整传递结构和正文，旧版本不能覆盖新稿', async () => {
  const { compose } = await import('../client/compose.js')
  const { applyOps } = await import('../src/ops.js')
  const article = { ...ARTICLE, updatedAt: 'v1' }
  const state = { articles: [article], dnAs: [] }
  const { ctx, prompts } = ctxWith([PLAN, '一篇全新的正文', '{"summary":"结论过强","edits":["收窄结论"]}', '修订后的全文', JSON.stringify({
    titles: ['甲', '乙', '丙'], options: ['摘要一', '摘要二', '摘要三'], titleIndex: 2, digestIndex: 1,
  }), '{"summary":"盲审完成","edits":[],"blockers":[]}'])
  const events = []
  const ops = await compose(article, '写得简洁', payload => chatTurn(ctx, { read: async () => state }, payload), event => events.push(event))
  assert.deepEqual(events.filter(e => e.started).map(e => e.task), ['outline', 'draft', 'review', 'revise', 'finalize', 'gate', 'reader'])
  assert.equal(events.filter(e => e.ended).length, 7)
  assert.match(prompts[2], /流水线拆成了四步/)
  assert.match(prompts[3], /收窄结论/)
  assert.match(prompts[4], /修订后的全文/)
  assert.match(prompts[1], /收入构成/)
  assert.match(prompts[2], /一篇全新的正文/)
  assert.ok(prompts.slice(0, -1).every(text => text.includes('写得简洁')))
  assert.deepEqual(JSON.parse(prompts.at(-1)), { 标题: '丙', 正文: '修订后的全文' })
  assert.equal(article.title, ARTICLE.title)
  applyOps(state, ops)
  assert.equal(article.title, '丙')
  assert.equal(article.digest, '摘要二')
  assert.equal(article.body, '修订后的全文')
  assert.equal(article.assist.title.data.titles.length, 3)
  assert.throws(() => applyOps(state, ops), /文章已修改/)
})

test('一键成文拒绝本地兜底和无效的 AI 选择', async () => {
  const { compose } = await import('../client/compose.js')
  await assert.rejects(compose(ARTICLE, '', async () => ({ engine: 'local' }), () => {}), /未获得 AI/)
  const { ctx } = ctxWith([PLAN, '初稿', '{"summary":"通过","edits":[]}', '修订稿', '{"titles":["甲","乙"],"options":["一","二"],"titleIndex":4,"digestIndex":0}'])
  await assert.rejects(compose(ARTICLE, '', payload => chatTurn(ctx, store, payload), () => {}), /未选出/)
})

test('审稿输出无效时不进入修订和定稿', async () => {
  const { compose } = await import('../client/compose.js')
  const { ctx, prompts } = ctxWith([PLAN, '初稿', '{"summary":"有遗漏","edits":null}'])
  await assert.rejects(compose(ARTICLE, '', payload => chatTurn(ctx, store, payload), () => {}), /审稿意见/)
  assert.equal(prompts.length, 4, '审稿格式不对会再要一次，仍然不行才停')
})

test('审稿的 edits 给了对象数组也收敛成字符串', async () => {
  const { compose } = await import('../client/compose.js')
  const { ctx } = ctxWith([PLAN, '初稿', '{"summary":"结论过强","edits":[{"位置":"第二段","问题":"无依据","改法":"补来源"}]}',
    '修订后的全文', '{"titles":["甲","乙"],"options":["摘要一","摘要二"],"titleIndex":0,"digestIndex":1}', '{"summary":"盲审完成","edits":[],"blockers":[]}'])
  const events = []
  await compose(ARTICLE, '', payload => chatTurn(ctx, store, payload), event => events.push(event))
  const review = events.find(event => event.task === 'review' && event.response)
  assert.equal(review.response.edits[0], '第二段；无依据；补来源')
})

test('策划容忍字符串章节、对象标题、空白可选项并保留原文', async () => {
  const raw = JSON.stringify({ thesis: ' ', structure: ['第一节', { title: '第二节', points: '论据' }], titles: [{ title: '标题' }], materials: [''] })
  const { ctx, prompts } = ctxWith([raw])
  const result = await chatTurn(ctx, store, { articleId: ARTICLE.id, automatic: true, task: 'outline' })
  assert.equal(result.attempts[0].text, raw)
  assert.equal(result.attempts[0].input, prompts[0])
  assert.deepEqual(result.data.titles, ['标题'])
  assert.deepEqual(result.data.structure[1], { heading: '第二节', points: ['论据'] })
  assert.equal(prompts.length, 1)
})

test('策划缺少章节时保留两次输入、失败原因与修复结果', async () => {
  const { ctx } = ctxWith(['{"structure":[]}', PLAN])
  const result = await chatTurn(ctx, store, { articleId: ARTICLE.id, automatic: true, task: 'outline' })
  assert.equal(result.attempts.length, 2)
  assert.match(result.attempts[0].error, /章节列表/)
  assert.match(result.attempts[1].input, /章节列表/)
  assert.equal(result.data.thesis, '把流水线拆开看')
})

test('策划两次失败也能点开记录，不启动主笔', async () => {
  const { compose } = await import('../client/compose.js')
  const { ctx, prompts } = ctxWith(['缺少结构', '{"structure":[{}]}'])
  const events = []
  await assert.rejects(compose(ARTICLE, '简洁', payload => chatTurn(ctx, store, payload), e => events.push(e)), /第 1 节/)
  assert.equal(events[0].input.作者要求, '简洁')
  assert.equal(events.at(-1).attempts[0].text, '缺少结构')
  assert.equal(events.at(-1).attempts[1].text, '{"structure":[{}]}')
  assert.equal(prompts.length, 2)
})

test('总编通过真实 chatTurn 解析派工，错误结构重试一次',async()=>{
  const plan={brief:'核对日期后撰稿',reason:'需要近期数据',hunt:false,research:true,query:'公开统计'}
  const {ctx,prompts}=ctxWith(['{}',JSON.stringify(plan)])
  const result=await chatTurn(ctx,{read:async()=>({articles:[ARTICLE],dnAs:[]})},
    {articleId:ARTICLE.id,task:'chief',automatic:true,allowSearch:true,direction:'写新政策'})
  assert.equal(result.engine,'model')
  assert.deepEqual(result.data,plan)
  assert.equal(prompts.length,2)
  assert.match(prompts[0],/写新政策/)
})

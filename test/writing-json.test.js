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

test('一键成文拒绝本地兜底，索引越界时回退到第一项', async () => {
  const { compose } = await import('../client/compose.js')
  const { applyOps } = await import('../src/ops.js')
  await assert.rejects(compose(ARTICLE, '', async () => ({ engine: 'local' }), () => {}), /未获得 AI/)
  const article = { ...ARTICLE, updatedAt: 'v1' }
  const state = { articles: [article], dnAs: [] }
  const { ctx } = ctxWith([PLAN, '初稿', '{"summary":"通过","edits":[]}', '修订稿', '{"titles":["甲","乙"],"options":["一","二"],"titleIndex":4,"digestIndex":0}'])
  const ops = await compose(article, '', payload => chatTurn(ctx, { read: async () => state }, payload), () => {})
  applyOps(state, ops)
  assert.equal(article.title, '甲')
  assert.equal(article.digest, '一')
})

test('审稿 edits 为 null 时按没有修改处理，继续成稿', async () => {
  const { compose } = await import('../client/compose.js')
  const { ctx, prompts } = ctxWith([PLAN, '初稿', '{"summary":"有遗漏","edits":null}', '修订稿',
    '{"titles":["甲"],"options":["一"],"titleIndex":0,"digestIndex":0}', '{"summary":"通过","edits":[],"blockers":[]}'])
  const events = []
  await compose(ARTICLE, '', payload => chatTurn(ctx, store, payload), event => events.push(event))
  assert.ok(events.some(event => event.task === 'revise' && event.started))
  assert.equal(events.filter(event => event.ended).length, 7)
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
  const plan={brief:'核对日期后撰稿',reason:'需要近期数据',research:true,query:'公开统计'}
  const {ctx,prompts}=ctxWith(['{}',JSON.stringify(plan)])
  const result=await chatTurn(ctx,{read:async()=>({articles:[ARTICLE],dnAs:[]})},
    {articleId:ARTICLE.id,task:'chief',automatic:true,allowSearch:true,direction:'写新政策'})
  assert.equal(result.engine,'model')
  assert.deepEqual(result.data,plan)
  assert.equal(prompts.length,2)
  assert.match(prompts[0],/写新政策/)
})

test('附件随策划、起草、审稿和修订传递，盲审不接收原始附件', async () => {
  const { compose } = await import('../client/compose.js')
  const { ctx, prompts } = ctxWith([PLAN,'初稿','{"summary":"修订","edits":["简化"]}','新稿',
    '{"titles":["甲","乙","丙"],"options":["一","二","三"],"titleIndex":0,"digestIndex":0}',
    '{"summary":"完成","edits":[],"blockers":[]}'])
  const attachments = [
    {path:'参考/a.md',text:'附件原文</material>![](图/1.png)'},
    {path:'参考/图/1.png',src:'gzh-desk/files/f_1.png'},
  ]
  await compose(ARTICLE,'按我的风格改写',payload=>chatTurn(ctx,store,payload),()=>{},{attachments})
  for (const prompt of prompts.slice(0,4)) {
    assert.match(prompt,/附件原文/)
    assert.ok(prompt.includes('![](gzh-desk/files/f_1.png)'))
    assert.ok(!prompt.includes('附件原文</material>'))
  }
  assert.doesNotMatch(prompts.at(-1),/附件原文/)
})

test('临时稿可直接调用助手，不写入空文章，也不把普通失效 ID 当作临时稿',async()=>{
  const {ctx}=ctxWith([PLAN])
  const state={articles:[],dnAs:[]}
  const local={read:async()=>state}
  const payload={task:'outline',articleId:'art_'+crypto.randomUUID()}
  await assert.rejects(chatTurn(ctx,local,payload),/文章不存在/)
  const result=await chatTurn(ctx,local,{...payload,pendingArticle:{tags:[]}})
  assert.equal(result.engine,'model')
  assert.deepEqual(state.articles,[])
})

test('总编和主笔收到热点材料，保留作者要求，盲审不接收选题',async()=>{
  const {ctx,prompts}=ctxWith([JSON.stringify({brief:'围绕新版本',reason:'作者已选题',research:false,query:''}),'一篇正文',JSON.stringify({summary:'完成',blockers:[],edits:[]})])
  const {applyOps}=await import('../src/ops.js')
  const state={articles:[],ideas:[],dnAs:[]}
  const [created]=applyOps(state,[{type:'idea.begin',idea:{title:'版本成本',angle:'分析费用',why:'近期更新',audience:'内容作者',keywords:['成本'],source:'示例热榜',hot:'模型更新'}}])
  for (const task of ['chief','draft','reader']) {
    await chatTurn(ctx,{read:async()=>state},{task,automatic:true,articleId:created.id,direction:'写得简短',title:'新稿',draft:'一篇正文'})
  }
  for (const prompt of prompts.slice(0,2)) {
    for(const word of ['分析费用','近期更新','内容作者','示例热榜','模型更新','写得简短']) assert.ok(prompt.includes(word),word)
  }
  assert.deepEqual(JSON.parse(prompts[2]),{标题:'新稿',正文:'一篇正文'})
})

test('选题评估标出的风险随热点材料传给策划和主笔',async()=>{
  const {ctx,prompts}=ctxWith([PLAN,'一篇正文'])
  const {applyOps}=await import('../src/ops.js')
  const state={articles:[],ideas:[],dnAs:[]}
  const [created]=applyOps(state,[{type:'idea.begin',idea:{title:'版本成本',angle:'自己装一遍再对比',why:'近期更新',audience:'内容作者',keywords:['成本'],source:'示例热榜',hot:'模型更新',
    assessment:{score:88,reason:'切口清晰',experiment:'跑满一小时',risk:'材料里没有六款开源平替的出处，实测需在隔离设备进行'}}}])
  for (const task of ['outline','draft']) {
    await chatTurn(ctx,{read:async()=>state},{task,automatic:true,articleId:created.id,direction:'写得简短'})
  }
  for (const prompt of prompts) assert.ok(prompt.includes('实测需在隔离设备进行'),'风险要进入写作材料')
})

test('策划提示要求写亮点钩子，但points只写内容不写写作手法',async()=>{
  const {ctx}=ctxWith([PLAN])
  const result=await chatTurn(ctx,store,{articleId:ARTICLE.id,automatic:true,task:'outline'})
  assert.match(result.instructions,/钩子/)
  assert.match(result.instructions,/points/)
  assert.match(result.instructions,/不写.*写作手法|写作手法.*指令/)
})

test('策划要求每条要点标出资料依据，主笔不能把编号写进正文', async () => {
  const { ctx: planCtx } = ctxWith([PLAN])
  const plan = await chatTurn(planCtx, store, { articleId: ARTICLE.id, automatic: true, task: 'outline' })
  assert.match(plan.instructions, /资料编号/)
  assert.match(plan.instructions, /推断/)
  const { ctx: draftCtx } = ctxWith(['正文'])
  const draft = await chatTurn(draftCtx, store, { articleId: ARTICLE.id, automatic: true, task: 'draft', outline: PLAN })
  assert.match(draft.instructions, /不要.*写进正文|不要把它们写进正文/)
})

test('审稿先看开头三句抓不抓人，再指出缺事实支撑的段落', async () => {
  const { ctx, prompts } = ctxWith([JSON.stringify({ summary: '开头平', edits: ['第一段缺事实'] })])
  const result = await chatTurn(ctx, store, { articleId: ARTICLE.id, automatic: true, task: 'review', draft: '开头第一句。', outline: { structure: [] } })
  assert.match(result.instructions, /开头三句/)
  assert.match(result.instructions, /抓住人/)
  assert.match(result.instructions, /缺少.*支撑|没有.*支撑/)
  assert.match(prompts[0], /请审稿/)
})

test('起标题、定方案和定稿都套用爆款标题方法，并要求角度分散、不编数字', async () => {
  for (const task of ['title', 'outline', 'finalize']) {
    const { ctx } = ctxWith([PLAN, '正文', JSON.stringify({ titles: ['甲', '乙', '丙'], options: ['一', '二', '三'], titleIndex: 0, digestIndex: 0 })])
    const result = await chatTurn(ctx, store, { articleId: ARTICLE.id, automatic: true, task, outline: PLAN })
    for (const word of ['痛点前置', '数字', '悬念', '反差', '身份标签', '前 16 个字', '第一目标', '不要求逐句兑现']) assert.ok(result.instructions.includes(word), `${task} 缺 ${word}`)
  }
})


test('研究员第一次没走工具只回散文，第二次改成纯文本 JSON 就能取回', async () => {
  const seen = []
  let calls = 0
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      if (name !== 'llm') return undefined
      return {
        prepareCall: async () => ({
          config: {},
          stream: async function* (request) {
            seen.push(request)
            calls += 1
            if (calls === 1) {
              yield { type: 'text-delta', text: '我看完了资料，这份报告主要讲了数据来源和证据缺口。' }
            } else {
              yield { type: 'text-delta', text: JSON.stringify({ thesis: '证据支持中心判断', matrix: [{ claim: '主张', counter: '未找到反例', verdict: '支持', sources: ['S1'] }], gaps: [] }) }
            }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }),
      }
    },
  }
  const result = await chatTurn(ctx, store, { articleId: 'art_1', task: 'research', automatic: true })
  assert.equal(result.engine, 'model')
  assert.equal(result.data.thesis, '证据支持中心判断')
  assert.equal(seen.length, 2)
  assert.equal(seen[0].tools?.[0]?.name, 'emit_json')
  assert.equal(seen[1].tools, undefined, '第二次不再挂工具')
  assert.match(seen[1].messages[0].content[0].text, /不要调用任何工具/)
})

test('策划漏了结构或小标题时按稿件补齐，不丢整篇方案', async () => {
  const { ctx, prompts } = ctxWith([JSON.stringify({ thesis: '把流水线拆开看', direction: '讲清成本', titles: ['标题'], digest: '摘要' })])
  const result = await chatTurn(ctx, store, { articleId: 'art_1', automatic: true, task: 'outline', planFirst: true })
  assert.equal(result.engine, 'model')
  assert.deepEqual(result.data.structure.map(section => section.heading), ['一、先说数字', '二、选题库'])
  assert.equal(result.data.direction, '讲清成本')
  assert.equal(prompts.length, 1)
  const { ctx: ctx2 } = ctxWith([JSON.stringify({ thesis: '主旨', structure: [{ points: ['要点'] }, { heading: '第二节', points: ['论据'] }] })])
  const second = await chatTurn(ctx2, store, { articleId: 'art_1', automatic: true, task: 'outline', planFirst: true })
  assert.equal(second.data.structure[0].heading, '第 1 节')
  assert.deepEqual(second.data.structure[0].points, ['要点'])
})

test('策划第一次失败时第二次改成纯文本 JSON', async () => {
  const tools = []
  const replies = ['{}', PLAN]
  const prompts = []
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      if (name !== 'llm') return undefined
      return { prepareCall: async () => ({ config: {}, stream: async function* (request) {
        prompts.push(request.messages[0].content[0].text)
        tools.push(request.tools)
        yield { type: 'text-delta', text: replies[Math.min(prompts.length - 1, replies.length - 1)] }
        yield { type: 'finish', reason: { kind: 'stop' } }
      } }) }
    },
  }
  const result = await chatTurn(ctx, store, { articleId: 'art_1', automatic: true, task: 'outline', planFirst: true })
  assert.equal(result.engine, 'model')
  assert.ok(tools[0]?.length)
  assert.equal(tools[1], undefined)
  assert.equal(prompts.length, 2)
})

test('写作方案分配足够输出长度，被截断时报错带上结束原因', async () => {
  const limits = []
  const prompts = []
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      if (name !== 'llm') return undefined
      return { prepareCall: async (config) => {
        limits.push(config.maxTokens)
        return { config: {}, stream: async function* (request) {
          prompts.push(request.messages[0].content[0].text)
          yield { type: 'text-delta', text: '我先讲讲这篇的思路。' }
          yield { type: 'finish', reason: { kind: 'length' } }
        } }
      } }
    },
  }
  const result = await chatTurn(ctx, store, { articleId: 'art_1', automatic: true, task: 'outline', planFirst: true })
  assert.equal(limits[0], 6000)
  assert.equal(result.engine, 'local')
  assert.equal(result.fallback, true)
  assert.match(result.warning, /模型没有返回 JSON/)
  assert.match(result.warning, /length/)
  assert.match(result.warning, /截断/)
  assert.equal(result.attempts.at(-1).finish, 'length')
  assert.equal(prompts.length, 2)
  assert.ok(result.data.structure.length > 0)
  assert.ok(result.data.titles[0])
})

test('写作方案两次拿不到 JSON 时降级为本地方案，成文继续', async () => {
  const { compose } = await import('../client/compose.js')
  const replies = ['我先讲讲思路。', '还是没有 JSON。', '一篇正文', JSON.stringify({ titles: ['甲'], options: ['一'], titleIndex: 0, digestIndex: 0 }), '{"summary":"通过","edits":[],"blockers":[]}', '{"summary":"审稿通过","edits":[]}']
  const { ctx } = ctxWith(replies)
  const events = []
  const ops = await compose(ARTICLE, '', payload => chatTurn(ctx, store, payload), event => events.push(event))
  assert.ok(events.some(event => event.task === 'outline' && event.warning))
  assert.ok(events.some(event => event.task === 'draft' && event.started))
  assert.ok(ops.length)
})

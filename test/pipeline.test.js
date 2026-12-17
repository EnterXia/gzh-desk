import test from 'node:test'
import assert from 'node:assert/strict'
import { compose } from '../client/compose.js'
import { adoptDraft, authorDraft, applyEvent, releaseCheck, needsFinalization, restartFinalization } from '../client/pipeline.js'
import { prepareJob, validateReport } from '../src/editorial.js'
import { chatTurn } from '../src/host.js'

const article = { id: 't', title: '原稿', body: '有据可查', updatedAt: 'v1' }
const state = { articles: [article], dnAs: [] }
const valid = { summary: '通过', edits: [], blockers: [] }
function fixture() {
  let session = { steps: {} }
  const calls = []
  const respond = ({ task }) => {
    const data = {
      research: {
        thesis: '中心句',
        matrix: [{ claim: '主张', sources: ['S1'], counter: '相反情形', verdict: '存疑' }],
      },
      outline: { direction:'写给新手',thesis:'中心句',titles:['首选'],digest:'方案摘要',structure: [{ heading: '章节' }] },
      finalize: { titles: ['第一项', '第二项'], options: ['摘要甲', '摘要乙'], titleIndex: 1, digestIndex: 0 },
    }[task]
    return ['draft', 'revise'].includes(task)
      ? { engine: 'model', text: task + ' 正文' }
      : { engine: 'model', data: data ?? valid }
  }
  const run = (change, options = {}) =>
    compose(
      article,
      '要求',
      async (payload) => {
        calls.push(payload)
        return (await change?.(payload)) ?? respond(payload)
      },
      (event) => {
        session = applyEvent(session, event)
      },
      { mode: 'standard', ...options },
    )
  return { run, calls, read: () => session.steps }
}

test('保存前不发起事实顾问请求，顾问断线不影响成稿', async () => {
  const { run, calls, read } = fixture()
  let advise
  const ops = await run(({task})=>{
    if(task==='chief') return model(assignment)
    if(task==='fact') throw Error('断线')
  }, {leader:true,afterSave:fn=>{ advise=fn }})
  assert.equal(read().fact,undefined)
  assert.ok(read().reader.ended)
  const patch=structuredClone(ops[0].patch)
  await advise()
  assert.equal(read().fact.failure,'断线')
  assert.equal(read().fact.advisory,true)
  assert.deepEqual(ops[0].patch,patch)
  assert.equal(calls.at(-1).title,patch.title)
  assert.equal(calls.at(-1).digest,patch.digest)
  assert.equal(calls.at(-1).draft,patch.body)
})

test('风格审查失败只记录建议缺失，不中断成稿', async () => {
  const { run, calls, read } = fixture()
  const ops = await run((p) => {
    if (p.task === 'voice') throw Error('模型未返回完整 JSON')
  })
  assert.equal(ops[0].patch.body, 'draft 正文')
  assert.equal(read().voice.failure, '模型未返回完整 JSON')
  assert.ok(!calls.some((p) => p.task === 'revise'))
  assert.ok(read().gate.ended && read().reader.ended)
})

test('风格与盲读建议均不能单独触发改稿，旧模型的阻断意见也可查阅', async () => {
  const { run, calls, read } = fixture()
  const ops = await run(p => {
    if (['voice', 'reader'].includes(p.task))
      return { engine: 'model', data: { ...valid, blockers: ['保留匿名'], edits: ['口语化'] } }
  }, { mode: 'deep' })
  assert.equal(ops[0].patch.body, 'draft 正文')
  assert.ok(!calls.some(p => p.task === 'revise'))
  for (const task of ['voice', 'reader']) {
    assert.deepEqual(read()[task].response.blockers, [])
    assert.deepEqual(read()[task].response.edits, ['保留匿名', '口语化'])
  }
  assert.equal(calls[2].context.证据矩阵.thesis, '中心句')
})

test('格式质检触发修订后回到风格审校，旧版意见保留', async () => {
  const { run, calls, read } = fixture()
  const ops = await run(p => {
    if (p.task === 'draft') return { engine: 'model', text: '正文 [待填]' }
  }, { mode: 'deep' })
  assert.equal(calls.filter(p => p.task === 'fact').length, 0)
  assert.equal(calls.filter(p => p.task === 'voice').length, 2)
  assert.equal(ops[0].patch.body, 'revise 正文')
  assert.equal(read().gate.versions.length, 1)
})

test('分阶段审核允许保留初稿，仅替换正文，拒绝跨版本和未完成的稿件', async () => {
  const { run, read } = fixture()
  await assert.rejects(run(null, { manual: true, approved: ['outline'] }), e => e.checkpoint === 'audit0')
  const session = { phase: 'paused', checkpoint: 'audit0', steps: read(), round: 0, revision: 'current' }
  assert.deepEqual(adoptDraft(article, session, 'current'), {
    type: 'article.update', id: article.id, expectedUpdatedAt: article.updatedAt, patch: { body: 'draft 正文' },
  })
  assert.throws(() => adoptDraft(article, session, 'other'), /已变化/)
  assert.equal(authorDraft({ ...session, phase: 'running' }), null)
  assert.equal(authorDraft({ ...session, phase: 'blocked', round: 1 }), null)
})

test('所有工作台模式中事实风险只提示，不触发总编返工', async () => {
  for (const mode of ['quick','standard','deep']) {
    const {run,calls,read}=fixture()
    const ops=await run(({task})=>{
      if(task==='chief') return model(assignment)
      if(task==='fact') return model({...valid,blockers:['无出处']})
    },{mode,leader:true})
    assert.ok(!calls.some(p=>['decision','revise','review'].includes(p.task)))
    assert.deepEqual(calls.slice(-3).map(p=>p.task),['finalize','reader','fact'])
    assert.ok(read().voice.ended && read().gate.ended)
    assert.deepEqual(read().fact.response.blockers,[])
    assert.deepEqual(read().fact.response.edits,['无出处'])
    assert.equal(ops[0].patch.body,'draft 正文')
    assert.equal(ops[0].patch.title,'第二项')
    assert.equal(ops[0].patch.digest,'摘要甲')
  }
})

test('旧版停在第二轮的记录可直接继续定稿，确认写入后不重复调用模型', async () => {
  const { run, calls, read } = fixture()
  const resume = {
    outline: { ended: 1, round: 0, response: { structure: [{ heading: '题' }] } },
    revise: { ended: 2, round: 2, text: '保留第二轮正文' },
  }
  const old = { phase: 'blocked', round: 2, steps: resume, revision: 'current' }
  assert.equal(adoptDraft(article, old, 'current').patch.body, resume.revise.text)
  const config = { keepRound: 2, manual: true, resume }
  await assert.rejects(run(null, config), e => e.checkpoint === 'save')
  const ops = await run(null, { ...config, resume: { ...resume, ...read() }, approved: ['save'] })
  assert.deepEqual(calls.map(p => p.task), ['finalize', 'reader'])
  assert.equal(ops[0].patch.body, resume.revise.text)
  assert.equal(read().gate.round, 2)
})

test('审核时保留初稿，跳过改写并继续后续角色', async () => {
  for (const mode of ['standard', 'quick']) {
    const { run, read, calls } = fixture()
    const config = { manual: true, mode, approved: ['outline'] }
    await assert.rejects(run(null, config), e => e.checkpoint === (mode === 'quick' ? 'review' : 'audit0'))
    calls.length = 0
    await assert.rejects(run(null, { ...config, resume: read(), keepRound: 0 }), e => e.checkpoint === 'save')
    assert.deepEqual(calls.map(p => p.task), ['finalize', 'reader'])
    assert.ok(calls.every(p => p.draft === 'draft 正文'))
  }
})
test('半自动确认后复用检查点，最终保存前再次确认', async () => {
  const { run, read, calls } = fixture()
  const approved = []
  for (const checkpoint of ['outline', 'audit0', 'save']) {
    await assert.rejects(run(null, { manual: true, approved, resume: read() }), (e) => e.checkpoint === checkpoint)
    approved.push(checkpoint)
  }
  await run(null, { manual: true, approved, resume: read() })
  assert.equal(calls.length, 5)
})
test('盲审请求没有 DNA、原稿、写作要求或审核记录', async () => {
  let request
  const ctx = {
    get(key) {
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ model: 'mock', provider: 'test' }) }
      if (key === 'llm')
        return {
          prepareCall: async () => ({
            config: {},
            stream: async function* (r) {
              request = r
              yield { type: 'text-delta', text: JSON.stringify(valid) }
            },
          }),
        }
    },
  }
  const result = await chatTurn(
    ctx,
    { read: async () => ({ ...state, activeDnaId: 'd', dnAs: [{ id: 'd', name: '私有风格' }] }) },
    {
      articleId: 't',
      task: 'reader',
      title: '成稿标题',
      draft: '成文',
      direction: '不许透露',
      review: '内部记录',
      automatic: true,
    },
  )
  assert.deepEqual(result.data, valid)
  assert.deepEqual(JSON.parse(result.attempts[0].input), { 标题: '成稿标题', 正文: '成文' })
  assert.doesNotMatch(JSON.stringify(request), /私有风格|不许透露|内部记录|有据可查/)
})
test('旧偏好不会开启代码执行或固定人设', async () => {
  const { run, calls } = fixture()
  await run(p => {
    if (p.task === 'draft') return { engine: 'model', text: '```go\npackage main\n```' }
  }, { executeGo: true, dadi: true })
  assert.ok(calls.some(p => p.task === 'code'))
  assert.ok(calls.every(p => !('executeGo' in p) && !('dadi' in p)))
  const job = await prepareJob('code', { draft: '示例', executeGo: true }, article, state)
  assert.deepEqual(job.packet, { 待核稿: '示例' })
  assert.match(job.system, /静态审读/)
})
test('过滤未知证据编号和泄漏的流程词', async () => {
  assert.deepEqual(
    validateReport(
      'research',
      { thesis: '主题', matrix: [{ claim: '主张', sources: ['S9'], verdict: '支持', counter: '反例' }] },
      {},
    ).matrix[0].sources,
    [],
  )
  assert.ok(releaseCheck('Core_Thesis', '标题', '摘要', 'deep').blockers.length)
  const job = await prepareJob('research', { direction: 'https://localhost/internal' }, article, state)
  assert.deepEqual(Object.keys(job.materials), ['S1'])
})

test('通用质检不强制署名、口头禅或结尾规则', () => {
  const result = releaseCheck('离谱 破防 给力 上头 真香\n关注我', '题', '摘')
  assert.deepEqual(result.blockers, [])
  assert.deepEqual(result.edits, [])
})

test('风格审核优先用文章 DNA，只参考同作者成稿，缺少风格文档时不虚构依据', async () => {
  const author = { id: 'a', name: '作者甲', layers: {
    l1: { markdown: '多用口语短句' }, writing: { markdown: '以提问作结' },
  } }
  const saved = { ...state, activeDnaId: 'b', dnAs: [author, { id: 'b', name: '作者乙' }],
    articles: [
      { ...article, dnaId: 'a' },
      { id: '1', title: '同作者', body: '同作者文章', status: 'ready', dnaId: 'a' },
      { id: '2', title: '其他作者', body: '其他作者文章', status: 'published', dnaId: 'b' },
    ],
  }
  const ctx = { get(key) {
    if (key === 'agentDefaultModel') return { currentSelection: () => ({ model: 'mock', provider: 'test' }) }
    if (key === 'llm') return { prepareCall: async () => ({
      config: {}, stream: async function* () { yield { type: 'text-delta', text: JSON.stringify(valid) } },
    }) }
  } }
  const audit = () => chatTurn(ctx, { read: async () => saved }, {
    articleId: 't', task: 'voice', automatic: true, draft: '待审正文', dadi: true,
  })
  const result = await audit()
  assert.equal(result.dna, '作者甲')
  assert.match(result.instructions, /多用口语短句/)
  assert.match(result.instructions, /以提问作结/)
  assert.doesNotMatch(result.instructions, /大弟/)
  assert.match(result.attempts[0].input, /同作者文章/)
  assert.doesNotMatch(result.attempts[0].input, /其他作者文章/)
  saved.articles[0].dnaId = null
  assert.match((await audit()).instructions, /仅按通用标准/)
  saved.activeDnaId = 'a'
  assert.equal((await audit()).dna, '作者甲')
})
test('真实 host 接口贯穿深度流程，标题有十五项，盲审可退稿', async () => {
  const calls = []
  const answers = [
    { thesis: '有条件的判断', matrix: [{ claim: '判断', sources: ['S1'], counter: '例外', verdict: '存疑' }] },
    { structure: [{ heading: '标题' }] },
    '正文',
    valid,
    {
      titles: Array.from({ length: 15 }, (_, i) => String(i + 1)),
      options: ['摘要1', '摘要2'],
      titleIndex: 2,
      digestIndex: 1,
    },
    valid,
  ]
  const ctx = {
    get(key) {
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ model: 'mock', provider: 'test' }) }
      if (key === 'llm')
        return {
          prepareCall: async () => ({
            config: {},
            stream: async function* (r) {
              const answer = answers[calls.length]
              calls.push(r)
              yield { type: 'text-delta', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }
            },
          }),
        }
    },
  }
  const ops = await compose(
    article,
    '',
    (body) => chatTurn(ctx, { read: async () => state }, body),
    () => {},
    { mode: 'deep' },
  )
  assert.equal(ops[0].patch.title, '3')
  assert.equal(calls.length, 6)
  assert.match(calls[0].system,/研究员/)
  assert.match(calls[4].system, /十五个不同角度/)
})

test('仅写入正文的旧记录补跑三个步骤，用已保存正文且不覆盖用户修改', async () => {
  const old = { phase: 'done', mode: 'standard', round: 2, manual: true, approved: ['save'],
    steps: { revise: { text: '过期的正文', round: 2, ended: 12 }, finalize: { round: 1, ended: 10 } } }
  assert.ok(needsFinalization(old))
  const base = restartFinalization(old, 'latest')
  assert.equal(base.steps.finalize, undefined)
  assert.equal(base.steps.revise.text, '过期的正文')
  const { run, calls, read } = fixture()
  await assert.rejects(run(null, { ...base, resume: base.steps }), e => e.checkpoint === 'save')
  assert.deepEqual(Object.keys(read()), ['finalize', 'gate', 'reader'])
  assert.equal(read().gate.input.待检稿件.draft, article.body)
  const ops = await run(null, { ...base, resume: read(), approved: ['save'] })
  assert.deepEqual(calls.map(r => r.task), ['finalize', 'reader'])
  assert.ok(calls.every(r => r.draft === article.body))
  assert.deepEqual(ops[0].patch, { title: '第二项', digest: '摘要甲' })
  assert.deepEqual(ops.slice(1).map(r => r.task), ['title', 'digest'])
  assert.equal(ops[0].expectedUpdatedAt, article.updatedAt)
  assert.equal(needsFinalization({ ...old, steps: read() }), false)
  for (const task of Object.keys(read())) {
    assert.ok(needsFinalization({ ...old, steps: { ...read(), [task]: { ended: 12, round: 1 } } }))
  }
})

const assignment = {brief:'保留作者原话',reason:'已有材料足够',research:false,query:''}
const model = data => ({engine:'model',data})

test('阿 Q 派工，筛掉不必要的改稿要求，保留定稿和盲审',async()=>{
  const {run,calls,read}=fixture()
  const ops=await run(({task})=>{
    if(task==='chief') return model(assignment)
    if(task==='fact') return model({...valid,blockers:['匿名工具需要具体名称']})
    if(task==='decision') return model({reason:'作者明确不点名',edits:[]})
  },{leader:true})
  assert.deepEqual(calls.map(c=>c.task),['chief','outline','draft','voice','finalize','reader','fact'])
  assert.equal(calls[2].context.总编派工,assignment.brief)
  assert.equal(ops[0].patch.body,'draft 正文')
  assert.ok(read().gate.ended)
  assert.deepEqual(Object.keys(calls.at(-2)).sort(),['articleId','automatic','draft','task','title'])
})

test('阿 Q 按需安排网络搜索和研究，断点续写复用已交稿步骤',async()=>{
  const {run,calls,read}=fixture()
  const sources=[{title:'资料',url:'https://go.dev/',snippet:'示例'}]
  const respond=({task})=>{
    if(task==='chief') return model({...assignment,hunt:true,query:'公开发布会'})
    if(task==='web') return model({sources})
  }
  const options={leader:true,allowSearch:true,manual:true}
  await assert.rejects(run(respond,options),e=>e.checkpoint==='outline')
  await run(respond,{...options,resume:read(),approved:['outline','audit0','save']})
  assert.deepEqual(calls.slice(0,4).map(c=>c.task),['chief','web','research','outline'])
  assert.equal(calls[1].query,'公开发布会')
  assert.deepEqual(calls[2].sources,sources)
  assert.equal(calls[2].brief,'要求')
  assert.equal(calls.find(c=>c.task==='fact').evidence.总编派工,undefined)
  assert.equal(calls[3].context.总编派工,assignment.brief)
  assert.ok(!calls.some(c=>c.task==='hunter'))
  assert.ok(read().reader.ended)
})

test('未允许搜索时不外发关键词，顾问意见不转交写手',async()=>{
  const {run,calls}=fixture()
  await run(({task})=>{
    if(task==='chief') return model({...assignment,query:'不应外发'})
    if(task==='fact') return model({...valid,edits:['核对年份','补工具名称']})
    if(task==='decision') return model({reason:'年份错误',edits:['核对年份']})
  },{leader:true})
  assert.ok(!calls.some(c=>c.task==='web'))
  const revisions=calls.filter(c=>c.task==='revise')
  assert.equal(revisions.length,0)
  assert.equal(calls.at(-1).task,'fact')
})

test('风格建议不单独触发总编返工，保留正文时不重派前序任务',async()=>{
  const {run,calls,read}=fixture()
  await run(({task})=>{
    if(task==='chief') return model(assignment)
    if(task==='voice') return model({...valid,edits:['改掉第一人称']})
  },{leader:true})
  assert.ok(!calls.some(c=>['decision','revise'].includes(c.task)))
  calls.length=0
  await run(null,{leader:true,keepRound:0,resume:{outline:read().outline,draft:read().draft}})
  assert.deepEqual(calls.map(c=>c.task),['finalize','reader','fact'])
})

test('总编输出限定为可执行派工与修订决定，忽略模型自行添加的动作',()=>{
  assert.deepEqual(validateReport('chief',{...assignment,publish:true,hunt:true}),assignment)
  assert.deepEqual(validateReport('chief',{...assignment,research:'false'}),{...assignment,research:false})
  assert.deepEqual(validateReport('chief',{任务:'写深一点',理由:'材料足够',研究:'需要',搜索词:'某个公开主题'}),
    {brief:'写深一点',reason:'材料足够',research:true,query:'某个公开主题'})
  assert.deepEqual(validateReport('chief',{brief:'直接写',reason:'已有材料',research:false}),{brief:'直接写',reason:'已有材料',research:false,query:''})
  assert.deepEqual(validateReport('decision',{reason:'改',edits:'改标题'}),{reason:'改',edits:['改标题']})
})

test('审核报告兼容缺失数组和对象意见，风格阻断自动转为建议',()=>{
  const style = validateReport('voice', {
    summary: '节奏稳定',
    edits: [{ 位置: '结尾', 改法: '收住' }],
  })
  assert.deepEqual(style.blockers, [])
  assert.equal(style.edits.length, 1)
  assert.match(style.edits[0], /结尾；收住/)
  const reader = validateReport('reader', { 总评: '读得下去' })
  assert.equal(reader.summary, '读得下去')
  assert.deepEqual(reader.blockers, [])
  assert.deepEqual(reader.edits, [])
  const fact = validateReport('fact', { summary: '来源不足', blockers: ['引用无出处'] })
  assert.deepEqual(fact.blockers, [])
  assert.deepEqual(fact.edits, ['引用无出处'])
  assert.throws(() => validateReport('fact', { blockers: [] }), /summary/)
})

test('搜索不可用仍会告知研究员资料缺口并完成交稿', async()=>{
  const {run,read,calls}=fixture()
  await run(({task})=>{
    if(task==='chief') return model({...assignment,query:'公开统计'})
    if(task==='web') return {engine:'search',data:{sources:[],warning:'未配置检索服务商'}}
  },{leader:true,allowSearch:true})
  assert.equal(calls.find(row=>row.task==='research').searchWarning,'未配置检索服务商')
  assert.ok(read().gate.ended && read().reader.ended)
})

test('深度模式按附件原题研究，旧版选题断点不重新选题',async()=>{
  const attachments=[{path:'文章.md',text:'只改写这篇文章'}]
  for (const resume of [{}, {
    chief:{ended:1,round:0,response:{...assignment,hunt:true,research:true}},
    hunter:{ended:2,round:0,response:{topic:'过期热点'}},
  }]) {
    const {run,calls}=fixture()
    await assert.rejects(run(({task})=>task==='chief' ? model(assignment) : null,
      {mode:'deep',leader:true,attachments,manual:true,resume}),e=>e.checkpoint==='outline')
    assert.deepEqual(calls.filter(c=>c.task!=='chief').map(c=>c.task),['research','outline'])
    assert.deepEqual(calls.at(-2).attachments,attachments)
    assert.equal(calls.at(-2).brief,'要求')
    assert.ok(!JSON.stringify(calls).includes('过期热点'))
  }
})

test('阿 Q 派工、方案和定稿使用本稿档案，调用记录能还原当时的规则，研究和独立核验不接收派工写法', async () => {
  const dna = { id:'mine', name:'本稿作者', layers:{
    l3:{markdown:'独有规则甲',engine:'manual'}, writing:{markdown:'独有总纲乙'},
  }, sources:[{title:'参考旧文',text:'旧文内容标记'}] }
  const saved = { ...state, articles:[{...article,dnaId:dna.id}], activeDnaId:'default',
    dnAs:[dna,{id:'default',name:'其他作者',layers:{l1:{markdown:'不应出现'}}}] }
  const seen = {}
  let session = {steps:{}}
  const context = active => ({get(key){
    if(key==='agentDefaultModel') return {currentSelection:()=>({model:'mock',provider:'test'})}
    if(key==='llm') return {prepareCall:async()=>({config:{},stream:async function* (request){
      seen[active] = request
      const answer = {
        chief:{...assignment,research:true,brief:'仅给写手的风格策略'},
        research:{thesis:'论点',matrix:[{claim:'观点',sources:['S1'],counter:'反例',verdict:'存疑'}]},
        outline:{direction:'写给新手',thesis:'核心观点',titles:['暂定题目'],digest:'方案摘要',structure:[{heading:'第一节'}]}, draft:'正文',
        fact:{...valid,edits:['请确认数字']}, decision:{reason:'尊重原话',edits:[]},
        finalize:{titles:['题一','题二'],options:['摘要一','摘要二'],titleIndex:0,digestIndex:0},
      }[active] ?? valid
      yield {type:'text-delta',text:typeof answer==='string'?answer:JSON.stringify(answer)}
    }})}
  }})
  const run = body=>{
    return chatTurn(context(body.task),{read:async()=>saved},body)
  }
  await compose(article,'原题',run,event=>{session=applyEvent(session,event)},{leader:true,mode:'standard'})
  dna.layers.l3.markdown='后改内容'
  for (const key of ['draft','finalize']) {
    for (const field of ['写给新手','核心观点','暂定题目','方案摘要','第一节']) assert.ok(JSON.stringify(seen[key]).includes(field))
  }
  assert.match(session.steps.outline.text,/暂定标题 · 暂定题目/)
  for(const key of ['chief','outline','draft','voice','finalize']){
    const {styleTrace:trace,instructions}=session.steps[key]
    assert.equal(trace.name,'本稿作者')
    assert.ok(seen[key].system.includes(instructions))
    assert.doesNotMatch(instructions,/不应出现/)
    assert.deepEqual(trace.rules.map(r=>instructions.slice(trace.offset+r.start,trace.offset+r.start+r.length)),['独有规则甲','独有总纲乙'])
    assert.ok(trace.rules[0].manual)
    assert.deepEqual(trace.sources,['draft','finalize'].includes(key)?['参考旧文']:[])
  }
  for (const key of ['research','fact','reader','gate']) {
    assert.equal(session.steps[key].styleTrace.kind,'independent')
    if(key!=='gate') assert.doesNotMatch(JSON.stringify(seen[key]),/独有规则甲|独有总纲乙|本稿作者|仅给写手的风格策略|旧文内容标记/)
  }
  saved.dnAs=[]
  assert.equal((await run({task:'chief',articleId:'t',automatic:true})).styleTrace.kind,'missing')
})

test('研究员过滤未知证据编号并携带热点背景',async()=>{
 const messages=[],schemas=[]
 const ctx={get(key){
  if(key==='agentDefaultModel')return {currentSelection:()=>({provider:'test',model:'mock'})}
  if(key==='llm')return {prepareCall:async()=>({config:{},stream:async function*(request){
   messages.push(request.messages[0].content[0].text)
   schemas.push(request.tools[0].parameters)
   yield {type:'text-delta',text:JSON.stringify({thesis:'判断',matrix:[{claim:'主张',counter:'待验证',verdict:'存疑',sources:['S99']}]})}
  }})}
 }}
 const saved={...state,articles:[{...article,topic:{title:'热点标题',references:[],keywords:[]}}]}
 const result=await chatTurn(ctx,{read:async()=>saved},{task:'research',articleId:'t',automatic:true})
 assert.equal(result.engine,'model')
 assert.equal(messages.length,1)
 assert.match(messages[0],/热点标题/)
 assert.deepEqual(result.data.matrix[0].sources,[])
 assert.deepEqual(schemas[0].properties.matrix.items.properties.sources.items.enum,['S1'])
 const loose=validateReport('research',{thesis:'判断',matrix:[{claim:'主张',counter:'',verdict:'存疑',sources:['S1']}]},{S1:{}})
 assert.equal(loose.matrix[0].counter,'未提供反例或限制')
 assert.deepEqual(validateReport('research',{thesis:'判断',matrix:[{claim:'主张',counter:'待核验',verdict:'存疑',sources:['https://example.org']}]},{S1:{}}).matrix[0].sources,[])
})

test('写作方案缺少暂定摘要不进入起草，重试后先确认完整方案',async()=>{
  const {run,calls,read}=fixture()
  const options={leader:true,manual:true}
  await assert.rejects(run(({task})=>{
    if(task==='chief') return model(assignment)
    if(task==='outline') return model({direction:'切口',thesis:'观点',titles:['标题'],structure:[{heading:'第一节'}]})
  },options),/摘要/)
  await assert.rejects(run(null,{...options,resume:read()}),e=>e.checkpoint==='outline')
  assert.equal(calls.some(c=>c.task==='draft'),false)
  assert.match(read().outline.text,/方案摘要/)
  assert.equal(calls.filter(c=>c.task==='chief').length,1)
})

test('重新成文期间排版留空，暂停和中断保留原稿，补跑定稿和新版本不受影响',async()=>{
  const {awaitingRewrite}=await import('../client/pipeline.js')
  const session={planFirst:true,revision:'v1'}
  for(const phase of ['running','saving','paused','error','stopped','blocked']){
    assert.equal(awaitingRewrite({...session,phase},'v1','原正文'),true)
    assert.equal(awaitingRewrite({...session,phase,finishOnly:true},'v1','原正文'),false)
  }
  assert.equal(awaitingRewrite({...session,phase:'error'},'v2','手动修改'),false)
  assert.equal(awaitingRewrite({...session,phase:'done'},'v1','新正文'),false)
})

test('旧接口只返回结构时提示重启，不进入起草',async()=>{
  const {run,calls}=fixture()
  await assert.rejects(run(({task})=>task==='chief'?model(assignment):model({structure:[{heading:'第一节'}]}),{leader:true}),/旧版方案格式/)
  assert.deepEqual(calls.map(row=>row.task),['chief','outline'])
})

test('研究员材料带上选题引用的原文节选，编号依次排开', async () => {
  const topic = { title: '热点标题', references: [
    { title: '原文A', url: 'https://a.example/1', snippet: '原文A的节选内容', publishedAt: '2026-12-17' },
    { title: '原文B', url: 'https://b.example/2', snippet: '原文B的节选内容' },
  ] }
  const job = await prepareJob('research', { direction: '作者要求' }, { ...article, topic }, state)
  assert.deepEqual(Object.keys(job.materials), ['S1', 'S2', 'S3'])
  assert.equal(job.materials.S2.标题, '原文A')
  assert.equal(job.materials.S2.正文节选, '原文A的节选内容')
  assert.equal(job.materials.S2.链接, 'https://a.example/1')
  assert.equal(job.materials.S3.正文节选, '原文B的节选内容')
})

test('选题带参考原文节选时，标准模式自动先做研究', async () => {
  const calls = []
  const withRefs = { ...article, topic: { title: '热点标题', references: [
    { title: '原文A', url: 'https://a.example/1', snippet: '有内容的节选' },
  ] } }
  await compose(withRefs, '要求', async (payload) => {
    calls.push(payload)
    const data = {
      research: { thesis: '中心句', matrix: [{ claim: '主张', sources: ['S2'], counter: '相反情形', verdict: '存疑' }] },
      outline: { direction:'写给新手',thesis:'中心句',titles:['首选'],digest:'方案摘要',structure: [{ heading: '章节' }] },
      finalize: { titles: ['第一项', '第二项'], options: ['摘要甲', '摘要乙'], titleIndex: 1, digestIndex: 0 },
    }[payload.task]
    return ['draft', 'revise'].includes(payload.task) ? { engine: 'model', text: '正文' } : { engine: 'model', data: data ?? valid }
  }, () => {}, { mode: 'standard' })
  assert.ok(calls.some(row => row.task === 'research'))
  assert.ok(calls.find(row => row.task === 'outline').context?.['证据矩阵'])
})

test('选题参考资料没有节选时，标准模式不额外跑研究', async () => {
  const calls = []
  const quiet = { ...article, topic: { title: '热点标题', references: [{ title: '原文A', url: 'https://a.example/1', snippet: '' }] } }
  await compose(quiet, '要求', async (payload) => {
    calls.push(payload)
    const data = {
      outline: { direction:'写给新手',thesis:'中心句',titles:['首选'],digest:'方案摘要',structure: [{ heading: '章节' }] },
      finalize: { titles: ['第一项', '第二项'], options: ['摘要甲', '摘要乙'], titleIndex: 1, digestIndex: 0 },
    }[payload.task]
    return ['draft', 'revise'].includes(payload.task) ? { engine: 'model', text: '正文' } : { engine: 'model', data: data ?? valid }
  }, () => {}, { mode: 'standard' })
  assert.ok(!calls.some(row => row.task === 'research'))
})

test('标准、深度模式里的风格审校也检查开头三句和缺材料支撑的段落', async () => {
  const job = await prepareJob('voice', { draft: '待审正文' }, article, state)
  assert.match(job.system, /开头三句/)
  assert.match(job.system, /缺少材料支撑/)
})

test('正文里残留资料编号或推断标注会被质检拦下，代码块里的不算', () => {
  const blocked = releaseCheck('第一段在此（S2）。\n\n## 小节\n\n这里只是推断（推断）。', '标题', '摘要')
  assert.ok(blocked.blockers.some(row => /资料编号|推断标注/.test(row)))
  const clean = releaseCheck('第一段在此。\n\n```\n示例（S2）\n```\n\n## 小节\n\n正文。', '标题', '摘要')
  assert.deepEqual(clean.blockers, [])
})

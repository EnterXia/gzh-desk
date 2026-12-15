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
      hunter: { topic: '选题', hypothesis: '假设', questions: [] },
      research: {
        thesis: '中心句',
        matrix: [{ claim: '主张', sources: ['S1'], counter: '相反情形', verdict: '存疑' }],
      },
      outline: { structure: [{ heading: '章节' }] },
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

test('标准模式双审真的并行，失败只重试失败的分支', async () => {
  const { run, calls, read } = fixture()
  let release
  const ready = new Promise((resolve) => {
    release = resolve
  })
  await assert.rejects(
    run(async (p) => {
      if (p.task === 'fact') await ready
      if (p.task === 'voice') {
        release()
        throw Error('断线')
      }
    }),
    /断线/,
  )
  assert.equal(read().voice.failure, '断线')
  const ops = await run(null, { resume: read() })
  assert.equal(calls.filter((p) => p.task === 'fact').length, 1)
  assert.equal(calls.filter((p) => p.task === 'voice').length, 2)
  assert.equal(ops[0].patch.title, '第二项')
  assert.equal(read().voice.versions[0].failure, '断线')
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

test('格式质检触发修订后回到双审，旧版意见保留', async () => {
  const { run, calls, read } = fixture()
  const ops = await run(p => {
    if (p.task === 'draft') return { engine: 'model', text: '正文 [待填]' }
  }, { mode: 'deep' })
  assert.equal(calls.filter(p => p.task === 'fact').length, 2)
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

test('标准与深度修订到上限仍继续定稿、质检和盲审，保留核对意见', async () => {
  for (const [mode, limit] of [['standard', 2], ['deep', 5]]) {
    const { run, calls, read } = fixture()
    const ops = await run(p => {
      if (p.task === 'fact') return { engine: 'model', data: { ...valid, blockers: ['无出处'] } }
      if (p.task === 'revise') return { engine: 'model', text: p.draft + '修' }
    }, { mode })
    assert.equal(calls.filter(p => p.task === 'revise').length, limit)
    assert.deepEqual(calls.slice(-2).map(p => p.task), ['finalize', 'reader'])
    assert.equal(read().gate.round, limit)
    assert.deepEqual(read().fact.response.blockers, ['无出处'])
    assert.equal(ops[0].patch.body, 'draft 正文' + '修'.repeat(limit))
    assert.equal(ops[0].patch.title, '第二项')
    assert.equal(ops[0].patch.digest, '摘要甲')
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
  assert.equal(calls.length, 6)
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
test('拒绝未知证据编号和泄漏的流程词', async () => {
  assert.throws(
    () =>
      validateReport(
        'research',
        { thesis: '主题', matrix: [{ claim: '主张', sources: ['S9'], verdict: '支持', counter: '反例' }] },
        {},
      ),
    /未知/,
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
    { topic: '稿件', hypothesis: '待核实', questions: ['什么情况下不成立'] },
    { thesis: '有条件的判断', matrix: [{ claim: '判断', sources: ['S1'], counter: '例外', verdict: '存疑' }] },
    { structure: [{ heading: '标题' }] },
    '正文',
    valid,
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
  assert.equal(calls.length, 8)
  assert.match(calls[6].system, /十五个不同角度/)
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

const assignment = {brief:'保留作者原话',reason:'已有材料足够',hunt:false,research:false,query:''}
const model = data => ({engine:'model',data})

test('阿 Q 派工，筛掉不必要的改稿要求，保留定稿和盲审',async()=>{
  const {run,calls,read}=fixture()
  const ops=await run(({task})=>{
    if(task==='chief') return model(assignment)
    if(task==='fact') return model({...valid,blockers:['匿名工具需要具体名称']})
    if(task==='decision') return model({reason:'作者明确不点名',edits:[]})
  },{leader:true})
  assert.deepEqual(calls.map(c=>c.task),['chief','outline','draft','fact','voice','decision','finalize','reader'])
  assert.equal(calls[2].context.总编派工,assignment.brief)
  assert.equal(ops[0].patch.body,'draft 正文')
  assert.ok(read().gate.ended)
  assert.deepEqual(Object.keys(calls.at(-1)).sort(),['articleId','automatic','draft','task','title'])
})

test('阿 Q 按需安排热榜、网络搜索和研究，断点续写复用已交稿步骤',async()=>{
  const {run,calls,read}=fixture()
  const sources=[{title:'资料',url:'https://go.dev/',snippet:'示例'}]
  const respond=({task})=>{
    if(task==='chief') return model({...assignment,hunt:true,query:'公开发布会'})
    if(task==='web') return model({sources})
  }
  const options={leader:true,allowSearch:true,manual:true}
  await assert.rejects(run(respond,options),e=>e.checkpoint==='hypothesis')
  await run(respond,{...options,resume:read(),approved:['hypothesis','outline','audit0','save']})
  assert.deepEqual(calls.slice(0,5).map(c=>c.task),['chief','hunter','web','research','outline'])
  assert.equal(calls[2].query,'公开发布会')
  assert.deepEqual(calls[3].sources,sources)
  assert.equal(calls[4].context.方向假设.topic,'选题')
  assert.ok(read().reader.ended)
})

test('未允许搜索时不外发关键词，只转交阿 Q 采纳的修改项',async()=>{
  const {run,calls}=fixture()
  await run(({task})=>{
    if(task==='chief') return model({...assignment,query:'不应外发'})
    if(task==='fact') return model({...valid,edits:['核对年份','补工具名称']})
    if(task==='decision') return model({reason:'年份错误',edits:['核对年份']})
  },{leader:true})
  assert.ok(!calls.some(c=>c.task==='web'))
  const revisions=calls.filter(c=>c.task==='revise')
  assert.equal(revisions.length,2)
  assert.deepEqual(revisions[0].review.edits,['核对年份'])
  assert.equal(calls.at(-1).task,'reader')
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
  assert.deepEqual(calls.map(c=>c.task),['finalize','reader'])
})

test('总编输出限定为可执行派工与修订决定，忽略模型自行添加的动作',()=>{
  assert.deepEqual(validateReport('chief',{...assignment,publish:true}),assignment)
  assert.throws(()=>validateReport('chief',{...assignment,hunt:'false'}))
  assert.throws(()=>validateReport('decision',{reason:'改',edits:'改标题'}))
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

import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'gzh-dna-run-'))
process.env.DSH_HOME = home
const { Store } = await import('../src/store.js')
const { DnaRunner, summarizeWarnings } = await import('../src/dna-run.js')

const ARTICLES = [
  '我一直觉得，工具不是答案。它更像一个需要交代清楚的实习生。\n\n先把问题写下来，再决定要不要问。\n\n## 一个具体的例子\n\n我用了三个月，才学会不把 AI 当搜索引擎。每次想偷懒的时候，它都会把懒惰放大一倍。真正难的从来不是提问，而是先把问题写清楚，写到自己都不好意思含糊。',
  '真正的信息差，不是知道，而是做过。\n\n先活下来，再谈频率。\n\n## 频率不是万能药\n\n内容库存、选题密度和业务阶段，决定了你该不该每天更新。我见过太多人把日更当成努力，结果只是把库存提前用完。写不出来的时候，问题通常在输入，不在意志力。',
  '日更不是万能药。\n\n## 什么时候该停\n\n我见过太多账号，死在日更上。停下来的那一周，我才第一次认真看后台数据：哪些题目真的被读完，哪些只是被点开。数据不会告诉你写什么，但它会告诉你别再写什么。',
]

const TYPES = ['深度分析', '短评', '访谈']
const PROFILE_JSON = JSON.stringify({ domain:'AI 科技', niche: 'AI 协作 + 内容体系', audience: '想靠写作立住的内容创作者' })

function profileFor(index) {
  return JSON.stringify({
    article_type: TYPES[index % TYPES.length],
    hook_type: '场景式',
    hook_quote: '我一直觉得，工具不是答案。',
    structure_pattern: '场景—追问—拆解—落点',
    structure: ['开头：交代场景', '转折：提出判断', '结尾：自然收束'],
    ending_type: '自然收束',
    topic_tags: ['AI', '写作'],
    source_types: ['亲历'],
    cognitive_claims: [{ claim: '工具不是答案，使用方式才是', evidence: '我一直觉得，工具不是答案。' }],
    transitions: ['更准确地说，问题不在工具。'],
    quotes: ['我一直觉得，工具不是答案。', '先活下来，再谈频率。'],
    visual: { image_functions: [], bold_usage: '很少加粗', layout: '两到四句一段' },
    notable: '',
  })
}

const layerMarkdown = `# 测试层\n\n## 一句话识别\n短句，先给判断再补场景。\n\n${'- 规则：先写判断，再补一个具体场景。\n'.repeat(12)}`

test('读稿阶段先于五层运行，并把档案、证据、元数据写回 DNA', async () => {
  const calls = []
  let readIndex = 0
  const llm = {
    prepareCall: async () => ({
      config: {},
      stream: async function* (request) {
        const system = String(request.system ?? '')
        const user = (request.messages?.[0]?.content ?? []).find(part => part.type === 'text')?.text ?? ''
        const isRead = /只输出一个 JSON/.test(system)
        // 归纳领域与读者也是一次独立调用，别和五层的返回值混在一起。
        const isProfile = /niche 和 audience/.test(system)
        calls.push(isRead ? `read:${user.match(/正在读：《([^》]+)》/)?.[1] ?? '?'}` : isProfile ? 'profile' : 'layer')
        yield { type: 'text-delta', text: isRead ? profileFor(readIndex++) : isProfile ? PROFILE_JSON : layerMarkdown }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  const ctx = {
    get(name) {
      if (name === 'llm') return llm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      return undefined
    },
  }

  const store = new Store(join(home, 'state.json'))
  await store.load()
  const runner = new DnaRunner({ store, ctx })
  const dna = await runner.create({
    name: '集成自检',
    account: '测试号',
    niche: 'AI',
    audience: '写作者',
    sources: ARTICLES.map((text, index) => ({ title: `文章 ${index + 1}`, text, date: `2026-0${index + 1}-01` })),
  })
  assert.equal(dna.sources.length, 3, '三篇语料都应保留')

  await runner.run(dna.id)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = runner.status(dna.id)
    if (status && status.status !== 'running') break
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(runner.status(dna.id).status, 'done')

  // 三次读稿调用必须发生在五层之前。
  assert.deepEqual(calls.slice(0, 3), ['read:文章 1', 'read:文章 2', 'read:文章 3'])
  assert.equal(calls.filter(row => row === 'layer').length, 5)
  // 领域与读者由模型归纳：一次调用，且在选题层蒸完之后。
  assert.equal(calls.filter(row => row === 'profile').length, 1)
  // 顺序：读稿 ×3 → 语言/结构/选题认知 → 归纳领域与读者 → 视觉 → 整合
  assert.deepEqual(calls.slice(0, 3), ['read:文章 1', 'read:文章 2', 'read:文章 3'])
  assert.deepEqual(calls.slice(3), ['layer', 'layer', 'layer', 'profile', 'layer', 'layer'])

  const saved = (await store.read()).dnAs.find(row => row.id === dna.id)
  assert.equal(Object.keys(saved.profiles).length, 3)
  assert.equal(saved.evidence.total, 6)
  assert.ok(saved.evidence.passRate >= 80, `证据通过率 ${saved.evidence.passRate}%`)
  assert.deepEqual(saved.sources.map(row => row.articleType), TYPES)
  assert.deepEqual(saved.sources[0].topicTags, ['AI', '写作'])
  assert.equal(saved.sources[0].structurePattern, '场景—追问—拆解—落点')
  assert.equal(saved.quality.checks.find(row => row.id === 'read').ok, true)
  assert.equal(saved.quality.checks.find(row => row.id === 'annotate').ok, true)
  assert.equal(saved.quality.checks.find(row => row.id === 'types').ok, true)
  assert.equal(saved.quality.checks.find(row => row.id === 'evidence').ok, true)
  assert.equal(saved.domain, 'AI 科技')
  assert.equal(saved.niche, 'AI 协作 + 内容体系')
  assert.equal(saved.audience, '想靠写作立住的内容创作者')
  assert.equal(saved.profileModel, 'test-model')
  assert.ok(saved.profileAt)
  assert.equal(saved.engine, 'model')
  assert.ok(saved.readAt)

  await store.mutate('模拟旧版', draft=>{
    const old = draft.dnAs.find(row=>row.id===dna.id)
    delete old.domain
    old.niche = '保留原有方向'
  })
  calls.length = 0
  await runner.classifyDomain(dna.id)
  const classified = (await store.read()).dnAs.find(row=>row.id===dna.id)
  assert.deepEqual(calls,['profile'])
  assert.equal(classified.domain,'AI 科技')
  assert.equal(classified.niche,'保留原有方向')
  assert.deepEqual(classified.layers,saved.layers)

  // 已有档案按内容哈希复用：再跑一次不该重新读稿。
  calls.length = 0
  await runner.run(dna.id)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = runner.status(dna.id)
    if (status && status.status !== 'running') break
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(calls.some(row => row.startsWith('read:')), false)

  // 单独补蒸一层：别的层一个字都不该动，模型也只该被叫一次。
  const before = (await store.read()).dnAs.find(row => row.id === dna.id)
  calls.length = 0
  await runner.run(dna.id, { stages: ['l6'] })
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = runner.status(dna.id)
    if (status && status.status !== 'running') break
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const after = (await store.read()).dnAs.find(row => row.id === dna.id)
  assert.deepEqual(calls, ['layer'])
  assert.equal(after.layers.l1.markdown, before.layers.l1.markdown)
  assert.equal(after.layers.l6.engine, 'model')
  assert.equal(after.progress.total, 1)
  assert.equal(after.engine, 'model')
})

after(async () => {
  await rm(home, { recursive: true, force: true })
})

test('蒸馏警告压成一句人话：几篇没读出结构、哪一层退回本地统计', () => {
  assert.equal(summarizeWarnings([]), null)
  assert.equal(
    summarizeWarnings([
      { stage: 'read', message: '《A》模型没有返回 JSON' },
      { stage: 'read', message: '《B》Expected \',\' or \'}\' after property value in JSON' },
    ]),
    '2 篇语料没读出结构',
  )
  assert.equal(
    summarizeWarnings([{ stage: 'read', message: '《A》坏' }, { stage: 'l1', message: '模型不可用' }, { stage: 'l1', message: '再来一次' }]),
    '1 篇语料没读出结构；语言层退回了本地统计',
  )
  assert.equal(summarizeWarnings([{ stage: 'read', message: '读稿没有成功任何一篇，五层将退回节选模式' }]), '读稿没能用上模型')
})

test('手动版保存后用于写作和导出，重算和重蒸保留修改，支持采用生成版', async () => {
  const { applyOps } = await import('../src/ops.js')
  const { dnaBlock } = await import('../src/ai.js')
  const { dnaDocument } = await import('../src/export.js')
  const store = new Store(join(home,'manual.json'))
  await store.load()
  const llm = { prepareCall:async()=>({config:{},stream:async function*(){
    yield {type:'text-delta',text:layerMarkdown}
    yield {type:'finish',reason:{kind:'stop'}}
  }}) }
  const runner = new DnaRunner({store,ctx:{get:key=>key==='llm'?llm:key==='agentDefaultModel'?{currentSelection:()=>({provider:'test',model:'test-model'})}:undefined}})
  const dna = await runner.create({name:'手动版',sources:[{title:'样稿',text:ARTICLES[0]}]})
  const read = async ()=>(await store.read()).dnAs.find(row=>row.id===dna.id)
  const edit = (key,layer,markdown,restore=false)=>store.mutate('修改',state=>applyOps(state,[{
    type:'style.edit',id:dna.id,key,original:layer.markdown,expectedUpdatedAt:layer.updatedAt,markdown,restore,
  }]))
  const text = '## 句式\n优先用短句，保留我的方言。'
  await assert.rejects(edit('l1',dna.layers.l1,'  '),/不能为空/)
  await edit('l1',dna.layers.l1,text)
  await assert.rejects(edit('l1',dna.layers.l1,'过期草稿'),/已更新/)
  await edit('writing',dna.layers.writing,'## 开头\n从实测写起')
  await runner.reanalyze(dna.id)
  assert.equal((await read()).layers.l1.markdown,text)
  await runner.run(dna.id,{stages:['l1']})
  for (let n=0;n<100 && runner.status(dna.id).status==='running';n++) await new Promise(resolve=>setTimeout(resolve,15))
  assert.equal(runner.status(dna.id).status,'done')
  const saved = await read()
  assert.equal(saved.layers.l1.markdown,text)
  assert.equal(saved.layers.l1.generated.engine,'model')
  assert.equal(saved.layers.writing.markdown,'## 开头\n从实测写起')
  assert.match(await dnaBlock(saved,{full:false}),/保留我的方言/)
  assert.match(dnaDocument(saved),/从实测写起/)
  await edit('l1',saved.layers.l1,null,true)
  assert.equal((await read()).layers.l1.markdown,saved.layers.l1.generated.markdown)
  await store.undo()
  assert.equal((await read()).layers.l1.markdown,text)
})

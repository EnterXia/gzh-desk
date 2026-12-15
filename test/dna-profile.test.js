import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeProfile } from '../src/dna-ai.js'

const DNA = {
  id: 'dna_profile',
  account: '山窗札记',
  sources: [{ title: '这可能是美国AI最魔幻的一天。' }, { title: '把 AI 当实习生' }],
  layers: { l3: { markdown: '## 选题逻辑\n只写自己做过的事。' }, l5: { markdown: '## 认知框架\n工具不是答案。' } },
}

/** 只会吐一段固定文本的假模型，用来验证归纳这一步的解析与兜底。 */
function ctxReturning(text) {
  return {
    get(name) {
      if (name === 'llm') {
        return {
          prepareCall: async () => ({
            config: {},
            stream: async function* () {
              yield { type: 'text-delta', text }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        }
      }
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      return undefined
    },
  }
}

const FENCE = '```'

test('归纳领域与读者：代码块里的 JSON 也能取出来，引号去掉，超长截断', async () => {
  const long = '想靠内容立住'.repeat(12)
  const text = FENCE + 'json\n{"niche":"「AI 协作 + 内容体系」","audience":"' + long + '"}\n' + FENCE + '\n以上。'
  const result = await summarizeProfile(ctxReturning(text), DNA)
  assert.equal(result.niche, 'AI 协作 + 内容体系')
  assert.equal(result.audience.length, 40)
  assert.equal(result.model, 'test-model')
})

test('只要有一个字段能归纳出来就算成功', async () => {
  const result = await summarizeProfile(ctxReturning('好的：{"niche":"AI 与写作","audience":""}'), DNA)
  assert.equal(result.niche, 'AI 与写作')
  assert.equal(result.audience, '')
})

test('模型没说人话就报错，让 dna-run 记警告并保留原值', async () => {
  await assert.rejects(() => summarizeProfile(ctxReturning('我看不出这个号在写什么。'), DNA), /JSON/)
  await assert.rejects(() => summarizeProfile(ctxReturning('{"niche":"","audience":"  "}'), DNA), /没有归纳出领域与读者/)
})

test('主领域和具体内容方向分开，拒绝把关键词列表当成主领域', async () => {
  const result = await summarizeProfile(ctxReturning('{"domain":"AI 科技领域","niche":"AI 工具实测 + Agent 工作流"}'), DNA)
  assert.equal(result.domain,'AI 科技')
  assert.equal(result.niche,'AI 工具实测 + Agent 工作流')
  const invalid = await summarizeProfile(ctxReturning('{"domain":"书评+电影","niche":"书评 + 影评"}'), DNA)
  assert.equal(invalid.domain,'')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { distillStage } from '../src/dna-ai.js'

const DNA = {
  id: 'dna_test',
  name: '自检',
  account: '测试号',
  niche: 'AI',
  audience: '写作者',
  sources: [{
    title: '文章 1',
    date: '2026-01-01',
    text: '我一直觉得，工具不是答案。它更像一个需要交代清楚的实习生。\n\n先把问题写下来，再决定要不要问。\n\n## 一个具体的例子\n\n我用了三个月，才学会不把 AI 当搜索引擎。每次想偷懒的时候，它都会把懒惰放大一倍。\n\n## 频率不是万能药\n\n内容库存与选题密度决定了你该不该每天更新。写不出来的时候，问题通常在输入。',
  }],
  profiles: {},
  evidence: { items: [], total: 0, passRate: 0 },
  stats: { articles: 0, chars: 0 },
  layers: {},
}

// 每次调用记下 user 的结尾，配合固定回复序列，就能看清「要不要再来一次」。
function stubCtx(replies) {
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
              const text = replies[Math.min(prompts.length - 1, replies.length - 1)]
              yield { type: 'text-delta', text }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        }
      },
    },
  }
}

// 25 篇语料一张配图都没有时，视觉层写得短是对的：不能按 200 字一刀切判失败。
const SHORT_VISUAL = '# 视觉风格\n\n语料里没有一张配图，正文全凭小标题和空行分段，几乎没有加粗和引用。'

test('视觉层短但有内容就算成功，不再要求 200 字', async () => {
  const { ctx, prompts } = stubCtx([SHORT_VISUAL])
  assert.ok(SHORT_VISUAL.length < 200)
  const result = await distillStage(ctx, DNA, 'l6')
  assert.equal(result.markdown.length, SHORT_VISUAL.length)
  assert.equal(result.model, 'test-model')
  assert.equal(prompts.length, 1, '够用就不该再要一遍')
})

test('其它层太短会补一次话再要，第二遍合格就收下', async () => {
  const good = `# 语言层\n\n## 一句话识别\n短句，先给判断再补场景。\n\n${'- 句长集中在 12 到 25 字，三段一换气。\n'.repeat(8)}`
  const { ctx, prompts } = stubCtx(['太短了', good])
  const result = await distillStage(ctx, DNA, 'l1')
  assert.equal(prompts.length, 2)
  assert.equal(result.markdown.length, good.trim().length)
  assert.match(prompts[1], /上一次只写了 3 字，太粗略/)
})

test('补一次还是太短，才判这一层失败', async () => {
  const { ctx, prompts } = stubCtx(['还是短'])
  await assert.rejects(() => distillStage(ctx, DNA, 'l1'), /模型返回的内容过短/)
  assert.equal(prompts.length, 2, '最多补一次，不能无限重试')
})

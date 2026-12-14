import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chunkText, evidenceDigest, imageDigest, mergeProfiles, normalizeProfile,
  profileDigest, readPrompt, readSource, verifyQuotes,
} from '../src/dna-read.js'
import { imageSources, sampleImageArticles } from '../src/dna-images.js'
import { analyzeArticle, qualityOf } from '../src/dna-stats.js'
import { DNA_STAGES } from '../src/dna-ai.js'

test('chunkText 按长度切块且不丢内容', () => {
  const text = Array.from({ length: 40 }, (_, index) => `## 小节 ${index}\n\n${'这是一个用来测试切块的段落。'.repeat(20)}`).join('\n\n')
  const chunks = chunkText(text, 3000)
  assert.ok(chunks.length > 1)
  for (const chunk of chunks) assert.ok(chunk.length <= 3000, `块长度 ${chunk.length} 超限`)
  const squash = value => value.replace(/\s+/g, '')
  assert.equal(chunks.map(squash).join(''), squash(text))
})

test('chunkText 空文本返回空数组，短文本原样返回', () => {
  assert.deepEqual(chunkText(''), [])
  assert.deepEqual(chunkText('一句话。'), ['一句话。'])
})

test('normalizeProfile 裁剪字段、去掉重复引文并补默认值', () => {
  const profile = normalizeProfile({
    article_type: '深度分析',
    hook_type: '场景式',
    topic_tags: ['AI', 'AI', '写作', '   '],
    cognitive_claims: [{ claim: '工具不是答案', evidence: '我一直觉得，工具不是答案。' }, { claim: '' }],
    quotes: ['第一句原话。', '第一句原话。', '第二句原话。', '   '],
    structure: ['开头：场景', '', '结尾：收束'],
    visual: { image_functions: ['证据型', '证据型', '数据型'], bold_usage: '几乎不用' },
  }, { source: { id: 's1', title: '标题', date: '2026-01-01' }, analysis: { type: '随笔观察' }, model: 'test', hash: 'h1' })

  assert.equal(profile.sourceId, 's1')
  assert.equal(profile.articleType, '深度分析')
  assert.deepEqual(profile.topicTags, ['AI', '写作'])
  assert.deepEqual(profile.quotes, ['第一句原话。', '第二句原话。'])
  assert.equal(profile.cognitiveClaims.length, 1)
  assert.deepEqual(profile.structure, ['开头：场景', '结尾：收束'])
  assert.deepEqual(profile.visual.imageFunctions, ['证据型', '数据型'])
  assert.equal(profile.hash, 'h1')
})

test('mergeProfiles 合并分块读出的档案', () => {
  const merged = mergeProfiles([
    { title: 'A', articleType: '访谈', quotes: ['一'], cognitiveClaims: [{ claim: 'x' }], structure: ['开头'] },
    { title: 'A', articleType: '访谈', quotes: ['二'], cognitiveClaims: [{ claim: 'y' }], structure: ['结尾'] },
  ])
  assert.deepEqual(merged.quotes, ['一', '二'])
  assert.deepEqual(merged.structure, ['开头', '结尾'])
  assert.deepEqual(merged.cognitiveClaims.map(row => row.claim), ['x', 'y'])
})

test('verifyQuotes 只认原文里的句子，忽略标点和空白差异', () => {
  const evidence = verifyQuotes(
    ['工具不是答案。', '我 一直 觉得，工具不是答案', '这句话原文里没有'],
    { s1: '我一直觉得，工具不是答案。它更像一个实习生。' },
  )
  assert.equal(evidence.total, 3)
  assert.equal(evidence.matched, 2)
  assert.equal(evidence.passRate, 67)
  assert.equal(evidence.quotes.find(row => row.quote === '工具不是答案。').sourceId, 's1')
  assert.equal(evidence.quotes.find(row => row.quote === '这句话原文里没有').ok, false)
})

test('profileDigest 覆盖每一篇并按类型分组', () => {
  const profiles = {}
  for (let index = 0; index < 30; index += 1) {
    const type = index % 2 ? '深度分析' : '短评'
    profiles[`s${index}`] = {
      title: `文章 ${index}`,
      articleType: type,
      hookType: '场景式',
      structurePattern: '场景—拆解—落点',
      quotes: [`第 ${index} 篇的原句`],
      cognitiveClaims: [{ claim: `命题 ${index}` }],
    }
  }
  const digest = profileDigest(profiles)
  assert.match(digest, /### 深度分析（15 篇）/)
  assert.match(digest, /### 短评（15 篇）/)
  for (let index = 0; index < 30; index += 1) assert.ok(digest.includes(`文章 ${index}`), `缺少文章 ${index}`)
})

test('profileDigest 超预算时压缩但不丢文章', () => {
  const profiles = {}
  for (let index = 0; index < 60; index += 1) {
    profiles[`s${index}`] = {
      title: `很长很长的标题 ${index}`,
      articleType: '深度分析',
      hookType: '场景式',
      structurePattern: '场景—追问—拆解—落点',
      quotes: ['这是一句比较长的原句，用来把摘要撑大。'],
      cognitiveClaims: [{ claim: '工具不是答案，使用方式才是' }],
    }
  }
  const digest = profileDigest(profiles, { maxChars: 2200 })
  assert.ok(digest.length <= 2300)
  for (let index = 0; index < 60; index += 1) assert.ok(digest.includes(`标题 ${index}`), `压缩后丢了 ${index}`)
})

test('readPrompt 带原文、标题和 JSON 字段要求', () => {
  const prompt = readPrompt({
    dna: { account: '测试号', niche: 'AI' },
    source: { title: '一篇文章', date: '2026-02-02' },
    text: '正文第一句。正文第二句。',
    analysis: { type: '观点评论', hook: '场景式', chars: 12 },
  })
  assert.match(prompt.user, /一篇文章/)
  assert.match(prompt.user, /正文第一句/)
  assert.match(prompt.user, /structure_pattern/)
  assert.match(prompt.user, /quotes/)
})

test('imageSources 兼容 data-src、src、协议相对地址和 Markdown', () => {
  const html = `
    <img data-src="//mmbiz.qpic.cn/a.png" src="data:image/gif;base64,xx" alt="截图一">
    <img src="https://x.com/b.jpg">
    <img data-src="//mmbiz.qpic.cn/a.png">
  `
  const rows = imageSources(html, '![图注](https://x.com/c.webp) ![重复](https://x.com/b.jpg)')
  assert.deepEqual(rows.map(row => row.src), ['https://mmbiz.qpic.cn/a.png', 'https://x.com/b.jpg', 'https://x.com/c.webp'])
  assert.equal(rows[0].alt, '截图一')
})

test('sampleImageArticles 优先配图多、最近的，并限制数量', () => {
  const sources = [
    { id: 'a', images: 4, date: '2026-01-01' },
    { id: 'b', images: 1, date: '2026-03-01' },
    { id: 'c', images: 0 },
    { id: 'd', hasHtml: true, images: 0 },
    ...Array.from({ length: 10 }, (_, index) => ({ id: `x${index}`, images: 0 })),
  ]
  const picked = sampleImageArticles(sources, { limit: 3 })
  assert.deepEqual(picked.map(row => row.id), ['a', 'b', 'd'])
})

test('evidenceDigest 和 imageDigest 只保留已验证、有功能判断的内容', () => {
  assert.match(evidenceDigest({ quotes: [{ quote: '好句子。', ok: true }, { quote: '假句子。', ok: false }] }), /好句子。/)
  assert.doesNotMatch(evidenceDigest({ quotes: [{ quote: '好句子。', ok: true }, { quote: '假句子。', ok: false }] }), /假句子。/)
  const images = imageDigest({ articles: 1, rows: [{ title: '文章', images: [{ src: 'a', function: '证据型', note: '微博截图' }] }] })
  assert.match(images, /证据型（微博截图）/)
})

test('本地统计新增副词、括号与短段指标', () => {
  const row = analyzeArticle({
    title: '其实你也会写',
    text: '其实我非常喜欢写作。其实你也可以试试（先从一百字开始）。\n\n短段。\n\n这是一个用来拉长段落的句子，它足够长，所以不会被算进短段里。',
  })
  assert.ok(row.adverbs.some(item => item.word === '其实' && item.count === 2), JSON.stringify(row.adverbs))
  assert.ok(row.adverbs.some(item => item.word === '非常'))
  assert.ok(row.parenPer1000 > 0)
  assert.ok(row.dashParenRatio === 0)
  assert.ok(row.shortParagraphRatio > 0)
})

test('qualityOf 反映读稿、结构标注、证据与配图覆盖', () => {
  const sources = ['深度分析', '短评', '访谈'].map((type, index) => ({
    id: `s${index}`,
    title: `文章 ${index}`,
    date: '2026-01-01',
    articleType: type,
    hookType: '场景式',
    structurePattern: '场景—拆解—落点',
    topicTags: ['AI'],
  }))
  const analyses = sources.map(row => ({ id: row.id, type: row.articleType }))
  const profiles = Object.fromEntries(sources.map(row => [row.id, { title: row.title, articleType: row.articleType, quotes: ['原句'] }]))
  const layers = { l5: '- 命题一\n- 命题二\n- 命题三', writing: { markdown: '短文' } }
  const quality = qualityOf({
    sources,
    analyses,
    agg: {},
    layers,
    writing: '短文',
    profiles,
    evidence: { quotes: [{ ok: true }, { ok: true }, { ok: true }], passRate: 100 },
    images: { articles: 3, rows: [] },
  })
  assert.equal(quality.profileCount, 3)
  assert.equal(quality.metaCoverage, 100)
  assert.equal(quality.annotationCoverage, 100)
  assert.ok(quality.checks.find(row => row.id === 'evidence').ok)
  assert.ok(quality.checks.find(row => row.id === 'images').ok)
})

test('DNA_STAGES 先读稿，再进入五层与整合', () => {
  assert.equal(DNA_STAGES[0].key, 'read')
  assert.deepEqual(DNA_STAGES.slice(1).map(row => row.key), ['l1', 'l2', 'l3l5', 'profile', 'l6', 'writing'])
})

/** 只会按顺序吐固定文本的假模型：第一次写坏、第二次正常，用来验证「再要一次」。 */
function ctxSequence(texts) {
  let calls = 0
  return {
    calls: () => calls,
    get(name) {
      if (name === 'llm') {
        return {
          prepareCall: async () => ({
            config: {},
            stream: async function* () {
              const text = texts[Math.min(calls, texts.length - 1)]
              calls += 1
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

const READ_SOURCE = { id: 's1', title: '标题', date: '2026-06-01' }
const READ_DNA = { id: 'd1' }

test('读稿：模型写坏 JSON 时会再要一次，救回来就不算这篇失败', async () => {
  const good = JSON.stringify({ article_type: '深度分析', quotes: ['第一句原话。'], notable: '' })
  const ctx = ctxSequence(['我看不出这段在写什么。', good])
  const profile = await readSource(ctx, { dna: READ_DNA, source: READ_SOURCE, text: '第一句原话。第二句原话。'.repeat(12) })
  assert.equal(profile.articleType, '深度分析')
  assert.deepEqual(profile.quotes, ['第一句原话。'])
  assert.equal(ctx.calls(), 2)
})

test('读稿：轻微写坏（少个逗号）就地补好，不多花一次调用', async () => {
  const ctx = ctxSequence(['{"article_type":"深度分析" "quotes":["第一句原话。"]}'])
  const profile = await readSource(ctx, { dna: READ_DNA, source: READ_SOURCE, text: '第一句原话。第二句原话。'.repeat(12) })
  assert.equal(profile.articleType, '深度分析')
  assert.equal(ctx.calls(), 1)
})

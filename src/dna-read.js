// 读稿阶段：在六层蒸馏之前，先逐篇通读全文，产出结构化档案（相当于 methodology 里的 _meta + L2 结构标注）。
// 后面的五层提示词看到的是「每篇都读过」的档案与原文证据，而不是 1500 字节选——这是风格复刻质量的来源。
import { createHash } from 'node:crypto'
import { callJson } from './ai.js'

export const READ_MAX_CHARS = 14000
// 提示词或字段变了就加一，旧档案会自动重读。
export const READ_VERSION = 1

export function hashText(text) {
  return createHash('sha1').update(String(text ?? '')).digest('hex').slice(0, 16)
}

/** 按小标题切块，块与块之间尽量不切断段落；返回的块拼起来等于原文。 */
export function chunkText(text, max = READ_MAX_CHARS) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (!source) return []
  if (source.length <= max) return [source]
  const blocks = source.split(/(?=^#{1,4}\s+)/m).filter(Boolean)
  const chunks = []
  let current = ''
  const push = () => {
    if (current.trim()) chunks.push(current.trim())
    current = ''
  }
  for (const block of blocks) {
    if (block.length > max) {
      push()
      // 单个小标题下就超长时，按段落切；段落再超长才按句号切。
      let rest = block
      while (rest.length > max) {
        let cut = rest.lastIndexOf('\n\n', max)
        if (cut < max * 0.4) cut = rest.lastIndexOf('。', max)
        if (cut < max * 0.4) cut = max
        chunks.push(rest.slice(0, cut).trim())
        rest = rest.slice(cut)
      }
      current = rest
      continue
    }
    if (current.length + block.length > max) push()
    current += block
  }
  push()
  return chunks
}

function clip(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (Array.from(text).length <= max) return text
  return `${Array.from(text).slice(0, max).join('')}…`
}

function stringList(value, max = 8, clipTo = 40) {
  if (!Array.isArray(value)) return []
  const rows = value
    .map(item => (typeof item === 'string' ? clip(item, clipTo) : ''))
    .filter(Boolean)
  return [...new Set(rows)].slice(0, max)
}

function claimList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => {
      if (typeof item === 'string') return { claim: clip(item, 60), evidence: '' }
      return { claim: clip(item?.claim, 60), evidence: clip(item?.evidence, 80) }
    })
    .filter(row => row.claim)
    .slice(0, 4)
}

function visualOf(value) {
  const visual = value && typeof value === 'object' ? value : {}
  return {
    imageFunctions: stringList(visual.image_functions ?? visual.imageFunctions, 6, 16),
    boldUsage: clip(visual.bold_usage ?? visual.boldUsage, 40),
    layout: clip(visual.layout, 60),
  }
}

/** 模型输出不可信：逐字段裁剪、去重、补默认值，坏 JSON 由调用方捕获。 */
export function normalizeProfile(raw, { source, analysis, model, hash } = {}) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const visual = visualOf(data.visual)
  return {
    sourceId: source?.id ?? '',
    title: clip(data.title || source?.title || source?.name || '未命名', 120),
    date: clip(source?.date, 20),
    articleType: clip(data.article_type ?? data.articleType ?? analysis?.type, 20),
    hookType: clip(data.hook_type ?? data.hookType ?? analysis?.hook, 12),
    hookQuote: clip(data.hook_quote ?? data.hookQuote, 80),
    structurePattern: clip(data.structure_pattern ?? data.structurePattern, 30),
    structure: stringList(data.structure, 6, 60),
    endingType: clip(data.ending_type ?? data.endingType ?? analysis?.ending, 12),
    topicTags: stringList(data.topic_tags ?? data.topicTags, 6, 12),
    sourceTypes: stringList(data.source_types ?? data.sourceTypes, 6, 12),
    cognitiveClaims: claimList(data.cognitive_claims ?? data.cognitiveClaims),
    transitions: stringList(data.transitions, 4, 60),
    quotes: stringList(data.quotes, 6, 80),
    visual,
    notable: clip(data.notable, 80),
    model: model ?? '',
    hash: hash ?? '',
    version: READ_VERSION,
    readAt: new Date().toISOString(),
  }
}

/** 同一篇被切成多块时，把多份档案并成一份。 */
export function mergeProfiles(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean)
  if (!list.length) return null
  if (list.length === 1) return list[0]
  const base = { ...list[0] }
  const pick = key => list.map(row => row[key]).find(value => value && (!Array.isArray(value) || value.length))
  for (const key of ['articleType', 'hookType', 'hookQuote', 'structurePattern', 'endingType', 'notable', 'model', 'hash']) {
    base[key] = pick(key) ?? base[key]
  }
  const union = key => [...new Set(list.flatMap(row => row[key] ?? []))].slice(0, 8)
  for (const key of ['structure', 'topicTags', 'sourceTypes', 'transitions', 'quotes']) base[key] = union(key)
  const claims = []
  const seen = new Set()
  for (const row of list) {
    for (const item of row.cognitiveClaims ?? []) {
      if (seen.has(item.claim)) continue
      seen.add(item.claim)
      claims.push(item)
    }
  }
  base.cognitiveClaims = claims.slice(0, 4)
  base.visual = {
    imageFunctions: [...new Set(list.flatMap(row => row.visual?.imageFunctions ?? []))].slice(0, 6),
    boldUsage: pick('boldUsage') || list.find(row => row.visual?.boldUsage)?.visual.boldUsage || '',
    layout: list.find(row => row.visual?.layout)?.visual.layout || '',
  }
  return base
}

export function readPrompt({ dna, source, text, analysis, part = 1, parts = 1 }) {
  const system = `你是中文非虚构写作的稿件分析员。你的任务不是评价文章，而是为后续的风格蒸馏提供可核对的事实。
只输出一个 JSON 对象，不要 Markdown、不要代码块、不要解释。
所有引文必须逐字来自原文；找不到原句就留空，绝不改写。`
  const user = `正在读：《${source?.title || source?.name || '未命名'}》（${source?.date || '日期未填'}）${parts > 1 ? `，第 ${part}/${parts} 段` : ''}
公众号/作者：${dna?.account || '未填写'}；赛道：${dna?.niche || '未填写'}；读者：${dna?.audience || '未填写'}。

本地统计关于这一篇的线索（只作参考，以原文为准）：
${JSON.stringify({
    type: analysis?.type,
    hook: analysis?.hook,
    ending: analysis?.ending,
    chars: analysis?.chars,
    paragraphs: analysis?.paragraphs,
    headings: analysis?.headingTexts?.slice(0, 10),
    images: analysis?.images,
  }, null, 1)}

原文：
<article>
${text}
</article>

请输出这个 JSON：
{
  "article_type": "访谈 | 深度分析 | 短评 | 观察 | 综述 | 方法清单 | 随笔",
  "hook_type": "问题式 | 场景式 | 数据式 | 观点式 | 引语式 | 悬念式",
  "hook_quote": "文章开头第一句或最关键的一句，逐字摘录，最多 60 字",
  "structure_pattern": "用 4 到 8 个字描述骨架，例如「场景—追问—拆解—落点」",
  "structure": ["开头：这一段在做什么", "第一次转折：在哪里、怎么转", "中段：如何推进（分点/对比/时间线/Q&A）", "结尾：如何收束"],
  "ending_type": "自然收束 | 提问收束 | 呼吁收束 | 留白收束 | 升华收束",
  "topic_tags": ["2 到 5 个题材标签"],
  "source_types": ["亲历", "观察", "对话", "数据", "书摘", "类比", "截图", "公开资料", "其他"],
  "cognitive_claims": [{"claim": "这篇在主张什么（一句话）", "evidence": "支撑这句话的原文片段，逐字"}],
  "transitions": ["1 到 3 个有代表性的过渡句或转折句，逐字摘录"],
  "quotes": ["3 到 6 句最有作者辨识度的原句，每句 12 到 60 字，逐字摘录"],
  "visual": {
    "image_functions": ["如果文中有图：证据型/演示型/数据型/叙事推进型/情绪型/权威型，按出现顺序；没有图就空数组"],
    "bold_usage": "加粗用法：强调词、整句、还是几乎不用",
    "layout": "段落长短、空行、分割线、引用块的用法"
  },
  "notable": "这篇最特别的一点，没有就留空"
}`
  return { system, user }
}

function parseProfileText(text) {
  const raw = String(text ?? '').trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
  const body = fenced ? fenced[1] : raw
  try {
    return JSON.parse(body)
  } catch {}
  const start = body.search(/[{[]/)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  if (start < 0 || end < start) throw new Error('读稿没有返回 JSON')
  return JSON.parse(body.slice(start, end + 1))
}

const STRICT_TAIL = '\n\n只输出 JSON 本体：不要解释、不要前言、不要代码块标记。'

/** 读一篇里的某一块：模型写坏 JSON 时换更硬的指令再要一次，仍然不行才算这块失败。 */
async function readJson(ctx, request) {
  try {
    return await callJson(ctx, request)
  } catch (error) {
    if (request.signal?.aborted) throw error
    return callJson(ctx, { ...request, user: `${request.user}${STRICT_TAIL}` })
  }
}

/** 读一篇（必要时分块多次调用），返回合并后的档案。 */
export async function readSource(ctx, { dna, source, text, analysis, signal }) {
  const chunks = chunkText(text)
  if (!chunks.length) throw new Error('语料为空')
  const rows = []
  let model = ''
  for (let index = 0; index < chunks.length; index += 1) {
    const prompt = readPrompt({ dna, source, text: chunks[index], analysis, part: index + 1, parts: chunks.length })
    const { data, model: used } = await readJson(ctx, {
      ...prompt,
      role: 'dna',
      maxTokens: 2200,
      signal,
      light: true,
      sessionId: `dsh-gzh-desk-read-${dna?.id ?? ''}-${source?.id ?? ''}`,
    })
    model = used || model
    rows.push(normalizeProfile(data, { source, analysis, model: used, hash: hashText(text) }))
  }
  return mergeProfiles(rows)
}

function normalizeForMatch(text) {
  return String(text ?? '')
    .replace(/[\s　]+/g, '')
    .replace(/[“”「」『』"']/g, '')
    .replace(/[，。！？；：、,.!?;:]/g, '')
}

/** 逐条核对模型摘录的「原文」是否真的在语料里；改写过的句子会被标出来。 */
export function verifyQuotes(quotes, texts) {
  const rows = []
  const buckets = Object.entries(texts ?? {}).map(([sourceId, value]) => [sourceId, normalizeForMatch(value)])
  for (const item of quotes ?? []) {
    const quote = typeof item === 'string' ? item : item?.quote
    const needle = normalizeForMatch(quote)
    if (!needle) continue
    const hit = buckets.find(([, body]) => body.includes(needle))
    rows.push({ quote: String(quote).trim(), sourceId: hit?.[0] ?? '', ok: Boolean(hit) })
  }
  const matched = rows.filter(row => row.ok).length
  return {
    quotes: rows,
    matched,
    total: rows.length,
    passRate: rows.length ? Math.round((matched / rows.length) * 100) : 0,
  }
}

const DIGEST_LINE_MAX = 260

function digestLine(profile) {
  const parts = []
  const head = `《${profile.title}》${profile.date ? ` ${profile.date}` : ''}｜${profile.articleType || '未分类'}`
  parts.push(head)
  if (profile.hookType) parts.push(`钩子:${profile.hookType}${profile.hookQuote ? `「${clip(profile.hookQuote, 30)}」` : ''}`)
  if (profile.structurePattern) parts.push(`结构:${profile.structurePattern}`)
  if (profile.structure?.length) parts.push(`骨架:${profile.structure.slice(0, 4).join(' → ')}`)
  if (profile.endingType) parts.push(`收尾:${profile.endingType}`)
  if (profile.topicTags?.length) parts.push(`题材:${profile.topicTags.join('/')}`)
  if (profile.sourceTypes?.length) parts.push(`素材:${profile.sourceTypes.join('/')}`)
  if (profile.cognitiveClaims?.length) {
    parts.push(`命题:${profile.cognitiveClaims.slice(0, 2).map(row => row.claim).join('；')}`)
  }
  if (profile.quotes?.length) parts.push(`原句:${profile.quotes.slice(0, 3).map(row => `「${clip(row, 26)}」`).join('')}`)
  if (profile.notable) parts.push(`特别:${profile.notable}`)
  const line = parts.join('｜')
  return Array.from(line).length > DIGEST_LINE_MAX ? `${Array.from(line).slice(0, DIGEST_LINE_MAX).join('')}…` : line
}

/**
 * 把全部档案压成给五层提示词用的摘要。每篇一行，按内容类型分组；
 * 超过预算时先压缩单行，不丢文章——「每篇都被读过」比「某几篇写得详细」更重要。
 */
export function profileDigest(profiles, { maxChars = 26000 } = {}) {
  const rows = Object.values(profiles ?? {}).filter(row => row && row.title)
  if (!rows.length) return ''
  const groups = new Map()
  for (const row of rows) {
    const key = row.articleType || '未分类'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  const lines = []
  for (const [type, list] of groups) {
    lines.push(`### ${type}（${list.length} 篇）`)
    for (const row of list) lines.push(`- ${digestLine(row)}`)
  }
  let text = lines.join('\n')
  if (text.length <= maxChars) return text
  // 预算不够时只保留最短的事实：标题、类型、结构、一句原句。
  const compact = []
  for (const [type, list] of groups) {
    compact.push(`### ${type}（${list.length} 篇）`)
    for (const row of list) {
      compact.push(`- 《${row.title}》｜${row.structurePattern || row.articleType || ''}｜${row.hookType || ''}｜${(row.quotes ?? [])[0] ? `「${clip(row.quotes[0], 30)}」` : ''}`)
    }
  }
  text = compact.join('\n')
  if (text.length <= maxChars) return text
  // 仍然超预算：逐行等分预算后截断，但不整段砍掉尾部——每篇都必须在场。
  const squeeze = budget => compact.map(line => {
    const chars = Array.from(line)
    return chars.length <= budget ? line : `${chars.slice(0, Math.max(6, budget - 1)).join('')}…`
  }).join('\n')
  let budget = Math.max(16, Math.floor(maxChars / Math.max(1, compact.length)) - 2)
  let squeezed = squeeze(budget)
  while (squeezed.length > maxChars && budget > 14) {
    budget -= 2
    squeezed = squeeze(budget)
  }
  return squeezed.length <= maxChars ? squeezed : `${squeezed.slice(0, maxChars)}\n……（档案已按预算截断）`

}

export function evidenceDigest(evidence, limit = 40) {
  const rows = (evidence?.quotes ?? []).filter(row => row.ok).slice(0, limit)
  if (!rows.length) return '（还没有通过验证的原文原句）'
  return rows.map(row => `- 「${row.quote}」`).join('\n')
}

export function imageDigest(images) {
  const rows = (images?.articles ? images.rows ?? [] : images?.rows) ?? []
  const lines = []
  for (const row of rows) {
    const items = (row.images ?? []).filter(item => item.function)
    if (!items.length) continue
    lines.push(`《${row.title || row.sourceId}》：${items.map(item => `${item.function}${item.note ? `（${item.note}）` : ''}`).join('、')}`)
  }
  return lines.length ? lines.join('\n') : ''
}

/** 并发读完整套语料。单篇失败只记 warning，不打断整轮蒸馏。 */
export async function readCorpus(ctx, { dna, sources, texts, analyses, existing = {}, signal, concurrency = 3, onProgress }) {
  const profiles = { ...(existing ?? {}) }
  const warnings = []
  const queue = [...sources]
  let done = 0
  let successes = 0
  let failures = 0
  const runOne = async source => {
    const text = texts[source.id] ?? ''
    if (!text.trim()) {
      warnings.push({ sourceId: source.id, message: '语料为空' })
      return
    }
    const hash = hashText(text)
    const cached = profiles[source.id]
    if (cached?.hash === hash && cached.version === READ_VERSION && cached.quotes?.length) {
      done += 1
      await onProgress?.({ profile: cached, cached: true, source, done, total: sources.length })
      return
    }
    const analysis = analyses.find(row => row.id === source.id) ?? analyses.find(row => row.title === source.title)
    try {
      const profile = await readSource(ctx, { dna, source, text, analysis, signal })
      profiles[source.id] = profile
      successes += 1
      done += 1
      await onProgress?.({ profile, cached: false, source, done, total: sources.length })
    } catch (error) {
      if (signal?.aborted) throw error
      failures += 1
      warnings.push({ sourceId: source.id, title: source.title, message: error.message })
      done += 1
      await onProgress?.({ profile: null, error, source, done, total: sources.length })
      // 模型不支持读稿时，不要在几十篇上重复失败；前 3 篇全败就停。
      if (!successes && failures >= 3) {
        queue.length = 0
        warnings.push({ sourceId: '', title: '', message: '连续 3 篇读稿失败，已停止读稿，改用节选模式' })
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const source = queue.shift()
      await runOne(source)
    }
  })
  await Promise.all(workers)
  return { profiles, warnings }
}

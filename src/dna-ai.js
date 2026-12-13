// 六层 DNA 的蒸馏提示词。每一层都带着本地统计和作者原文，不允许模型凭空归纳。
// 一次蒸馏是 5 次调用：L1 / L2 / L3-L5 / L6 / Writing-DNA 整合；失败时由 dna-run 降级到本地层。
import { callModel, LAYER_META, layerMarkdown, writingDnaMarkdown, excerpt, sourceText } from './ai.js'
import { evidenceDigest, imageDigest, profileDigest } from './dna-read.js'

// 读稿阶段已经逐篇读过全文；这里只限制一次蒸馏最多带多少篇，避免超长语料失控。
const MAX_SOURCES = 60
// 五层提示词里保留少量完整原文，用来校准摘要描述不出来的语感。
const SAMPLE_FULLTEXTS = 6

export const DNA_STAGES = [
  { key: 'read', label: '读稿', detail: '逐篇通读全文，标注结构、素材、命题、原句与配图' },
  { key: 'l1', label: '语言层', detail: '句长、用词、标点、人称' },
  { key: 'l2', label: '结构层', detail: '开头、推进、收尾的模板' },
  { key: 'l3l5', label: '选题与认知', detail: '写什么、为什么写、怎么看' },
  { key: 'l6', label: '视觉层', detail: '排版与图片习惯' },
  { key: 'writing', label: '整合 Writing-DNA', detail: '压成一份可执行的写作说明' },
]

function cleanMarkdown(text) {
  return String(text ?? '')
    .replace(/^\s*```(?:markdown|md)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/\r\n/g, '\n')
    .trim()
}

/** 没有读稿档案时的旧路径：只用前 20 篇的开头节选。保留它是为了兼容旧数据和降级。 */
async function excerptPack(dna) {
  const sources = [...(dna.sources ?? [])].slice(0, MAX_SOURCES)
  const rows = []
  for (const source of sources) {
    const text = await sourceText(dna, source)
    if (!text) continue
    rows.push(`<article title="${escape(source.title || source.name)}" date="${escape(source.date || '')}" type="${escape(source.type || '')}">\n${excerpt(text, 1500)}\n</article>`)
  }
  return rows.join('\n\n')
}

/** 最近 + 每种内容类型各取一篇，给模型听真实的句子节奏。 */
async function sampleFullTexts(dna, limit = SAMPLE_FULLTEXTS) {
  const profiles = dna.profiles ?? {}
  const rows = [...(dna.sources ?? [])]
    .filter(row => profiles[row.id])
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  const picked = []
  const seenTypes = new Set()
  for (const source of rows) {
    const type = profiles[source.id]?.articleType || ''
    if (picked.length >= limit) break
    if (type && seenTypes.has(type) && picked.length >= Math.min(3, limit)) continue
    if (type) seenTypes.add(type)
    picked.push(source)
  }
  for (const source of rows) {
    if (picked.length >= limit) break
    if (!picked.includes(source)) picked.push(source)
  }
  const blocks = []
  for (const source of picked) {
    const text = await sourceText(dna, source)
    if (!text) continue
    blocks.push(`<article title="${escape(source.title || source.name)}" date="${escape(source.date || '')}">\n${excerpt(text, 6000)}\n</article>`)
  }
  return blocks.join('\n\n')
}

async function corpusPack(dna, { digestChars = 24000, samples = SAMPLE_FULLTEXTS } = {}) {
  const profiles = dna.profiles ?? {}
  const digest = profileDigest(profiles, { maxChars: digestChars })
  if (!digest) return excerptPack(dna)
  const evidence = evidenceDigest(dna.evidence, 40)
  const images = imageDigest(dna.images)
  const sampleTexts = await sampleFullTexts(dna, samples)
  const missing = (dna.sources ?? []).filter(source => !profiles[source.id]).slice(0, 8)
  const missingBlocks = []
  for (const source of missing) {
    const text = await sourceText(dna, source)
    if (text) missingBlocks.push(`<article title="${escape(source.title || source.name)}" date="${escape(source.date || '')}">\n${excerpt(text, 1200)}\n</article>`)
  }
  return `## 全量语料的逐篇读稿档案（每一篇都读过全文）
${digest}

## 已通过原文校验的证据句
${evidence}
${images ? `\n## 抽样查看的配图功能\n${images}\n` : ''}
${missingBlocks.length ? `## 读稿失败、只能看节选的语料\n${missingBlocks.join('\n\n')}\n` : ''}
## 完整原文样本（只用于校准语感，不要照抄）
${sampleTexts || '（样本读取失败）'}`
}

function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]))
}

function profileLine(dna) {
  return `作者/公众号：${dna.account || '未命名'}；赛道：${dna.niche || '未填写'}；读者：${dna.audience || '未填写'}；语料：${dna.sources?.length ?? 0} 篇。`
}

function statsBlock(dna) {
  return `本地统计（由脚本计算，优先相信这些数字）：
\`\`\`json
${JSON.stringify(dna.stats ?? {}, null, 1)}
\`\`\``
}

function safeLayer(dna, key) {
  return layerMarkdown(dna, key) || '（暂无）'
}

function baseSystem() {
  return `你是一位中文非虚构写作的方法论编辑，专门从一位作者已有的文章里逆向出可执行的写作 DNA。
你的判断必须来自给出的读稿档案、原文和统计，不要套用通用写作课模板，也不要赞美作者。
区分「这位作者的稳定习惯」和「某篇文章的偶然选择」；只把前者写进 DNA。证据不足时明确写「样本里看不出来」，不要编。
每条规则后面尽量带上证据句；引号里的句子必须逐字来自「已通过原文校验的证据句」或原文样本。
输出 Markdown，中文，具体、可执行、能直接被另一位写作者照做。不要写前言、不要写「以下是」。`
}

function l1Prompts(dna, pack) {
  return {
    system: baseSystem(),
    user: `${profileLine(dna)}

${statsBlock(dna)}

## 本地统计已经看到的语言特征
${safeLayer(dna, 'l1')}

## 作者原文
${pack}

请写《01-语言DNA.md》，只写语言层。必须覆盖：
## 一句话识别
用一句话说清这个人写东西的辨识度（不超过 60 字）。
## 句子
句长区间、长短句如何交替、断句和标点习惯；引用 3 个原文短句作证据。
## 用词
高频实词、口头禅、称呼、语气词、绝不用的词；不要只列形容词。
## 人称与距离
用「我/你/我们」的偏好，和读者的距离是并肩、俯视还是自言自语。
## 修辞
比喻/排比/反问/设问的使用频率和分寸，给例子。
## 节奏
开头第一句、段尾、转折处各有什么习惯。
## 可执行规则
8 到 12 条「写的时候要……」和「不要……」，每条一句话。`,
  }
}

function l2Prompts(dna, pack) {
  return {
    system: baseSystem(),
    user: `${profileLine(dna)}

${statsBlock(dna)}

## 本地统计已经看到的结构特征
${safeLayer(dna, 'l2')}

## 作者原文
${pack}

请写《02-文章结构模板.md》。先用统计和原文判断这位作者常用的 3 到 5 种结构类型，再为每一种给一个可复用模板。
每种结构必须包含：
## 类型名（例如「场景—追问—拆解—落点」）
- 识别特征：开头长什么样、中间怎么推进、结尾落在哪里
- 段落配比：开头/展开/转折/收尾各占多少
- 适用选题：什么题适合，什么题不适合
- 原文例证：至少 2 篇的标题和对应段落
- 模板：用 5 到 8 个步骤写清楚，每步一句
最后写一节「## 结构检查清单」，6 到 10 条。`,
  }
}

function cognitivePrompts(dna, pack) {
  return {
    system: baseSystem(),
    user: `${profileLine(dna)}

${statsBlock(dna)}

## 本地统计已经看到的选题与认知特征
${safeLayer(dna, 'l3')}

${safeLayer(dna, 'l5')}

## 作者原文
${pack}

请一次写三份文档，用二级标题分隔，不要写别的内容：

# 03-选题逻辑.md
## 选题的母题
这位作者反复在回答的 3 到 5 个母题，每个母题说明它为什么对他/她重要。
## 选题从哪里来
触发方式（个人经历、读者问题、行业事件、读书等），按频率排序。
## 选题判断标准
他/她会写什么、不写什么；给 5 条可操作的判断。
## 标题与切入角度
标题的常用结构、切口大小、承诺方式；引用原文标题作证据。
## 可复用选题公式
5 个「当……时，写……」的公式，每个配一个示例标题。

# 04-素材策略.md
## 素材类型
亲历、观察、对话、数据、书摘、类比等，各占多少。
## 素材密度
每 1000 字大约几个例子、几个数字、几句引用。
## 素材怎么组织
先给素材还是先给判断；细节写到什么颗粒度。
## 素材边界
不写什么、不引用什么、如何处理不确定的事实。
## 采集清单
作者下次写作前应该准备哪些素材，6 条以内。

# 05-写作视角与认知框架.md
## 核心立场
用 5 条非显而易见的判断概括这位作者看世界的方式。每条必须是「主张 + 反常识点 + 原文证据」，不能是「保持热爱」这类空话。
## 常用分析框架
他/她习惯从哪些维度拆问题（时间、身份、成本、系统、权力等），各给一个例子。
## 与读者的关系
是教练、同行、观察者还是提问者；如何称呼读者。
## 价值排序
在流量、准确、有用、美感、诚实之间，原文显示出什么排序；给证据。
## 禁区
这位作者不会采取的立场、不会用的论证方式。
## 写作前自问
5 个问题，帮助新稿保持同一视角。`,
  }
}

function l6Prompts(dna, pack) {
  return {
    system: baseSystem(),
    user: `${profileLine(dna)}

${statsBlock(dna)}

## 本地统计已经看到的视觉特征
${safeLayer(dna, 'l6')}

## 作者原文（含 HTML 时保留内联样式线索）
${pack}

请写《06-视觉风格指南.md》，只写视觉与排版：
## 整体气质
3 个形容词 + 一句话解释，不要空泛。
## 字号与行距
正文字号、行高、字距、段距的区间；给推荐值。
## 标题层级
大标题、小标题、引用的处理方式。
## 颜色
正文色、强调色、背景色、分割线色；给十六进制建议，并说明为什么适合这个作者。
## 图片
封面比例与构图、配图密度、图片风格、图注写法；没有图片习惯就明确说「少图」。
## 留白与分割
什么时候用空行、什么时候用分割线、什么时候用引用块。
## 排版禁忌
5 条不要做的事。
## 公众号落地
一段可以直接交给编辑的排版说明（字号/行距/边距/强调色）。`,
  }
}

function writingPrompts(dna, pack) {
  const docs = LAYER_META.map(meta => `## ${meta.name}\n${safeLayer(dna, meta.key)}`).join('\n\n')
  return {
    system: baseSystem(),
    user: `${profileLine(dna)}

下面是已经完成的六层分析。请把它们整合成一份《Writing-DNA.md》，给真正要动笔的人用。

${docs}

## 作者原文（用于校准，不要照抄）
${pack}

硬性要求：
- 全文不超过 4000 个中文字符，越具体越好。
- 不重复五份文档的目录，要重新组织成「拿到一个新选题后怎么一步步写」。
- 必须包含这些二级标题：
## 一句话识别
## 动笔前先问
## 语言：句子与用词
## 结构：从开头到结尾
## 选题与素材
## 视角与判断
## 视觉与排版
## 写完后的检查清单
- 「写完后的检查清单」必须是 8 到 12 条可以逐条打勾的检查项，包含 DNA 一致性、事实、AI 腔、标题与摘要。
- 如果六层里有互相矛盾的地方，按「结构 > 语言/视觉 > 选题/素材/认知」的顺序取舍，并简短说明。
只输出这份 Markdown。`,
  }
}

export async function buildDnaPrompts(dna, stage) {
  // 整合阶段要同时装下五层文档，给档案和原文的预算小一些。
  const pack = await corpusPack(dna, stage === 'writing' ? { digestChars: 12000, samples: 3 } : {})
  if (!pack.trim()) throw new Error('没有可用的语料原文，无法蒸馏')
  if (stage === 'l1') return l1Prompts(dna, pack)
  if (stage === 'l2') return l2Prompts(dna, pack)
  if (stage === 'l3l5') return cognitivePrompts(dna, pack)
  if (stage === 'l6') return l6Prompts(dna, pack)
  if (stage === 'writing') return writingPrompts(dna, pack)
  throw new Error(`未知蒸馏阶段：${stage}`)
}

export function splitCognitive(markdown) {
  const matches = [...markdown.matchAll(/^#{1,2}\s*0?([345])\s*(?:[-、.．:：]\s*)?[^\n]*$/gm)]
  const parts = {}
  for (let index = 0; index < matches.length; index += 1) {
    const no = matches[index][1].replace(/^0/, '')
    const start = matches[index].index
    const end = matches[index + 1]?.index ?? markdown.length
    const key = no === '3' ? 'l3' : no === '4' ? 'l4' : 'l5'
    parts[key] = markdown.slice(start, end).trim()
  }
  if (!parts.l3) parts.l3 = markdown
  return parts
}

export async function distillStage(ctx, dna, stage, { signal } = {}) {
  const { system, user } = await buildDnaPrompts(dna, stage)
  const maxTokens = stage === 'writing' ? 6000 : stage === 'l3l5' ? 8000 : 4000
  const { text, model } = await callModel(ctx, {
    role: 'dna',
    system,
    user,
    maxTokens,
    signal,
    light: false,
    sessionId: `dsh-gzh-desk-dna-${dna.id}`,
  })
  const markdown = cleanMarkdown(text)
  if (!markdown || markdown.length < 200) throw new Error('模型返回的内容过短')
  if (stage === 'l3l5') return { markdown, model, parts: splitCognitive(markdown) }
  return { markdown, model }
}

/** 模型不可用时的降级：保留本地统计层，至少让界面能用。 */
export function localFallback(dna) {
  return {
    l1: { markdown: layerMarkdown(dna, 'l1'), engine: 'local' },
    l2: { markdown: layerMarkdown(dna, 'l2'), engine: 'local' },
    l3: { markdown: layerMarkdown(dna, 'l3'), engine: 'local' },
    l4: { markdown: layerMarkdown(dna, 'l4'), engine: 'local' },
    l5: { markdown: layerMarkdown(dna, 'l5'), engine: 'local' },
    l6: { markdown: layerMarkdown(dna, 'l6'), engine: 'local' },
    writing: { markdown: writingDnaMarkdown(dna), engine: 'local' },
  }
}

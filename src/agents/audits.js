import { articleDna, hasStyle } from '../../shared/writing-style.js'
import { roleCatalog } from '../../shared/editorial/roles.js'

function auditReport(task, data) {
  const source = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  const pick = (...keys) => keys.map((key) => source[key]).find((item) => item != null)
  const text = (value) => typeof value === 'string' ? value.trim()
    : typeof value?.text === 'string' ? value.text.trim() : ''
  const summary = text(pick('summary', '总评', '总结', '结论', 'review'))
  if (!summary) throw Error('审核必须提供 summary 总评')
  const rows = (value) => {
    if (value == null) return []
    const items = Array.isArray(value) ? value : [value]
    return items
      .map((row) => typeof row === 'string' ? row.trim()
        : row && typeof row === 'object' ? Object.values(row).map(text).filter(Boolean).join('；') : '')
      .filter(Boolean)
  }
  let blockers = rows(pick('blockers', '阻断', '必须修复'))
  let edits = rows(pick('edits', '意见', '修改', 'issues', 'suggestions'))
  // 事实顾问、风格与读者只给建议，不阻断成稿；旧模型把它们写进 blockers 时转成 edits。
  if (roleCatalog[task].advisory) {
    edits = [...blockers, ...edits]
    blockers = []
  }
  return { ...source, summary, blockers, edits }
}

function audit(definition) {
  const { id, prompt, contract, ...rest } = definition
  return {
    ...rest, id, customContract: Boolean(contract),
    retry: error => `\n<retry>${error?.message ?? '审核结果格式不完整'}。只输出 {"summary":"一句话总评","blockers":[],"edits":["具体改法"]}；blockers 和 edits 都是字符串数组，没有内容给空数组。</retry>`,
    prompt: prompt + (contract ?? ' 返回 {"summary":"判断和依据","blockers":["P0 必须修复的问题"],"edits":["P1 建议修改的位置和方法"]}。没有问题的数组留空。'),
    validate: data => auditReport(id, data),
  }
}

export const reader = audit({
  id: 'reader',
  prompt: '你是第一次看到这篇公众号的普通读者。只看标题与正文，指出会在哪句退出、哪里读不懂、标题是否兑现。不要代写，不揣测内部流程。',
  prepare: ({ body }) => ({ packet: { 标题: body.title, 正文: body.draft } }),
})

export const code = audit({
  id: 'code',
  prompt: 'Go 技术校对。逐段检查代码与叙述、边界及性能结论。仅静态审读，注明依赖条件，不得声称已运行或实测。',
  prepare: ({ body }) => ({ packet: { 待核稿: body.draft } }),
})

export const fact = audit({
  id: 'fact',
  prompt: '你是独立事实顾问，只检查最终标题、摘要和成稿中可核查的数据、引语、官方声明和疑似虚构的亲历。仅在 edits 提示原句、风险和依据，不要求返工。放过个人判断、口语、幽默和修辞性的夸张。不要要求加免责声明。口径不同不等于矛盾。缺少公开链接、匿名对比、主观听感和作者自述不能据此认定为假，有疑问列入 edits，不要求公开隐私或补造细节。不能把热榜标题当事实证明。不得声称已查阅未提供的原文。',
  topic: true,
  contract: ' 返回 {"summary":"风险概述","blockers":[],"edits":["需要作者留意的事实风险"]}，无风险时 edits 留空。',
  prepare({ body, article }) {
    const { title, digest, draft, originalBody, evidence } = body
    return { packet: { 最终标题: title, 最终摘要: digest, 待核稿: draft, 作者提供的原文: originalBody ?? article.body, 研究记录: evidence } }
  },
})

export const voice = audit({
  id: 'voice',
  prompt: '风格编辑。检查开场、语言节奏、章节推进和结尾：开头三句有没有抓住人（具体的场景、反差、冲突、悬念或数字，还是背景铺陈），哪些段落缺少材料支撑、只是空话或推断。指出套用大纲、重复套路、口头禅堆叠和虚构亲历，给出原句和具体改法。',
  focus: '按档案核对本稿，说明适用的具体规则。',
  topic: true,
  prepare({ body, article, state }) {
    const { draft, direction } = body
    let style = ''
    const recent = state.articles
      .filter((a) => a.id !== article.id && ['published', 'ready'].includes(a.status))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    const dna = articleDna(state, article)
    const packet = { 待核稿: draft, 作者要求: direction }
    if (hasStyle(dna)) {
      style = '以本稿所选风格档案为首要风格依据。逐项对照用词、句式、视角、开头与收尾。每条偏差指出风格档案依据、原句和改法。署名和口头禅仅在风格档案有明确要求时检查，不强加固定人设。最近成稿仅辅助识别重复套路，不能覆盖风格档案。'
      packet.最近成稿 = recent.filter(a => a.dnaId === dna.id).slice(0, 5).map(a => ({
        标题: a.title,
        开篇: a.body.slice(0, 350),
        章节: a.body.match(/^## .+/gm),
        结尾: a.body.slice(-220),
      }))
    } else {
      style = '没有可用的风格档案。仅按通用标准检查清晰度、连贯性和语气一致性，不推测作者身份或习惯。'
    }
    return { packet, style }
  },
})

import { roleCatalog } from '../editorial/roles.js'
import { writingAttachments } from '../attachments.js'


const valid = (value) => typeof value === 'string' && value.trim()
const strings = (rows) => Array.isArray(rows) && rows.every(valid)
// 包括旧版本检查点，事实、风格和盲读只能建议，不单独触发改稿。
function reviewData(task, data) {
  if (!roleCatalog[task]?.advisory || !strings(data?.blockers) || !strings(data?.edits)) return data
  return { ...data, edits: [...data.blockers, ...data.edits], blockers: [] }
}

export function pick(rows, index, limit) {
  if (!strings(rows) || !rows.length || !rows.some(row => row.trim())) {
    throw new Error('AI 未选出有效的标题或摘要')
  }
  const at = Number.isInteger(index) && index >= 0 && index < rows.length && rows[index]?.trim() ? index : 0
  return rows[at].trim().slice(0, limit)
}

function describe(task, result) {
  const row = result.data
  if (task === 'chief') return [row.reason,row.brief].join('\n')
  if (task === 'decision') return [row.reason,...row.edits].join('\n')
  if (task === 'web') return row.sources.map(s=>s.title+' '+s.url).join('\n') || row.warning || '没有检索到资料'
  if (task === 'outline') {
    if (
      !Array.isArray(row?.structure) ||
      !row.structure.length ||
      !row.structure.every((section) => valid(section?.heading) && strings(section.points ?? []))
    )
      throw Error('策划缺少可用章节')
    return [
      row.direction && '写作方向 · ' + row.direction,
      row.thesis && '核心判断 · ' + row.thesis,
      row.titles?.[0] && '暂定标题 · ' + row.titles[0],
      row.digest && '暂定摘要 · ' + row.digest,
      row.opening,
      ...row.structure.map((r) => [r.heading, ...(r.points ?? [])].join('\n')),
      row.ending,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (task === 'research')
    return [
      row.thesis,
      ...row.matrix.map(
        (r) => r.claim + ' · ' + r.verdict + ' [' + r.sources.join(',') + ']\n反例或限制：' + r.counter,
      ),
      ...(row.gaps ?? []),
    ].join('\n')
  if (task === 'finalize')
    return pick(row?.titles, row?.titleIndex, 64) + '\n' + pick(row?.options, row?.digestIndex, 120)
  if (['draft', 'revise'].includes(task)) {
    if (!valid(result.text)) throw Error('AI 未返回正文')
    return result.text
  }
  if (!valid(row?.summary) || !strings(row.edits) || (task !== 'review' && !strings(row.blockers)))
    throw Error('审稿意见格式不完整')
  return [row.summary, ...(row.blockers ?? []).map((x) => 'P0 · ' + x), ...row.edits.map((x) => 'P1 · ' + x)].join(
    '\n',
  )
}

export function createExecution(article, direction, request, progress, config = {}) {
  const { mode = 'quick', resume = {}, signal } = config
  const id = article.id
  const source = {
    标题: article.title,
    摘要: article.digest,
    正文: article.body,
    栏目: article.column,
    标签: article.tags,
  }
  let round = 0
  async function run(task, extra = {}, local) {
    signal?.throwIfAborted()
    const prev = resume[task]
    const cached = task !== 'fact' && [...(prev?.versions ?? []), prev].find((s) => s?.ended && s.round === round)
    if (cached)
      return { data: reviewData(task, cached.response), text: cached.text, model: cached.model, materials: cached.materials }
    const input =
      task === 'reader'
        ? { 标题: extra.title, 正文: extra.draft }
        : task === 'fact'
          ? { 最终标题:extra.title, 最终摘要:extra.digest, 待核稿:extra.draft, 原稿:extra.originalBody, 证据:extra.evidence }
        : task === 'gate'
          ? { 待检稿件: extra }
          : {
              作者要求: direction,
              原稿: ['finalize', 'voice', 'code'].includes(task) ? undefined : source,
              研究方向: extra.brief,
              搜索词: extra.query,
              证据: extra.evidence,
              补充材料: extra.context,
              写作方案: extra.outline,
              待审稿: extra.draft,
              审稿意见: extra.review,
              上轮意见: extra.previous,
            }
    progress({ task, started: Date.now(), input, round, ...(task==='fact' && {advisory:true}) })
    let result
    try {
      result = local
        ? { data: local(), model: '本地检查', engine: 'model' }
        : await request({
            articleId: id,
            task,
            automatic: true,
            ...writingAttachments(task, config.attachments),
            ...(task === 'reader' ? {} : { direction, mode }),
            ...extra,
          })
      signal?.throwIfAborted()
      result = { ...result, data: reviewData(task, result.data) }
      if (task === 'chief' && result.engine === 'model') {
        const order = result.data
        const query = config.allowSearch ? order.query : ''
        result.data = {
          ...order, query,
          research:Boolean(mode==='deep' || order.research || query ||
            (mode==='standard' && /https:\/\//i.test(article.body+' '+direction))),
        }
      }
      const { attempts, instructions, dna, model, data, raw, text, materials } = result
      const styleTrace = local || task === 'web' ? {kind:'independent'} : result.styleTrace
      progress({ task, attempts, instructions, dna, styleTrace, model, materials, response: data ?? text ?? raw })
      if (result.engine !== 'model' && !(task==='web' && result.engine==='search') && !(task==='outline' && result.fallback)) throw Error(result.warning || '未获得 AI 结果')
      if (task==='outline' && extra.planFirst &&
          (!valid(data?.direction) || !valid(data?.thesis) || !valid(data?.titles?.[0]) || !valid(data?.digest)))
        throw Error(data?.structure && !Object.hasOwn(data,'direction') && !Object.hasOwn(data,'digest')
          ? '写作服务返回了旧版方案格式。请完全退出并重新打开 DeepSeek Harness，再从中断处继续。'
          : '写作方案缺少方向、主旨、暂定标题或摘要，请重新生成方案')
      const delivery = describe(task, result)
      progress({ task, text: delivery, ended: Date.now(), response: result.data ?? text, ...(result.warning ? { warning: result.warning } : {}) })
      return result
    } catch (err) {
      if (!signal?.aborted) progress({ task, failure: err.message, attempts: result?.attempts })
      throw err
    }
  }

  const pause = (checkpoint) => {
    if (config.manual && !config.approved?.includes(checkpoint)) {
      throw Object.assign(Error('等待确认'), { checkpoint })
    }
  }
  return { run, pause, get round() { return round }, set round(value) { round = value } }
}

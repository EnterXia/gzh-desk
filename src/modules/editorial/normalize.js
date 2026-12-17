// 章节是主笔真正需要的交接内容。可选项的格式偏差不应使整篇写作中断。
export function normalizePlan(value, requirePlan, article = {}) {
  const text = v => typeof v === 'string' ? v.trim() : ''
  const list = v => (Array.isArray(v) ? v : [v])
    .map(item => text(item) || text(item?.title) || text(item?.text) || text(item?.description)).filter(Boolean)
  const source = value && typeof value === 'object' ? value : {}
  const plan = source.structure || source.sections || source.结构 || source.章节 ? source
    : source.outline ?? source.plan ?? source.data ?? source
  const info = plan && typeof plan === 'object' ? plan : {}
  let rows = Array.isArray(plan) ? plan : info.structure ?? info.sections ?? info.结构 ?? info.章节
  if (typeof rows === 'string') rows = rows.split(/\n+/).map(line => line.replace(/^[-*#>\d.、\s]+/, '').trim()).filter(Boolean)
  const hasInfo = ['thesis','主旨','direction','方向','angle','titles','title','标题','digest','摘要','summary','opening','ending']
    .some(key => text(info[key]))
  if (!Array.isArray(rows) || !rows.length) {
    if (!hasInfo) throw new Error('策划缺少章节列表（structure），需要至少一个小标题')
    const headings = [...String(article?.body ?? '').matchAll(/^##\s+(.+)$/gm)].map(match => match[1].trim())
    rows = headings.length ? headings.map(heading => ({ heading, points: [] })) : [{ heading: '正文', points: [] }]
  }
  const structure = rows.map((row, i) => {
    const heading = text(row) || text(row?.heading) || text(row?.title) || text(row?.小标题) || text(row?.name) || text(row?.section) || text(row?.subtitle)
    if (!heading) {
      if (!hasInfo) throw new Error(`策划第 ${i + 1} 节缺少小标题（heading）`)
      return { heading: `第 ${i + 1} 节`, points: list(row?.points ?? row?.keyPoints ?? row?.要点) }
    }
    return { heading, points: list(row?.points ?? row?.keyPoints ?? row?.要点) }
  })
  const fallbackTitle = [text(article?.title), text(article?.topic?.title)].find(t => t && t !== '未命名文章') || '未命名文章'
  let thesis = text(info.thesis) || text(info.主旨)
  let direction = text(info.direction) || text(info.方向) || text(info.angle)
  let titles = list(info.titles ?? info.title ?? info.标题).map(t => t.slice(0, 64))
  let digest = text(info.digest) || text(info.摘要) || text(info.summary)
  // 模型漏字段或写超长时补齐、截断，不因为一个可选字段让整篇方案作废。
  if (!thesis) thesis = direction || structure[0]?.points?.[0] || structure[0]?.heading || fallbackTitle
  if (!direction) direction = thesis || fallbackTitle
  if (!titles.length) titles = [fallbackTitle]
  if (!digest) digest = thesis.slice(0, 120) || text(article?.digest).slice(0, 120)
  digest = digest.slice(0, 120)
  if (requirePlan && (!direction || !thesis || !titles.length || !digest))
    throw Error('写作方案需包含方向 direction、主旨 thesis、首选标题 titles[0] 和摘要 digest')
  return {
    structure, thesis, direction, titles, digest,
    materials: list(info.materials), opening: text(info.opening), ending: text(info.ending),
  }
}

// 标题或摘要候选不够、索引越界、写超长，都按可用部分收口，不中断成稿。
export function normalizeFinalize(value, article = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const text = v => typeof v === 'string' ? v.trim() : ''
  const collect = (raw, limit) => [...new Set((Array.isArray(raw) ? raw : raw == null ? [] : [raw])
    .map(v => text(typeof v === 'string' ? v : v?.title ?? v?.text)).map(v => v.slice(0, limit)).filter(Boolean))]
  const titles = collect(source.titles ?? source.标题, 64)
  const options = collect(source.options ?? source.摘要, 120)
  const fallbackTitle = text(article?.title) || text(article?.topic?.title) || '未命名文章'
  const fallbackDigest = text(article?.digest) || (text(article?.body) ? text(article.body).replace(/\s+/g, ' ').slice(0, 120) : '')
  if (!titles.length) titles.push(fallbackTitle.slice(0, 64))
  if (!options.length) options.push((fallbackDigest || fallbackTitle).slice(0, 120))
  const index = (raw, length) => {
    const n = Number.isInteger(raw) ? raw : Number.parseInt(raw, 10)
    return Number.isInteger(n) && n >= 0 && n < length ? n : 0
  }
  return { ...source, titles, options, titleIndex: index(source.titleIndex, titles.length), digestIndex: index(source.digestIndex, options.length) }
}

function rowsPreview(raw) {
  const text = v => typeof v === 'string' ? v.trim() : ''
  return (Array.isArray(raw) ? raw : raw == null ? [] : [raw])
    .map(row => typeof row === 'string' ? row.trim() : row && typeof row === 'object' ? Object.values(row).map(text).filter(Boolean).join('；') : '')
    .filter(Boolean)
}

// 审稿的 JSON 契约只有 summary 和 edits 两个键。模型偶尔换成中文键名，或把 edits 写成
// {位置, 问题, 改法} 这样的对象数组，这里都收敛回 { summary, edits: string[] }。
export function normalizeReview(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const pick = (...keys) => keys.map(key => source[key]).find(item => item != null)
  const text = v => typeof v === 'string' ? v.trim()
    : typeof v?.text === 'string' ? v.text.trim() : ''
  const summary = text(pick('summary', '总评', '总结', '结论', 'review'))
    || (rowsPreview(pick('edits', '意见', '修改', 'issues', 'suggestions'))[0]) || '未发现需要修改的地方'
  const raw = pick('edits', '意见', '修改', 'issues', 'suggestions')
  const rows = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]
  const edits = rows.map(row => typeof row === 'string' ? row.trim()
    : row && typeof row === 'object' ? Object.values(row).map(text).filter(Boolean).join('；') : '')
    .filter(Boolean)
  return { ...source, summary, edits }
}

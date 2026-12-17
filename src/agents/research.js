// 仅抓取固定公共站点的公开文档，不跟随重定向，不向搜索引擎发送文章。
const docs = new Set([
  'go.dev',
  'pkg.go.dev',
  'developer.mozilla.org',
  'arxiv.org',
  'github.com',
  'docs.python.org',
  'kubernetes.io',
  'nodejs.org',
])
export function publicDocument(value, base) {
  try {
    const url = new URL(value, base)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !docs.has(url.hostname)) return null
    url.hash = ''
    return url.href
  } catch { return null }
}

export async function readDocument(value, withLinks = false) {
  const url = publicDocument(value)
  if (!url) throw Object.assign(Error('仅支持以下公开文档站点的 HTTPS 链接：' + [...docs].join('、')), {status:400})
  const res = await fetch(url, { signal: AbortSignal.timeout(7000), redirect: 'error' })
  if (!res.ok || !/^text\/(html|plain)/i.test(res.headers.get('content-type') ?? ''))
    throw Error('来源未返回网页正文')
  let html = ''
  const decoder = new TextDecoder()
  for await (const chunk of res.body) {
    html += decoder.decode(chunk, { stream: true })
    if (html.length > 400000) break
  }
  const main = html.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i)?.[1] ?? html
  const text = main
    .replace(/<(script|style|nav|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) throw Error('网页无可用文字')
  const excerpt = text.slice(0, 6500)
  if (!withLinks) return excerpt
  const links = new Map()
  for (const match of main.matchAll(/<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = publicDocument(match[1],url)
    const title = match[2].replace(/<[^>]*>/g,'').trim().slice(0,100)
    if (href && href !== url && title) links.set(href,title)
    if (links.size >= 12) break
  }
  return { url, title:new URL(url).hostname, snippet:excerpt, links:[...links].map(([url,title])=>({url,title})) }
}

export const research = {
  id: 'research',
  prompt: '研究员。针对当前稿件的主张主动找反例，逐项建立证据矩阵。只能引用输入资料编号，热榜仅算线索。证据不足则收窄结论，不能编造出处。返回 {"thesis":"证据支持的中心判断","matrix":[{"claim":"主张","sources":["S1"],"counter":"反例或不确定处","verdict":"支持、存疑或舍弃"}],"gaps":["仍需补证"]}。没有出处时 sources 为空。搜索摘要仅供定位线索，不代表已核实原文。',
  topic: true,
  maxTokens: 6000,
  retry: (error, materials) => '\n<retry>'+error?.message+'。重新交付完整研究报告，必须含非空 thesis 和 matrix，每条含 claim、counter、verdict、sources。sources 只能引用 '+Object.keys(materials ?? {}).join('、')+'；禁止引用 URL、热榜序号或自行编造编号，无依据用 [] 并说明存疑。</retry>',
  schema: materials => ({
    type:'object',required:['thesis','matrix'],properties:{
      thesis:{type:'string',minLength:1},
      matrix:{type:'array',minItems:1,items:{type:'object',required:['claim','counter','verdict','sources'],properties:{
        claim:{type:'string',minLength:1},counter:{type:'string',minLength:1},verdict:{type:'string',minLength:1},
        sources:{type:'array',items:{type:'string',enum:Object.keys(materials ?? {})}},
      }}},gaps:{type:'array',items:{type:'string'}},
    },
  }),
  async prepare({ body, article, original }) {
    const { direction, brief } = body
    const materials = { S1: { ...original, ...(article.topic ? {热点背景:article.topic} : {}) } }
    // 选题引用的参考原文（带正文节选的）单独编号，研究员才能逐条引用、指出缺口。
    const refs = (article.topic?.references ?? []).filter(row => row?.url)
    refs.forEach((row, i) => {
      materials['S' + (i + 2)] = { 标题: row.title, 链接: row.url, 正文节选: row.snippet ?? '', 日期: row.publishedAt }
    })
    const urls = [
      ...new Set(
        (article.body + '\n' + (direction ?? '')).match(/https:\/\/[a-z0-9.-]+\/[a-z0-9_./%~-]+/gi) ?? [],
      ),
    ]
      .filter((link) => {
        try {
          return docs.has(new URL(link).hostname)
        } catch {
          return false
        }
      })
      .slice(0, 4)
    const rows = await Promise.all(
      urls.map(async (url) => {
        try {
          return { url, text: await readDocument(url) }
        } catch {
          return { url }
        }
      }),
    )
    const offset = refs.length
    rows.forEach((row, i) => {
      if (row.text) materials['S' + (offset + i + 2)] = row
    })
    for (const [i,row] of (body.sources ?? []).slice(0,12).entries()) {
      materials['S'+(offset+rows.length+i+2)] = {标题:row.title, 链接:row.url, 搜索摘要:row.snippet, 日期:row.publishedAt}
    }
    const packet = { 研究方向: brief, 搜索限制:body.searchWarning, 资料: materials, 未读取: rows.filter((r) => !r.text).map((r) => r.url) }
    return { packet, materials }
  },
  validate(data, materials) {
    const source = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    const pick = (obj, ...keys) => keys.map(key => obj?.[key]).find(value => value != null)
    const text = v => typeof v === 'string' ? v.trim() : ''
    const known = Object.keys(materials ?? {})
    const list = v => Array.isArray(v) ? v : v == null ? [] : [v]
    const rawRows = pick(source, 'matrix', '证据矩阵', '证据', 'rows')
    const rows = (Array.isArray(rawRows) ? rawRows : rawRows == null ? [] : [rawRows]).map(row => {
      if (typeof row === 'string') return { claim: row.trim(), counter: '未提供反例或限制', verdict: '存疑', sources: [] }
      const claim = text(pick(row, 'claim', '主张', '判断', '观点'))
      if (!claim) return null
      const rawSources = pick(row, 'sources', '来源', '出处')
      const sources = (Array.isArray(rawSources) ? rawSources : typeof rawSources === 'string' ? rawSources.split(/[\s,，、;；]+/) : [])
        .map(id => typeof id === 'string' ? id.trim().replace(/^\[(S\d+)\]$/i, '$1').toUpperCase() : '')
        .filter(id => id && known.includes(id))
      return {
        claim,
        counter: text(pick(row, 'counter', '反例', '限制', '反例或不确定处')) || '未提供反例或限制',
        verdict: text(pick(row, 'verdict', '结论', '判定')) || '存疑',
        sources: [...new Set(sources)],
      }
    }).filter(Boolean)
    const thesis = text(pick(source, 'thesis', '中心判断', '结论', '主旨')) || rows[0]?.claim || ''
    if (!thesis) throw Error('研究结论 thesis 缺失或为空')
    if (!rows.length) rows.push({ claim: thesis, counter: '未提供反例或限制', verdict: '存疑', sources: [] })
    const gaps = list(pick(source, 'gaps', '缺口', '仍需补证')).map(v => typeof v === 'string' ? v.trim() : '').filter(Boolean)
    return { thesis, matrix: rows, gaps }
  },
}

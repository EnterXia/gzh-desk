import { publicationDate } from '../../../shared/publication.js'

function decode(value = '') {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code) => {
      const n = Number(code.replace(/^x/i, '0x'))
      return n <= 0x10ffff ? String.fromCodePoint(n) : ''
    }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
}

const text = value => decode(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const tag = (body, name) => text(new RegExp('<'+name+'\\b[^>]*>([\\s\\S]*?)</'+name+'>','i').exec(body)?.[1])

export function parseFeed(xml) {
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].slice(0, 80).map(([, , body]) => {
    const date = tag(body, 'pubDate') || tag(body, 'published')
    // 36氪使用 YYYY-MM-DD HH:mm:ss  +0800。
    const normalized = date.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\s+([+-]\d{2})(\d{2})$/, '$1T$2$3:$4')
    return {
      title: tag(body, 'title'),
      url: tag(body, 'link') || decode(/<link\b[^>]*href=["']([^"']+)/i.exec(body)?.[1]),
      publishedAt: publicationDate(normalized),
      snippet: (tag(body, 'description') || tag(body, 'summary') || tag(body, 'content')).slice(0, 500),
    }
  }).filter(row => row.title && /^https?:\/\//.test(row.url))
}

function newsroom(html) {
  const rows = new Map()
  for (const [, url, body] of html.matchAll(/<a\b[^>]*href=["'](\/news\/[^"'?#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const row = rows.get(url) ?? { url }
    row.title ||= tag(body, 'h3') || tag(body, 'h2')
    row.snippet ||= tag(body, 'p')
    rows.set(url, row)
  }
  return [...rows.values()]
}

function updates(html) {
  let publishedAt
  const rows = []
  for (const [, level, anchor, body] of html.matchAll(/<h([23])\b[^>]*\bid=["']([^"']+)["'][^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const title = text(body).replace(/\u200b/g, '').trim()
    if (level === '2') publishedAt = title.match(/\d{4}-\d{2}-\d{2}/)?.[0]
    else if (publishedAt) rows.push({ title, url: '#' + anchor, publishedAt })
  }
  return rows
}

function parseApi(raw) {
  try { return JSON.parse(raw) } catch { throw Error('原站未返回 JSON，可能需要验证或接口已变更') }
}

async function apiRows(spec, raw, fetchText, signal, timeoutMs) {
  const data = parseApi(raw)
  if (spec.id === 'github' && Array.isArray(data?.items)) return data.items.map(r => ({
    title: r.full_name, stars:r.stargazers_count, url: r.html_url, heat: '★ ' + r.stargazers_count, snippet: r.description, publishedAt: r.created_at,
  }))
  if (!Array.isArray(data)) throw Error('原站数据结构异常')
  if (spec.id === 'huggingface') return data.map(r => ({
    title: r.id, url: '/' + r.id, heat: r.likes == null ? '' : r.likes + ' 赞', snippet: r.pipeline_tag, publishedAt: r.createdAt,
  }))
  if (spec.id === 'v2ex') return data.map(r => ({
    title: r.title, url: r.url, heat: r.replies + ' 回复', snippet: r.content, publishedAt: r.created,
  }))
  // HN 的榜单只返回 ID。限制并发和总等待时间，单条删除或失败不阻塞整榜。
  const ids = data.filter(Number.isSafeInteger).slice(0, 15)
  const rows = []
  let index = 0
  const deadline = Date.now() + timeoutMs
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (index < ids.length && Date.now() < deadline) {
      signal?.throwIfAborted()
      const i = index++
      const url = 'https://hacker-news.firebaseio.com/v0/item/' + ids[i] + '.json'
      try {
        const r = parseApi(await fetchText({ ...spec, url }, signal, Math.max(1, deadline - Date.now())))
        if (r?.id === ids[i] && r.title && !r.dead && !r.deleted) rows[i] = {
          title: r.title, url: 'https://news.ycombinator.com/item?id=' + ids[i], heat: r.score + ' 分', publishedAt: r.time,
        }
      } catch { signal?.throwIfAborted() }
    }
  }))
  return rows.filter(Boolean)
}

export async function directRows(spec, fetchText, signal, timeoutMs = 12000, query = '') {
  const endpoint = new URL(spec.url)
  if (query && spec.searchable) endpoint.searchParams.set(spec.id === 'github' ? 'q' : 'search', query)
  const raw = await fetchText({ ...spec, url: endpoint.href }, signal, timeoutMs)
  const items = spec.transport === 'api' ? await apiRows(spec, raw, fetchText, signal, timeoutMs)
    : spec.id === 'anthropic' ? newsroom(raw)
    : spec.id === 'deepseek' ? updates(raw) : parseFeed(raw)
  const rows = []
  const seen = new Set()
  for (const row of items) {
    if (!row.title || !row.url) continue
    let url
    try { url = new URL(row.url, spec.url) } catch { continue }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        !(url.hostname === spec.domain || url.hostname.endsWith('.' + spec.domain)) || seen.has(url.href)) continue
    seen.add(url.href)
    const publishedAt = publicationDate(row.publishedAt)
    rows.push({ title: row.title.trim().slice(0, 220), link: url.href, rank: rows.length + 1,
      heat: row.heat ?? '', ...(Number.isFinite(row.stars) && { stars:row.stars }), ...(row.snippet && { snippet: text(row.snippet).slice(0, 600) }), ...(publishedAt && { publishedAt }) })
    if (rows.length === 80) break
  }
  if (!rows.length && !(query && spec.searchable && !items.length)) throw Error('未返回可读条目，可能是访问验证页或原站格式变化')
  return rows
}

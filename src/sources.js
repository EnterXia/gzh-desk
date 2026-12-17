import { professionalSources } from './professional-sources.js'
import { directRows } from './modules/topics/direct.js'
import { publicationDate } from '../shared/publication.js'

// 热点源：从「今天榜上有什么」这一步开始就可插拔。
// 一个源就是一条声明——抓哪个地址、按什么格式读、标题在哪个字段——不是一段要执行的脚本，
// 所以用户可以自己加源，而不用把任意代码塞进工作台。
//
// 三件事在这里定死：
//   1. 内置源只是默认值，不是唯一路径；关掉、加自己的都行。
//   2. 多源聚合：轮着取各源的第 1 名，去重后截断，不让单个榜把前面塞满。
//   3. 抓取失败只影响那一个源，报告里写清楚哪个挂了、为什么。
import { directionOf, normalizeDirection, splitTerms } from './directions.js'

export const TITLE_LIMIT = 60
export const HEAT_LIMIT = 16
export const MAX_CUSTOM = 8
export const MIN_LIMIT = 10
export const MAX_LIMIT = 80
export const DEFAULT_LIMIT = 40

/**
 * 内置源。只放不需要登录、也不需要签名的公开榜——要登录的榜（微博 403、知乎 401、
 * B 站风控）一律不进这张表：一个点了必然报错的开关，比没有这个开关更糟。
 * 字段名会随对方改版变化，变了就在设置里关掉，或者自己加一个源。
 */
export const SOURCE_PRESETS = [
  {
    id: 'baidu',
    name: '百度热搜',
    note: '全网综合，最稳的一个',
    url: 'https://top.baidu.com/api/board?platform=wise&tab=realtime',
    format: 'json',
    path: 'data.cards.0.content.0.content',
    title: 'word',
    link: 'https://www.baidu.com/s?wd=__TITLE__',
  },
  {
    id: 'toutiao',
    name: '头条热榜',
    note: '偏社会与产业',
    url: 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc',
    format: 'json',
    path: 'data',
    title: 'Title',
    heat: 'HotValue',
    link: 'Url',
  },
  {
    id: 'douyin',
    name: '抖音热榜',
    note: '偏生活与消费',
    url: 'https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/',
    format: 'json',
    path: 'word_list',
    title: 'word',
    heat: 'hot_value',
  },
  {
    id: 'ithome',
    name: 'IT之家',
    note: '科技快讯，偏产品与硬件',
    url: 'https://api.ithome.com/json/newslist/news',
    format: 'json',
    path: 'newslist',
    title: 'title',
    heat: 'hitcount',
    link: 'url',
  },
  {
    id: 'sspai',
    name: '少数派',
    note: '生活科技，适合长文选题',
    url: 'https://sspai.com/api/v1/article/index/page/get?limit=20&offset=0',
    format: 'json',
    path: 'data',
    title: 'title',
    heat: 'like_count',
    link: 'https://sspai.com/post/__ID__',
  },
  {
    id: 'douban',
    name: '豆瓣电影',
    note: '文化娱乐，偏情绪与话题',
    url: 'https://movie.douban.com/j/search_subjects?type=movie&tag=%E7%83%AD%E9%97%A8&page_limit=20&page_start=0',
    format: 'json',
    path: 'subjects',
    title: 'title',
    heat: 'rate',
    link: 'url',
  },
  {
    id: 'juejin',
    name: '掘金热榜',
    note: '技术社区，偏开发者话题',
    url: 'https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot',
    format: 'json',
    path: 'data',
    title: 'content.title',
    heat: 'content_counter.hot_rank',
    link: 'https://juejin.cn/post/__ID__',
    enabled: false,
  },
]

SOURCE_PRESETS.push(...professionalSources)

export const PRESET_IDS = SOURCE_PRESETS.map(row => row.id)

export const SOURCES_DEFAULTS = {
  /** 预设源的开关；没出现在这里的按预设自己的默认值。 */
  enabled: Object.fromEntries(SOURCE_PRESETS.map(row => [row.id, row.enabled !== false])),
  /** 自己加的源。 */
  custom: [],
  /** 聚合后最多交给模型多少条热榜。 */
  limit: DEFAULT_LIMIT,
}

/* ── 文本收口 ───────────────────────────────────────────── */

function flatText(value, limit) {
  const flat = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value : ''
  return flat.replace(/\s+/g, ' ').trim().slice(0, limit)
}

/** 判断两条热榜是不是同一件事：去掉标点空格、忽略大小写之后比较。 */
export function titleKey(title) {
  return flatText(title, TITLE_LIMIT)
    .replace(/[\s，。！？、：；""''《》“”‘’（）()［］[\]{}<>·\-—–~!@#$%^&*_+=|\\/.,:;"']/g, '')
    .toLowerCase()
}

/* ── 读 JSON 里的字段 ───────────────────────────────────── */

/** 'data.cards.0.content' 这样的路径；空路径就是原值。 */
export function readPath(value, path) {
  const key = flatText(path, 120)
  if (!key) return value
  let current = value
  for (const part of key.split('.')) {
    if (current === null || current === undefined) return undefined
    if (typeof current !== 'object') return undefined
    current = current[part]
  }
  return current
}

const LIKELY_KEYS = ['data', 'items', 'list', 'result', 'content', 'word_list', 'realtime']

const MAX_DEPTH = 5

/** 宽搜出所有候选数组，常见字段名优先，免得在一堆统计数组里迷路。 */
function collectArrays(value, depth = MAX_DEPTH) {
  const found = []
  const queue = [[value, 0]]
  const seen = new Set()
  while (queue.length) {
    const [node, level] = queue.shift()
    if (!node || typeof node !== 'object' || seen.has(node) || level > depth) continue
    seen.add(node)
    if (Array.isArray(node)) {
      found.push(node)
      // 数组里的对象也要往下走：榜单常常是「数组里再套一层数组」。
      for (const item of node) {
        if (item && typeof item === 'object') queue.push([item, level + 1])
      }
      continue
    }
    for (const key of LIKELY_KEYS) {
      if (key in node) queue.unshift([node[key], level + 1])
    }
    for (const child of Object.values(node)) {
      if (child && typeof child === 'object') queue.push([child, level + 1])
    }
  }
  return found
}

const TITLE_FIELDS = ['title', 'word', 'name', 'query', 'keyword', 'Title', 'Word', 'Name', 'Query']

/** 榜单条目里可能放 id 的字段，用来拼详情页链接（掘金把 id 藏在 content 里）。 */
const ID_FIELDS = ['id', 'qid', 'qid_str', 'content_id', 'content.content_id', 'newsid']

/** 标题字段的候选顺序：设置里写的最先，其余按常见字段名兜底。 */
function fieldsOf(spec) {
  return [spec.title, ...TITLE_FIELDS].filter(Boolean)
}

function firstField(item, fields) {
  if (!item || typeof item !== 'object') return ''
  for (const field of fields) {
    const value = readPath(item, field)
    const flat = flatText(value, TITLE_LIMIT)
    if (flat) return flat
  }
  return ''
}

function makeLink(spec, item, title) {
  const raw = spec.link ? readPath(item, spec.link) : ''
  const id = item && typeof item === 'object'
    ? flatText(ID_FIELDS.map(field => readPath(item, field)).find(value => value !== undefined && value !== null) ?? '', 40)
    : ''
  const direct = flatText(raw, 300)
  if (direct) return /^https?:\/\//.test(direct) ? direct : safeUrl(direct, spec.url)
  if (!spec.link) return ''
  if (spec.link.includes('__TITLE__')) return spec.link.replace('__TITLE__', encodeURIComponent(title))
  if (spec.link.includes('__ID__')) return id ? spec.link.replace('__ID__', encodeURIComponent(id)) : ''
  return spec.link
}

function safeUrl(href, base) {
  try {
    return new URL(href, base).toString()
  } catch {
    return ''
  }
}

/* ── 三种格式 ───────────────────────────────────────────── */

function rankMarkerFree(line) {
  return line.replace(/^\s*(?:#|＃|\d{1,3}[.、)．]\s*|[-*·]\s*)/, '').trim()
}

function parseJson(body, spec) {
  let data
  try {
    data = JSON.parse(body)
  } catch {
    return []
  }
  const titles = fieldsOf(spec)
  const located = readPath(data, spec.path)
  const spread = [
    ...(Array.isArray(located) ? [located] : []),
    ...collectArrays(located === undefined ? data : located),
  ]
  // 榜单结构常常套两层（cards[].content[].content[]），所以选「真的读得出标题」的那一层，
  // 而不是硬性相信设置里写的那条路径。
  const list = spread.find(rows => rows.some(item => firstField(item, titles)))
    ?? (Array.isArray(located) ? located : [])
  if (!Array.isArray(list) || !list.length) return []
  return list.map(item => {
    const title = firstField(item, titles)
    const publishedAt = publicationDate(item?.publishedAt ?? item?.published_at ?? item?.publish_time ??
      item?.publishTime ?? item?.pubDate ?? item?.datePublished ?? item?.postdate ??
      item?.released_at ?? item?.content?.publish_time)
    return {
      ...(publishedAt && {publishedAt}),
      title,
      heat: flatText(readPath(item, spec.heat), HEAT_LIMIT),
      link: makeLink(spec, item, title) || (/^https?:/.test(item?.url??'')?item.url:''),
      snippet:flatText(item?.snippet,600),
    }
  })
}

function parseHtml(body, spec) {
  const pattern = flatText(spec.pattern, 400)
  if (!pattern) return []
  let regex
  try {
    regex = new RegExp(pattern, 'gi')
  } catch {
    return []
  }
  const rows = []
  for (const match of body.matchAll(regex)) {
    const groups = match.groups ?? {}
    const title = flatText(groups.title ?? match[1], TITLE_LIMIT)
    if (!title) continue
    const href = flatText(groups.link ?? match[3], 300)
    rows.push({
      title,
      heat: flatText(groups.heat ?? match[2], HEAT_LIMIT),
      link: href ? safeUrl(href, spec.url) : '',
    })
  }
  return rows
}

function parseText(body) {
  return body.split(/\r?\n/)
    .map(line => rankMarkerFree(line))
    .filter(line => line.length > 1)
    .map(line => ({ title: line.replace(/\s+/g, ' '), heat: '', link: '' }))
}

/**
 * 把一次抓取结果读成 [{title, heat, link}]。
 * 读不出来就返回空数组——调用方据此判断「这个源今天没货」。
 */
export function parseHotItems(body, spec = {}) {
  const raw = typeof body === 'string' ? body : ''
  if (!raw.trim()) return []
  const format = ['json', 'html', 'text'].includes(spec.format) ? spec.format : 'json'
  const parsed = format === 'html' ? parseHtml(raw, spec) : format === 'text' ? parseText(raw) : parseJson(raw, spec)
  return parsed
    .map((row, index) => ({
      title: row.title,
      heat: row.heat,
      link: row.link || '',
      rank: index + 1,
      ...(row.snippet && {snippet:row.snippet}),
      ...(row.publishedAt && {publishedAt:row.publishedAt}),
    }))
    .filter(row => row.title)
}

/* ── 源的规范化 ─────────────────────────────────────────── */

function shortHash(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36).slice(0, 6)
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** 校验一个源。地址不是 http(s) 就返回 null——宁可不加，也不要一个点了没反应的开关。 */
export function normalizeSource(input) {
  if (!input || typeof input !== 'object') return null
  const url = flatText(input.url, 500)
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return null
  const name = flatText(input.name, 24) || hostOf(url) || '自定义源'
  const format = ['json', 'html', 'text'].includes(input.format) ? input.format : 'json'
  const pattern = flatText(input.pattern, 400)
  if (format === 'html' && !pattern) return null
  const given = flatText(input.id, 40)
  return {
    id: /^custom_/.test(given) ? given : `custom_${shortHash(url)}`,
    name,
    url,
    format,
    path: flatText(input.path, 120),
    title: flatText(input.title, 40),
    heat: flatText(input.heat, 40),
    link: flatText(input.link, 300),
    pattern,
    enabled: input.enabled !== false,
    custom: true,
  }
}

/** 聚合用的上限：只要是个正数就照办，不套设置里那个 10-80 的范围。 */
function capLimit(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.round(number)))
}

function cleanLimit(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return fallback
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.round(number)))
}

/** 存进设置里的形状。认不出来的预设键丢掉，自定义源按地址去重、最多 8 个。 */
export function normalizeSources(input, current) {
  const source = input && typeof input === 'object' ? input : {}
  const prev = current && typeof current === 'object' ? current : {}
  const rawEnabled = source.enabled && typeof source.enabled === 'object'
    ? source.enabled
    : prev.enabled && typeof prev.enabled === 'object' ? prev.enabled : {}
  const enabled = {}
  for (const preset of SOURCE_PRESETS) {
    const value = rawEnabled[preset.id]
    enabled[preset.id] = typeof value === 'boolean'
      ? value
      : (prev.enabled?.[preset.id] ?? (preset.enabled !== false))
  }
  const rawCustom = Array.isArray(source.custom) ? source.custom : Array.isArray(prev.custom) ? prev.custom : []
  const custom = []
  const seenUrl = new Set()
  for (const row of rawCustom) {
    if (custom.length >= MAX_CUSTOM) break
    const clean = normalizeSource(row)
    if (!clean || seenUrl.has(clean.url)) continue
    seenUrl.add(clean.url)
    custom.push(clean)
  }
  return {
    enabled,
    custom,
    limit: cleanLimit(source.limit, cleanLimit(prev.limit, DEFAULT_LIMIT)),
  }
}

/** 这次真的要抓的源：开着的预设 + 开着的自定义。 */
export function resolveSources(input) {
  const value = normalizeSources(input)
  const presets = SOURCE_PRESETS
    .filter(row => value.enabled[row.id])
    .map(row => ({ ...row, custom: false }))
  return [...presets, ...value.custom.filter(row => row.enabled !== false)]
}

/** 这个方向关心的词：方向自带的 + 用户填的关注词（关注词排在前面，更容易命中）。 */
export function directionTerms(directionId, keywords) {
  const direction = directionOf(normalizeDirection(directionId))
  const words = splitTerms(keywords)
  if (direction.id === 'custom') return words
  return [...new Set([...words, ...direction.terms])].slice(0, 6)
}

/* ── 聚合 ───────────────────────────────────────────────── */

/**
 * 轮着取：每个源的第 1 名先来，再第 2 名……这样单个榜写得再长也压不住别的榜。
 * 顺带去重（同一件事在三个榜上都挂着是常态）。
 */
export function aggregate(rows, { limit = DEFAULT_LIMIT } = {}) {
  const buckets = new Map()
  for (const row of rows ?? []) {
    const title = flatText(row?.title, TITLE_LIMIT)
    if (!title) continue
    const key = String(row?.sourceId ?? '')
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push({ ...row, title })
  }
  const ordered = []
  const seen = new Set()
  let dropped = 0
  const longest = Math.max(0, ...[...buckets.values()].map(list => list.length))
  for (let index = 0; index < longest; index += 1) {
    for (const list of buckets.values()) {
      const row = list[index]
      if (!row) continue
      const key = titleKey(row.title)
      if (!key || seen.has(key)) {
        dropped += 1
        continue
      }
      seen.add(key)
      ordered.push(row)
    }
  }
  const cap = capLimit(limit)
  const items = ordered.slice(0, cap)
  return { items, dropped: dropped + Math.max(0, ordered.length - items.length) }
}

/** 方向相关的排前面，但其余条目照样留着——热榜本来就是综合的，硬过滤会把今天最有话题的那条丢掉。 */
export function prioritize(items, terms) {
  const words = (terms ?? []).map(word => flatText(word, 20).toLowerCase()).filter(Boolean)
  if (!words.length) return [...(items ?? [])]
  const hit = []
  const rest = []
  for (const row of items ?? []) {
    const title = flatText(row?.title, TITLE_LIMIT).toLowerCase()
    if (words.some(word => title.includes(word))) hit.push(row)
    else rest.push(row)
  }
  return [...hit, ...rest]
}

/* ── 抓取 ───────────────────────────────────────────────── */

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

/** 默认抓取器：带浏览器 UA（不少榜直接挡爬虫 UA），超时自己兜。 */
export async function defaultFetchText(spec, signal, timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('抓取超时')), timeoutMs)
  const relay = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason)
    else signal.addEventListener('abort', relay, { once: true })
  }
  try {
    const response = await fetch(spec.url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        accept: ['rss', 'atom'].includes(spec.transport) ? 'application/rss+xml,application/atom+xml,application/xml,text/xml,*/*' : spec.format === 'html' ? 'text/html,application/xhtml+xml' : 'application/json,text/plain,*/*',
        'accept-language': 'zh-CN,zh;q=0.9',
        'user-agent': UA,
      },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.text()
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener?.('abort', relay)
  }
}

/** 从网页里取一段纯文本节选，给被选题引用的参考资料补上写作时能用的内容。 */
export function pageExcerpt(html, limit = 600) {
  const text = String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
  return text.slice(0, limit)
}

/** 抓一个参考链接的正文节选。抓不到就返回空串：参考文献多一段少一段都不能打断选题。 */
export async function fetchExcerpt(url, { fetchText = defaultFetchText, signal, timeoutMs = 6000, limit = 600 } = {}) {
  if (!/^https?:\/\//i.test(String(url ?? ''))) return ''
  try {
    return pageExcerpt(await fetchText({ url, format: 'html' }, signal, timeoutMs), limit)
  } catch {
    return ''
  }
}

/**
 * 抓一组源并聚合成一份热榜。
 * 一个源挂了只记在报告里，不影响别的源——热榜这东西本来就是谁快谁准就用谁。
 */
export async function fetchHotlist({
  collector, includeRows=false,
  sources = [],
  fetchText = defaultFetchText,
  signal,
  timeoutMs = 8000,
  limit = DEFAULT_LIMIT,
  terms = [],
} = {}) {
  const active = (sources ?? []).filter(row => row && (row.url || row.id))
  if (!active.length) {
    return { items: [], reports: [], used: false, dropped: 0, error: '没有启用的热点源' }
  }
  const settled = await Promise.all(active.map(async spec => {
    const startedAt = Date.now()
    try {
      const batch = collector ? await collector.collect(spec,{timeoutMs}) : null
      const rows = batch?.rows ?? await readRows(spec, fetchText, signal, timeoutMs)
      return {
        spec,
        rows: rows.map(row => ({ ...row, ...(batch?.stale && {stale:true}), sourceId: spec.id, sourceName: spec.name })),
        report: { id: spec.id, name: spec.name, ok: !batch?.error, count: rows.length, error: batch?.error ?? null, ...(batch && {cached:batch.cached,stale:batch.stale,fetchedAt:batch.fetchedAt}), ms: Date.now() - startedAt },
      }
    } catch (error) {
      return {
        spec,
        rows: [],
        report: {
          id: spec.id,
          name: spec.name,
          ok: false,
          count: 0,
          error: flatText(error?.message || '抓取失败', 120),
          ms: Date.now() - startedAt,
        },
      }
    }
  }))
  const reports = settled.map(row => row.report)
  const all = settled.flatMap(row => row.rows)
  const { items, dropped } = aggregate(prioritize(all, terms), { limit })
  return {
    items,
    ...(includeRows && {rows:all}),
    reports,
    used: items.length > 0,
    dropped,
    error: items.length ? null : (reports.find(row => row.error)?.error || '所有热点源都没读出条目'),
  }
}

export async function readRows(spec, fetchText, signal, timeoutMs, query = '') {
  if (spec.transport) {
    try {
      return await directRows(spec, fetchText, signal, timeoutMs, query)
    } catch (error) {
      if (signal?.aborted) throw error
      const code = error.cause?.code
      const reason = code === 'ECONNRESET' ? '原站连接被重置'
        : code === 'UND_ERR_CONNECT_TIMEOUT' ? '连接原站超时'
        : code === 'ENOTFOUND' ? '原站域名解析失败' : error.message
      throw new Error(spec.name + ' 直连失败：' + reason, { cause: error })
    }
  }
  return parseHotItems(await fetchText(spec, signal, timeoutMs), spec)
}

/** 单榜按来源顺序展示，独立于模型的方向排序、去重和输入条数设置。 */
export async function readBoard(settings, id, fetchText = defaultFetchText, query = '', {collector,force} = {}) {
  const spec = resolveSources(settings).find(row => row.id === id)
  if (!spec) return null
  const keyword = query.trim().slice(0, 100)
  const batch = collector ? await collector.collect(spec,{query:keyword,force}) : null
  const rows = batch?.rows ?? await readRows(spec, fetchText, undefined, undefined, keyword)
  return {
    items: rows.slice(0, MAX_LIMIT),
    total: batch?.total ?? rows.length,
    fetchedAt: batch?.fetchedAt ?? new Date().toISOString(),
    ...(batch && {expiresAt:batch.expiresAt,cached:batch.cached,stale:batch.stale,error:batch.error,warning:batch.warning}),
    ...(spec.transport && { notice: keyword && spec.searchable
      ? spec.name + ' 原站 API 搜索结果' : spec.note + ' · 直接读取原站，按来源顺序展示' }),
  }
}

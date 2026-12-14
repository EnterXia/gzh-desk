// 热点与选题发现：先用宿主提供的联网检索拿到最近的材料，再让「热点与选题」这个用途的模型归纳成能写的选题。
// 没有检索能力时降级为「凭模型已有知识给选题」，并在返回值里说清楚，不假装检索过。
import { callModel, extractJson, modelInfo } from './ai.js'
import { DISCOVERY_DEFAULTS } from './settings.js'
import { directionOf, hotQueries, normalizeDirection } from './directions.js'
import { directionTerms, fetchHotlist, resolveSources, titleKey as hotKey } from './sources.js'

const MAX_QUERIES = 3
const MAX_SOURCES = 12
const TITLE_LIMIT = 120
const HOT_LIMIT = 24

function clampText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

/**
 * 检索词跟着设置里的热点方向走，最多三条。
 * 方向是主开关：选了健康养生就去爬养生那条热搜，而不是猜「这个号大概关心什么」。
 */
export function topicQueries({ discovery } = {}) {
  const settings = { ...DISCOVERY_DEFAULTS, ...(discovery ?? {}) }
  return hotQueries({ directionId: settings.direction, keywords: settings.keywords, limit: MAX_QUERIES })
}

function normalizeSource(source) {
  const url = clampText(source?.url, 300)
  if (!url) return null
  return {
    url,
    title: clampText(source?.title, 160) || url,
    snippet: clampText(source?.snippet || source?.summary, 300),
    publishedAt: clampText(source?.publishedAt, 40),
  }
}

/** 调宿主的 ctx.web。没有这个服务、没配 provider、或调用失败，都降级成「没检索到」。 */
export async function gatherWeb(ctx, { queries, provider, signal }) {
  const empty = { used: false, queries, sources: [], error: null }
  if (!queries.length) return empty
  let web
  try {
    web = ctx.get('web')
  } catch {
    return { ...empty, error: '宿主没有提供联网检索' }
  }
  if (!web || typeof web.search !== 'function') return { ...empty, error: '宿主没有提供联网检索' }
  try {
    if (typeof web.searchReady === 'function' && !(await web.searchReady(provider))) {
      return { ...empty, error: '联网检索还没有配置好（缺少检索服务商）' }
    }
    const results = await Promise.allSettled(queries.map(query => web.search({
      query,
      maxResults: MAX_SOURCES,
      ...(provider ? { llmProvider: provider } : {}),
    }, signal)))
    const collected = []
    let error = null
    for (const result of results) {
      if (result.status === 'rejected') {
        error = error ?? (result.reason?.message || '联网检索失败')
        continue
      }
      for (const source of result.value?.sources ?? []) {
        const row = normalizeSource(source)
        if (row) collected.push(row)
      }
    }
    const seen = new Set()
    const sources = collected.filter(row => {
      if (seen.has(row.url)) return false
      seen.add(row.url)
      return true
    }).slice(0, MAX_SOURCES)
    return { used: sources.length > 0, queries, sources, error: sources.length ? null : error }
  } catch (error) {
    return { ...empty, error: error.message || '联网检索失败' }
  }
}

/**
 * 抓热榜：源是可插拔的（设置里勾哪些、自己加哪些），抓不到只影响那一个源。
 * 这里不抛错——热榜挂了还可以靠联网检索和模型已有知识出选题。
 */
export async function gatherHotlist({ discovery, fetchText, signal, timeoutMs } = {}) {
  const settings = { ...DISCOVERY_DEFAULTS, ...(discovery ?? {}) }
  const sources = resolveSources(settings.sources)
  const result = await fetchHotlist({
    sources,
    fetchText,
    signal,
    timeoutMs,
    limit: settings.sources?.limit,
    terms: directionTerms(settings.direction, settings.keywords),
  })
  return { ...result, sources: sources.map(row => ({ id: row.id, name: row.name })) }
}

/** 热榜条目怎么给模型看：名次、来源、热度，一行一条，别让它去数 JSON。 */
function hotBlock(items, reports) {
  const rows = (items ?? []).slice(0, 40)
  if (!rows.length) {
    const why = (reports ?? []).filter(row => row.error).map(row => `${row.name}：${row.error}`).slice(0, 3).join('；')
    return `今天各热榜：（这一轮没有抓到热榜${why ? `——${why}` : ''}。）\n`
  }
  const sources = (reports ?? []).filter(row => row.ok && row.count).map(row => row.name)
  const head = `今天各热榜（多源聚合，共 ${rows.length} 条${sources.length ? `，来自 ${sources.join('、')}` : ''}；同一条在多个榜上只留一次）：`
  const lines = rows.map((row, index) => {
    const who = row.sourceName ? `${row.sourceName} ` : ''
    const rank = row.rank ? `第 ${row.rank}` : `第 ${index + 1}`
    const heat = row.heat ? `（${row.heat}）` : ''
    return `[榜 ${index + 1}] ${who}${rank} · ${row.title}${heat}`
  })
  return `${head}\n${lines.join('\n')}\n`
}

function sourceBlock(sources) {
  if (!sources.length) return '（这一轮没有检索到外部材料。）'
  return sources.map((source, index) => [
    `[${index + 1}] ${source.title}`,
    source.publishedAt ? `发布：${source.publishedAt}` : '',
    source.snippet ? `摘要：${source.snippet}` : '',
    `链接：${source.url}`,
  ].filter(Boolean).join('\n')).join('\n\n')
}

function existingBlock(ideas) {
  const titles = (ideas ?? []).map(idea => clampText(idea?.title, TITLE_LIMIT)).filter(Boolean).slice(0, 40)
  return titles.length ? titles.map(title => `- ${title}`).join('\n') : '（选题池还是空的。）'
}

export function topicPrompt({ profile, dna, ideas, sources, hotItems, hotReports, discovery, count = 6, now = new Date() }) {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const role = clampText(profile?.vertical || dna?.niche, 60) || '内容创作'
  const audience = clampText(profile?.audience || dna?.audience, 80) || '普通读者'
  const intro = clampText(profile?.intro, 200)
  const selected = clampText(dna?.layers?.l3?.markdown, 1600)
  const direction = directionOf(normalizeDirection(discovery?.direction))
  const system = '你是公众号选题编辑。你每天从热搜和最近的材料里挑题：只提出这个号真正能写、作者有能力写、读者会关心的题目；不追与账号定位无关的热闹，不编造不存在的事件。只输出 JSON。'
  const user = `今天是 ${today}。
热点方向：${direction.label}${direction.hint ? `（${direction.hint}）` : ''}
公众号定位：${role}
读者：${audience}
${intro ? `简介：${intro}\n` : ''}${selected ? `\n这个号过去的选题逻辑（来自写作 DNA 的第三层，请沿用它的判断方式）：\n${selected}\n` : ''}关注方向：${clampText(discovery?.keywords, 120) || '（未填写，按定位推断）'}

${hotBlock(hotItems, hotReports)}
外部材料（来自联网检索，可能不全，也可能过期；引用事实时以这些为准，不要自己补数字）：
${sourceBlock(sources)}

已经有的选题（不要重复，也不要换个说法重说同一个题）：
${existingBlock(ideas)}

请给出 ${count} 个新选题，要求：
1. 每个题目都要能用一句话说清「为什么现在值得写」，理由要具体到材料或现象，不要写「有助于提升」这种空话。
2. 标题像人话，不用「深度解析」「一文读懂」这类套话，不超过 30 个汉字。
3. angle 写清楚从哪儿切入、写到哪儿收尾，60-120 字。
4. heat 用 1-5 表示这个号写它的紧迫度，不要全部给 5。
5. basis 填上面材料的编号（如 [1]），没有用到材料就留空数组。
6. hot 必须从上面热榜里原样挑一条（同一个热榜可以挂给不同选题），挑不到就留空字符串，别自己编热搜词。
7. source 写这条灵感来自哪里，比如「检索材料 [2]」或「行业共识」。

输出：
{"topics":[{"title":"","hot":"","angle":"","audience":"","keywords":["",""],"heat":3,"source":"","why":"","basis":[]}]}`
  return { system, user }
}

function normalizeTitle(value) {
  return clampText(value, TITLE_LIMIT)
}

function titleKey(title) {
  return title.replace(/[\s，。！？、：；""''（）()《》\-—·.,!?:;"']/g, '').toLowerCase()
}

/** 模型输出可能带多余字段、空标题、重复题目；这里统一收口，顺便去掉选题池里已有的。 */
export function normalizeTopics(raw, { limit = 6, existing = [] } = {}) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.topics) ? raw.topics : []
  const seen = new Set((existing ?? []).map(idea => titleKey(normalizeTitle(idea?.title ?? ''))).filter(Boolean))
  const topics = []
  let dropped = 0
  for (const item of list) {
    const title = normalizeTitle(item?.title)
    const key = titleKey(title)
    if (!key) {
      dropped += 1
      continue
    }
    if (seen.has(key)) {
      dropped += 1
      continue
    }
    const heat = Math.min(5, Math.max(1, Math.round(Number(item?.heat) || 3)))
    const keywords = Array.isArray(item?.keywords)
      ? item.keywords.map(word => clampText(word, 16)).filter(Boolean).slice(0, 6)
      : []
    const basis = Array.isArray(item?.basis)
      ? item.basis.map(row => clampText(String(row), 8)).filter(Boolean).slice(0, 4)
      : []
    seen.add(key)
    topics.push({
      title,
      hot: clampText(item?.hot, HOT_LIMIT),
      angle: clampText(item?.angle, 400),
      audience: clampText(item?.audience, 80),
      keywords,
      heat,
      source: clampText(item?.source, 40) || 'AI 候选',
      why: clampText(item?.why, 240),
      basis,
    })
    if (topics.length >= limit) break
  }
  return { topics, dropped }
}

/**
 * 模型输出被截断时，把还能读的完整候选对象捞出来。
 * 长文 JSON 常见死法是最后一条缺后半个引号；整串解析会失败，但前面几条是好的。
 */
export function salvageTopics(text) {
  const raw = String(text ?? '')
  const anchor = raw.indexOf('"topics"')
  const from = anchor >= 0 ? raw.indexOf('[', anchor) : raw.indexOf('[')
  if (from < 0) return []
  const found = []
  let depth = 0
  let open = -1
  let inString = false
  let escape = false
  for (let index = from + 1; index < raw.length; index += 1) {
    const char = raw[index]
    if (inString) {
      if (escape) escape = false
      else if (char === '\\') escape = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') { inString = true; continue }
    if (char === '{') { if (depth === 0) open = index; depth += 1; continue }
    if (char === '}') {
      depth -= 1
      if (depth === 0 && open >= 0) {
        try { found.push(JSON.parse(raw.slice(open, index + 1))) } catch { /* 这条本身坏了，跳过 */ }
        open = -1
      }
      if (depth < 0) break
    }
  }
  return found
}

/**
 * 跑一轮热点发现。返回候选（不落库）：采纳与否交给用户在选题页决定。
 */
export async function discoverTopics(ctx, { state, discovery, count = 6, signal, onPhase, fetchText } = {}) {
  const settingsDiscovery = { ...DISCOVERY_DEFAULTS, ...(discovery ?? {}) }
  const profile = state?.profile ?? {}
  const dna = state?.dnAs?.find(row => row.id === state.activeDnaId) ?? state?.dnAs?.[0] ?? null
  const ideas = state?.ideas ?? []
  const direction = normalizeDirection(settingsDiscovery.direction)
  const queries = topicQueries({ discovery: settingsDiscovery })
  const info = modelInfo(ctx, 'topics')
  if (!info) throw Object.assign(new Error('「热点与选题」还没有可用模型，请先在设置的模型分区里选择'), { status: 400 })
  const tell = patch => {
    if (typeof onPhase === 'function') {
      try { onPhase({ direction, queries, ...patch }) } catch { /* 观测失败不影响这一轮 */ }
    }
  }
  const hotPatch = hot => ({ hotlist: { count: hot.items.length, used: hot.used, sources: hot.reports } })
  tell({ phase: 'sources' })
  const hot = await gatherHotlist({ discovery: settingsDiscovery, fetchText, signal })
  if (settingsDiscovery.useWeb) tell({ phase: 'searching', ...hotPatch(hot) })
  const web = settingsDiscovery.useWeb
    ? await gatherWeb(ctx, { queries, provider: info.provider, signal })
    : { used: false, queries: [], sources: [], error: null }
  tell({ phase: 'thinking', ...hotPatch(hot), web: { used: web.used, sources: web.sources.length } })
  const { system, user } = topicPrompt({
    profile,
    dna,
    ideas,
    sources: web.sources,
    hotItems: hot.items,
    hotReports: hot.reports,
    discovery: settingsDiscovery,
    count,
  })
  // 这一路多半跑在官方 DeepSeek 模型上：json=true 会带上 emit_json 工具，
  // 适配器还会按 purpose 给请求补 response_format，两层一起把关，别只靠提示词。
  const { text, json, model } = await callModel(ctx, {
    role: 'topics',
    system,
    user,
    maxTokens: 5200,
    signal,
    light: false,
    json: true,
    sessionId: 'dsh-gzh-desk-topics',
  })
  let data = json
  if (!data) {
    try {
      data = extractJson(text, { repair: false })
    } catch {
      data = null
    }
  }
  const raw = normalizeTopics(data ?? { topics: [] }, { limit: count, existing: ideas })
  let partial = false
  if (!raw.topics.length) {
    const salvaged = salvageTopics(text)
    if (!salvaged.length) throw new Error('模型没有给出可用的选题，稍后再试一次')
    const recovered = normalizeTopics({ topics: salvaged }, { limit: count, existing: ideas })
    raw.topics = recovered.topics
    raw.dropped += recovered.dropped
    partial = true
  }
  if (!raw.topics.length) throw new Error('模型没有给出可用的选题，稍后再试一次')
  // 榜上没这词就清掉：热搜徽标要能点开对得上，不能是模型现编的。
  const checked = enforceHot(raw.topics, hot.items)
  return {
    topics: checked.topics,
    dropped: raw.dropped,
    hotDropped: checked.dropped,
    partial,
    model,
    web,
    hotlist: {
      count: hot.items.length,
      used: hot.used,
      items: hot.items,
      reports: hot.reports,
      error: hot.error,
      dropped: hot.dropped,
    },
    queries,
    direction,
    generatedAt: new Date().toISOString(),
  }
}

/**
 * 把模型写的 hot 对齐到真实热榜：能对上就换成榜上的原文，对不上就清空。
 * 宁可少一个徽标，也不要让读者点开一个不存在的热搜。
 */
export function enforceHot(topics, hotItems) {
  const list = (hotItems ?? []).filter(row => row?.title)
  if (!list.length) return { topics, dropped: 0 }
  // 榜上原文可能长过徽标的容身之处，截断后再给页面。
  const fit = value => String(value ?? '').slice(0, HOT_LIMIT)
  const exact = new Map(list.map(row => [hotKey(row.title), fit(row.title)]))
  let dropped = 0
  const next = topics.map(row => {
    const key = hotKey(row.hot)
    if (!key) return row
    if (exact.has(key)) return { ...row, hot: exact.get(key) }
    const near = list.find(item => key.length >= 2 && hotKey(item.title).includes(key))
    if (near) return { ...row, hot: fit(near.title) }
    dropped += 1
    return { ...row, hot: '' }
  })
  return { topics: next, dropped }
}

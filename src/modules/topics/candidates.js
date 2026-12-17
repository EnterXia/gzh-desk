import { extractJson } from '../../ai/json.js'

export const TITLE_LIMIT = 120
export const HOT_LIMIT = 24

export function clampText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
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

export const topicSchema = {
  type:'object', required:['topics'],
  properties:{ topics:{ type:'array', items:{
    type:'object', required:['title'], properties:{
      title:{type:'string'}, hot:{type:'string'}, angle:{type:'string'}, audience:{type:'string'},
      keywords:{type:'array',items:{type:'string'}}, heat:{type:'integer'}, source:{type:'string'},
      why:{type:'string'}, basis:{type:'array',items:{type:'integer'}},
    },
  } } },
}

// 工具参数和正文可能同时返回。只要其中一份有可用候选，就不再调用模型。
export function readCandidates({json, text, toolRaw}, options) {
  let reason = '模型返回格式异常，未能读取选题列表。'
  let validList = false
  const inspect = (data, partial=false) => {
    const rows = Array.isArray(data) ? data : data?.topics ?? data?.data?.topics
    if (!Array.isArray(rows)) return
    const result = normalizeTopics(rows, options)
    if (result.topics.length) return {...result, partial}
    if (rows.some(row=>titleKey(normalizeTitle(row?.title)))) {
      reason = '本轮候选与话题库已有选题重复，暂无新题。'
      validList = true
    } else if (!validList) {
      reason = rows.length ? '模型返回的候选缺少有效标题。' : '模型没有给出可用的选题，本轮返回了空列表。'
      validList = !rows.length
    }
  }
  const fromTool = inspect(json)
  if (fromTool) return fromTool
  for (const raw of [text, toolRaw]) {
    if (!raw?.trim()) continue
    let data
    try { data = extractJson(raw, {repair:false}) } catch {
      const complete = salvageTopics(raw)
      if (complete.length) {
        const recovered = inspect(complete, true)
        if (recovered) return recovered
      }
      continue
    }
    const parsed = inspect(data)
    if (parsed) return parsed
  }
  return {reason, retry:!validList}
}

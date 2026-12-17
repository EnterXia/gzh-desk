// 热点方向：每天从哪一类热搜里选题。
// 方向决定三件事：检索词、给模型的定位说明、以及选题页上那一排可以点的标签。
// 这里只有数据与纯函数，不碰网络——好让它能被单独测试。

/**
 * 检索用的热榜名字：只留不需要登录就能打开的榜，和 sources.js 里的内置源对齐。
 * 轮着用，避免三条查询打在同一张榜上。
 */
export const HOT_SOURCES = ['百度热搜榜', '头条热榜', '抖音热榜']

/**
 * 一个方向一条主线词，检索时按顺序分给不同的热榜。
 * terms 为空的方向（综合、自定义）走各自的规则，见 hotQueries。
 */
export const DIRECTIONS = [
  { id: 'general', label: '综合热榜', hint: '不挑类别，看今天全网在聊什么', terms: [] },
  { id: 'ai', label: 'AI 与科技', hint: '大模型、产品、工具，读者在用的东西', terms: ['AI', '大模型', '人工智能'] },
  { id: 'life', label: '生活日常', hint: '吃住行、身边的小事、季节与城市', terms: ['生活', '日常'] },
  { id: 'health', label: '健康养生', hint: '作息、身体、营养，可以照着做的', terms: ['养生', '健康'] },
  { id: 'work', label: '职场成长', hint: '工作方式、效率、职业选择', terms: ['职场', '工作'] },
  { id: 'money', label: '消费理财', hint: '钱怎么花、买什么、值不值', terms: ['消费', '理财'] },
  { id: 'edu', label: '教育与育儿', hint: '孩子、学校、怎么学', terms: ['教育', '育儿'] },
  { id: 'custom', label: '自定义', hint: '用你在设置里填的关注词去找', terms: [] },
]

export const DIRECTION_IDS = DIRECTIONS.map(row => row.id)
export const DEFAULT_DIRECTION = 'general'

export function directionOf(id) {
  return DIRECTIONS.find(row => row.id === id) ?? DIRECTIONS.find(row => row.id === DEFAULT_DIRECTION)
}

export function directionLabel(id) {
  return directionOf(id).label
}

/** 只认已知方向；认不出来的一律当综（旧配置迁移过来时也走这里）。 */
export function normalizeDirection(id) {
  return DIRECTION_IDS.includes(id) ? id : DEFAULT_DIRECTION
}

export function splitTerms(value, limit = 6) {
  return String(value ?? '')
    .split(/[,，、\n;；]+/)
    .map(word => word.trim())
    .filter(Boolean)
    .slice(0, limit)
}

/**
 * 用户填了关注词时，planner 还没回话也要有能搜的东西：
 * 拿前两个词各铺三条常用问法，中文为主，覆盖「最新」「官方」「评测」三种意图。
 */
export function keywordQueries(keywords, limit = 4) {
  const words = splitTerms(keywords)
  if (!words.length) return []
  const suffixes = ['最新', '发布 官方', '评测 问题']
  const queries = []
  for (const suffix of suffixes) {
    for (const word of words.slice(0, 2)) queries.push(`${word} ${suffix}`)
  }
  return queries.slice(0, limit)
}

/**
 * 这个方向今天要搜什么。返回可直接交给 ctx.web 的查询串：
 * 每条都带一个热榜名，让检索结果尽量落在「今天在榜上」的材料上。
 */
export function hotQueries({ directionId, keywords, limit = 3 } = {}) {
  const direction = directionOf(normalizeDirection(directionId))
  const wanted = limit === undefined ? 3 : Number(limit)
  const cap = Math.max(0, Math.min(HOT_SOURCES.length, Number.isFinite(wanted) ? Math.round(wanted) : 3))
  if (!cap) return []
  /* 用户自己填的关注词优先于方向自带的词：他写下的就是他现在最想看的。 */
  const words = splitTerms(keywords)
  const terms = words.length ? [...new Set([...words, ...direction.terms])] : direction.terms
  const queries = terms.length
    ? terms.slice(0, cap).map((term, index) => `${HOT_SOURCES[index % HOT_SOURCES.length]} ${term} 今天`)
    : HOT_SOURCES.slice(0, cap).map(source => `${source} 今天`)
  return [...new Set(queries)]
}

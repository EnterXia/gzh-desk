// 仅去掉已知追踪参数，保留决定文章身份的查询参数。
export function canonical(link) {
  try {
    const url = new URL(link)
    if (!/^https?:$/.test(url.protocol)) return ''
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
    }
    url.searchParams.sort()
    return url.href
  } catch { return '' }
}

function signature(title) {
  const clean = title.normalize('NFKC').toLowerCase()
  const key = clean.replace(/[^\p{L}\p{N}]/gu, '')
  const numbers = (clean.match(/\d+(?:\.\d+)*/g) || []).join('|')
  const grams = new Set()
  for (let i=1; i<key.length; i++) grams.add(key.slice(i-1,i+1))
  return { key, numbers, grams }
}

function similar(a,b) {
  if (a.numbers !== b.numbers) return false
  if (a.key === b.key) return a.key.length >= 4
  if (Math.min(a.grams.size,b.grams.size) < 10) return false
  const required = Math.ceil(0.85 * Math.max(a.grams.size,b.grams.size))
  if (Math.min(a.grams.size,b.grams.size) < required) return false
  let matches = 0
  for (const gram of a.grams) if (b.grams.has(gram)) matches++
  return matches >= required
}

export function groupEvents(rows) {
  const groups = [], urls = new Map(), byGram = new Map()
  for (const row of rows) {
    const url = canonical(row.link)
    const sig = signature(row.title)
    let group = urls.get(url)
    if (!group) {
      // 高相似度标题至少共享一个相邻字对，先用倒排索引缩小比较范围。
      const candidates = new Set()
      for (const gram of sig.grams) {
        for (const candidate of byGram.get(gram) || []) candidates.add(candidate)
      }
      group = [...candidates].find(g => !g.ids.has(row.sourceId) && similar(g.sig,sig))
    }
    if (!group) {
      group = { sig, ids:new Set(), entries:[] }
      groups.push(group)
      for (const gram of sig.grams) {
        if (!byGram.has(gram)) byGram.set(gram,[])
        byGram.get(gram).push(group)
      }
    }
    if (url) urls.set(url,group)
    if (group.ids.has(row.sourceId)) continue
    group.ids.add(row.sourceId)
    group.entries.push(row)
  }
  return groups.map(({ entries }) => {
    entries.sort((a,b) => a.rank-b.rank)
    const top = entries[0]
    const github = entries.find(row => row.sourceId === 'github')
    return { title:top.title, rank:top.rank, link:top.link, publishedAt:top.publishedAt, boardHeat:top.heat,
      source:entries.map(row => row.sourceName).join(' · '), sourceCount:entries.length,
      firstSeen:Math.min(...entries.map(row => row.firstSeen)), entries,
      stars:github?.stars, day:github?.day, week:github?.week,
      references:entries.filter(row => canonical(row.link)).map(row => ({ title:row.title, url:row.link, snippet:row.snippet, publishedAt:row.publishedAt })) }
  }).sort((a,b) => b.sourceCount-a.sourceCount || a.rank-b.rank || b.firstSeen-a.firstSeen)
}

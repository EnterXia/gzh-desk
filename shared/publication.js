// 只接受来源明确给出的发布日期。只有日期时保留原精度，不补零点。
export function publicationDate(value) {
  const raw = String(value ?? '').trim()
  if (/^\d{10}$|^\d{13}$/.test(raw)) {
    const ms = Number(raw) * (raw.length === 10 ? 1000 : 1)
    return ms > 0 ? new Date(ms).toISOString() : ''
  }
  if (/^(?:[A-Za-z]{3}, )?\d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}(?::\d{2})? (?:GMT|UTC|[+-]\d{4})$/.test(raw)) {
    const ms = Date.parse(raw)
    return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
  }
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})([ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(raw)
  if (!match) return ''
  const [,year,month,day,time] = match
  const date = [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-')
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) return ''
  if (!time) return date
  const ms = Date.parse(date+'T'+time.slice(1))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

export function publicationInfo(topic) {
  const original = publicationDate(topic?.publishedAt)
  if (original) return {label:'原文发布', date:original}
  const dates = (topic?.references ?? []).map(row=>publicationDate(row.publishedAt)).filter(Boolean)
  if (!dates.length) return null
  return {label:dates.length>1?'最新参考资料发布':'参考资料发布', date:dates.sort().at(-1)}
}

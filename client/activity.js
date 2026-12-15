export function dayKey(value) {
  const d = new Date(value)
  if (!Number.isFinite(+d)) return ''
  return [d.getFullYear(), d.getMonth()+1, d.getDate()].map(n => String(n).padStart(2,'0')).join('-')
}

// 重新成文时只保留每天各角色的最后参与时间，不复制原稿和模型输入。
export function participation(session) {
  const days = { ...session?.activity }
  for (const [id, step] of Object.entries(session?.steps ?? {})) {
    for (const row of [...(step.versions ?? []), step]) {
      for (const time of [row.started, row.ended]) {
        if (!time) continue
        const key = dayKey(time)
        if (key) days[key] = { ...days[key], [id]: Math.max(days[key]?.[id] || 0, +new Date(time)) }
      }
    }
  }
  return days
}

export function calendar(today, period) {
  const y = today.getFullYear(), m = today.getMonth()
  const month = period === 'month'
  const start = month ? 1 : today.getDate() - today.getDay()
  const offset = month ? new Date(y,m,1).getDay() : 0
  const count = month ? new Date(y,m+1,0).getDate() : 7
  return Array.from({length:offset+count}, (_,i) => i < offset ? '' : dayKey(new Date(y,m,start+i-offset)))
}

export function activityRows(articles, records, role, days) {
  const rows = []
  for (const article of articles) {
    const record = records.get(article.id)
    const events = { ...record?.days }
    if (article.writingTimes?.length || article.body?.trim()) {
      for (const time of article.writingTimes ?? [article.createdAt,article.updatedAt]) {
        const key = dayKey(time)
        if (key) events[key] = { ...events[key], manual:+new Date(time) }
      }
    }
    const participants = new Set()
    const dates = []
    let latest = 0
    for (const [date, people] of Object.entries(events)) {
      if ((role && !(role === 'chief' ? Object.keys(people).some(id=>id!=='manual') : people[role])) || (days && !days.includes(date))) continue
      dates.push(date)
      for (const id of Object.keys(people)) if (!['manual','chief','decision'].includes(id)) participants.add(id)
      latest = Math.max(latest, ...Object.values(people))
    }
    if (dates.length) rows.push({ article, dates, latest, participants:[...participants], phase:record?.phase })
  }
  return rows.sort((a,b)=>b.latest-a.latest)
}

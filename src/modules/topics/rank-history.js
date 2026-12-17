// 排名只能在同一来源内比较。缺席的样本保留为空，不能当作最后一名。
const hour = 3600000

export function recentSamples(state, now) {
  const history = (state.history ?? []).filter(s=>s.at >= now-168*hour && s.at <= now)
  const extra = state.previous
  if (extra && history.length && extra.at >= now-168*hour && extra.at < history.at(-1).at && extra.at > (history.at(-2)?.at ?? -Infinity)) {
    history.splice(-1,0,extra)
  }
  return history
}

export function rankHistory(samples, key, row, now, failed) {
  const ranks = samples.map(s=>s.points[key]?.rank ?? null)
  const at = samples.at(-1)?.at
  const recent = !failed && at != null && now-at <= 2*hour && ranks.at(-1) != null
  const debut = recent && !!row.debut && now-row.firstSeen <= 24*hour
  let rise = 0, sustained = false
  if (recent) {
    // 从最近一次连续在榜的区间取样，跨掉榜或超过两小时的空白不作比较。
    for (let i=samples.length-1; i>=0; i--) {
      if (ranks[i]==null || (samples[i+1] && samples[i+1].at-samples[i].at>2*hour)) break
      const elapsed = at-samples[i].at
      if (elapsed <= 3*hour) rise = Math.max(rise,ranks[i]-row.rank)
      if (elapsed >= 6*hour) {
        sustained = ranks.slice(i).every(rank=>rank<=10)
        break
      }
    }
  }
  return {ranks,debut,rise:rise>=5 ? rise : 0,sustained,recent,observedAt:at}
}

export function eventSignals(event,now) {
  const recent = event.entries.filter(r=>r.recent)
  const simultaneous = recent.filter(r=>now-r.observedAt<=hour).length
  return {
    ...event,
    debut:now-event.firstSeen<=24*hour && recent.some(r=>r.debut),
    rise:Math.max(0,...recent.map(r=>r.rise)),
    sustained:recent.some(r=>r.sustained),
    simultaneous,
  }
}

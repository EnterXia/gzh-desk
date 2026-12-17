import { canonical } from './events.js'
import { topicKey } from '../../../shared/idea-library.js'

export function eventIndex(events) {
  const urls=new Map(),titles=new Map()
  for(const event of events) {
    for(const row of event.entries) {
      const url=canonical(row.link)
      if(url) urls.set(url,event)
      const title=topicKey(row.title)
      if(title) titles.set(title,titles.has(title) && titles.get(title)!==event ? null : event)
    }
  }
  return idea=>{
    const url=canonical(idea.link)
    if(url && urls.has(url)) return urls.get(url)
    for(const ref of Array.isArray(idea.references)?idea.references:[]) {
      const hit=urls.get(canonical(ref?.url))
      if(hit) return hit
    }
    return titles.get(topicKey(idea.hot)) || titles.get(topicKey(idea.title))
  }
}

export function baseline(idea,event) {
  const row=event.entries.find(r=>idea.link && canonical(r.link)===canonical(idea.link))
    ?? event.entries.find(r=>idea.source && (idea.source===r.sourceName || idea.source===r.sourceId))
    ?? event.entries[0]
  return {sourceId:row.sourceId,rank:row.rank,stars:event.stars,sources:event.entries.map(r=>r.sourceId)}
}

export function changesSince(idea,event) {
  const base=idea.tracking
  if (!event || !base) return []
  const changes=[]
  const row=event.entries.find(r=>r.sourceId===base.sourceId)
  if(row && base.rank && row.rank!==base.rank) {
    changes.push(row.sourceName+(row.rank<base.rank?' 上升 ':' 下降 ')+Math.abs(base.rank-row.rank)+' 位')
  }
  if(Number.isFinite(base.stars) && Number.isFinite(event.stars) && base.stars!==event.stars) {
    const delta=event.stars-base.stars
    changes.push('Star '+(delta>0?'+':'')+delta.toLocaleString('zh-CN'))
  }
  const added=event.entries.filter(r=>!base.sources.includes(r.sourceId))
  if(added.length) changes.push('新增来源 '+added.map(r=>r.sourceName).join('、'))
  return changes
}

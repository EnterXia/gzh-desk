import { canonical, groupEvents } from './events.js'
import { clampText } from './candidates.js'

const key = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const score = n => Number.isFinite(n) ? Math.max(0,Math.min(100,Math.round(n))) : null

export function feedbackEntry(input) {
  const title = clampText(input?.title,120)
  if (!title || !['like','dismiss','less','clear'].includes(input.action)) return null
  return {title,action:input.action, dnaId:clampText(input.dnaId,120),
    keywords:Array.isArray(input.keywords) ? input.keywords.map(k=>clampText(k,24)).filter(Boolean).slice(0,6) : []}
}

// 只提供当前作者最近的标题和标签，完整记录留在本机做重复检测。
export function authorContext(articles, dnaId, feedback) {
  const history = articles.filter(a=>a.title && (!a.dnaId || a.dnaId===dnaId))
    .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')))
    .slice(0,20).map(a=>({title:clampText(a.title,120),tags:Array.isArray(a.tags)?a.tags.slice(0,6).map(t=>clampText(t,24)):[]}))
  const preferences = feedback.filter(f=>f.dnaId===(dnaId||''))
  return {history,preferences}
}

function grams(s) {
  const set = new Set()
  for (let i=1;i<s.length;i++) set.add(s.slice(i-1,i+1))
  return set
}

function overlap(a,b) {
  if (!a || !b) return 0
  if (a===b) return 1
  if (Math.min(a.length,b.length)<5) return 0
  const left = grams(a), right = grams(b)
  let common=0
  for (const word of left) if (right.has(word)) common++
  return 2*common/(left.size+right.size)
}

export function duplicateOf(row,articles) {
  const title=key(row.title)
  let match=null, best=0.62
  for (const article of articles) {
    const similarity=overlap(title,key(article.title))
    const sameEvent=row.hot && key(row.hot)===key(article.topic?.hot)
    if (similarity>=best || (!match && sameEvent)) {
      best=Math.max(best,similarity)
      match={title:clampText(article.title,120),reason:sameEvent?'同一热点':'标题相近'}
    }
  }
  return match
}

// 在热榜截断前归并，保留命中方向的事件及其余来源，排除过期样本的增长信号。
export function trendContext(rows,items) {
  const selected=new Set(items.map(r=>r.sourceId+'|'+r.rank))
  return groupEvents(rows).filter(event=>event.entries.some(r=>selected.has(r.sourceId+'|'+r.rank)))
    .map(event=>{
      const fresh=event.entries.filter(r=>!r.stale)
      const rising=fresh.filter(r=>r.rankChange>0).sort((a,b)=>b.rankChange-a.rankChange)[0]
      const github=fresh.find(r=>r.sourceId==='github')
      return {title:event.title,entries:event.entries,sourceCount:fresh.length,
        rise:rising?.rankChange,platform:rising?.sourceName,day:github?.day,week:github?.week,
        signal:Math.min(3,Math.max(0,fresh.length-1)) + (rising ? 1 : 0) + (github?.day>0 || github?.week>0 ? 1 : 0)}
    }).sort((a,b)=>b.signal-a.signal)
}

export function evidence(row,sources,events) {
  const refs=[...new Set(row.basis.map(id=>{
    const match=String(id).match(/^\[?(\d+)\]?$/)
    return match && sources[Number(match[1])-1]
  }).filter(Boolean))]
  const urls=new Set(refs.map(r=>canonical(r.url)).filter(Boolean))
  const byUrl=events.find(e=>e.entries.some(r=>urls.has(canonical(r.link))))
  const byTitle=row.hot ? events.filter(e=>e.entries.some(r=>r.title.startsWith(row.hot))) : []
  const event=byTitle.length===1 ? byTitle[0] : byUrl
  if (!event) return {row,refs}
  const {entries,...trend}=event
  const basis=refs.map(r=>String(sources.indexOf(r)+1))
  for(const r of entries) {
    if (r.stale) continue
    const index=sources.findIndex(s=>s.url===r.link)
    if(index>=0 && basis.length<4 && !basis.includes(String(index+1))) basis.push(String(index+1))
  }
  return {row:{...row,basis,trend},refs:basis.map(id=>sources[Number(id)-1])}
}

export function assess(rating,refs,now=Date.now()) {
  const dates=refs.map(r=>Date.parse(r.publishedAt)).filter(t=>Number.isFinite(t) && t<=now)
  const age=dates.length ? (now-Math.max(...dates))/3600000 : null
  const unique=[...new Map(refs.map(r=>[canonical(r.url),r])).values()]
  const dimensions={
    freshness:age===null ? null : age<=6 ? 100 : age<=24 ? 90 : age<=72 ? 75 : age<=168 ? 50 : 20,
    fit:score(rating?.fit), reach:score(rating?.reach),
    evidence:Math.min(100,unique.length*30+(unique.some(r=>r.snippet?.trim())?20:0)+(dates.length?10:0)),
  }
  const values=Object.values(dimensions).filter(v=>v!=null)
  const total=dimensions.fit!=null && dimensions.reach!=null
    ? Math.round(values.reduce((a,b)=>a+b,0)/values.length) : score(rating?.score)
  return {score:total,dimensions,reason:clampText(rating?.reason,400),
    experiment:clampText(rating?.experiment,400),risk:clampText(rating?.risk,400)}
}

function preference(row,preferences) {
  const title=key(row.title)
  const direct=preferences.find(f=>key(f.title)===title)
  if(direct) return direct.action==='dismiss' ? -Infinity : direct.action==='like'?12:-20
  const words=new Set(row.keywords.map(key).filter(w=>w.length>=2))
  for(const f of preferences) {
    if (f.action==='dismiss') continue
    if(f.keywords.some(k=>words.has(key(k))) || overlap(title,key(f.title))>=0.5) {
      return f.action==='like'?12:-20
    }
  }
  return 0
}

export function rankTopics(rows,order,preferences,count) {
  const ordered=[...new Set([...order,...rows.map(r=>r.title)])]
  return rows.map(row=>{
    const adjustment=preference(row,preferences)
    const priority=adjustment + (row.trend?.signal||0)*3 - (row.duplicate?18:0)
      + (row.assessment.score??50)*0.25 - ordered.indexOf(row.title)*2
    return {row,priority}
  }).filter(item=>Number.isFinite(item.priority)).sort((a,b)=>b.priority-a.priority)
    .slice(0,count).map(item=>item.row)
}

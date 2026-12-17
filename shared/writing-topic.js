import { publicationDate } from './publication.js'

// 保存选题当时的材料，避免次日榜单更新或话题库编辑后改变原稿上下文。
const text = (value,limit) => String(value ?? '').trim().slice(0,limit)
const link = value => /^https?:\/\//i.test(value) ? text(value,2048) : ''
const sources = (primary, secondary) => {
  const first = String(primary ?? '').trim()
  const second = String(secondary ?? '').trim()
  if (!first) return second
  if (!second || first.includes(second)) return first
  if (second.includes(first)) return second
  return `${first} · ${second}`
}

export function writingTopic(row) {
  const title = text(row?.title,120)
  if (!title) return null
  return {
    ...(row.assessment && {assessment:{
      score:Number.isFinite(row.assessment.score)?row.assessment.score:null,
      reason:text(row.assessment.reason,400),experiment:text(row.assessment.experiment,400),risk:text(row.assessment.risk,400),
    }}),
    title, publishedAt:publicationDate(row.publishedAt), hot:text(row.hot,120), angle:text(row.angle,400), why:text(row.why,240),
    audience:text(row.audience,80), source:text(row.source,80),
    keywords:Array.isArray(row.keywords) ? row.keywords.slice(0,6).map(s=>text(s,20)).filter(Boolean) : [],
    heat:row.boardHeat || row.rank ? null : Math.min(5,Math.max(0,Number(row.heat)||0)),
    rank:Number(row.rank)||null, boardHeat:text(row.boardHeat,60), link:link(row.link),
    references:Array.isArray(row.references) ? row.references.slice(0,4).map(r=>({
      title:text(r?.title,180),url:link(r?.url),snippet:text(r?.snippet,600),publishedAt:publicationDate(r?.publishedAt),
    })).filter(r=>r.url) : [],
  }
}

export function boardTopic(row,source) {
  return writingTopic({title:row.title,source,publishedAt:row.publishedAt,link:row.link,rank:row.rank,boardHeat:row.heat})
}

export function recommendation(row, result) {
  const hits = row.hot ? (result?.hotlist?.items ?? []).filter(item=>item.title?.startsWith(row.hot)) : []
  const hit = hits.find(item=>item.title===row.hot) ?? (hits.length===1 ? hits[0] : null)
  const references = (row.basis ?? []).map(key=>{
    const number = String(key).match(/^\[?(\d+)\]?$/)
    return number && result?.web?.sources?.[Number(number[1])-1]
  }).filter(Boolean)
  return writingTopic({...row, publishedAt:hit?.publishedAt, hot:hit?.title || row.hot, link:hit?.link,
    source:sources(row.source,hit?.sourceName),references})
}

export function topicFields(topic) {
  return [
    ['选题',topic.title],['热点',topic.hot],['写作切入点',topic.angle],['推荐理由',topic.why],
    ['目标读者',topic.audience],['关键词',topic.keywords.join('、')],['来源',topic.source],
    ['榜单排名',topic.rank && '第 '+topic.rank+' 名'],['热度',topic.boardHeat || (topic.heat && topic.heat+'/5')],
    ['原文发布时间',topic.publishedAt],['原文链接',topic.link],['参考资料',topic.references.length ? topic.references : null],
    ['评估提示',topic.assessment?.risk],
  ].filter(([,v])=>v)
}

import { publicationDate } from '../shared/publication.js'

export async function searchSource(ctx,spec,signal) {
  const web=ctx?.get?.('web')
  if(!web?.search) throw Error('此源使用站点检索，请先配置宿主联网搜索服务')
  const provider=ctx?.get?.('agentDefaultModel')?.currentSelection?.()?.provider
  if(web.searchReady && !await web.searchReady(provider)) throw Error('宿主联网搜索服务尚未就绪')
  const result=await web.search({query:'site:'+spec.domain+' '+(spec.query || 'latest AI 最新 发布'),maxResults:12,...(provider?{llmProvider:provider}:{})},signal)
  const rows=(result?.sources??[]).filter(r=>{
    try {const host=new URL(r.url).hostname;return host===spec.domain||host.endsWith('.'+spec.domain)}catch{return false}
  }).map(row=>({title:String(row.title||'').slice(0,180),url:row.url,snippet:String(row.snippet||row.summary||'').slice(0,600),publishedAt:publicationDate(row.publishedAt??row.published_at)})).filter(r=>r.title)
  return JSON.stringify({sources:rows})
}

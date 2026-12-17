import { callModel, extractJson } from './ai.js'
import { publicationDate } from '../shared/publication.js'

export const intelligenceSites = [
  ['OpenAI','openai.com'],['Anthropic','anthropic.com'],['Google AI','blog.google'],
  ['DeepSeek','api-docs.deepseek.com'],['GitHub','github.com'],['Hugging Face','huggingface.co'],
  ['Hacker News','news.ycombinator.com'],['Product Hunt','producthunt.com'],
  ['机器之心','jiqizhixin.com'],['量子位','qbitai.com'],['36氪','36kr.com'],['V2EX','v2ex.com'],['掘金','juejin.cn'],
]
const decode = value=>String(value??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
export function parseFeed(xml) {
  return [...String(xml).matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].slice(0,30).map(([, ,body])=>{
    const get = tag=>decode(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)<\\/'+tag+'>','i').exec(body)?.[1])
    const url=get('link') || /<link\b[^>]*href=["']([^"']+)/i.exec(body)?.[1] || ''
    return {title:get('title'),url,publishedAt:publicationDate(get('pubDate') || get('published')),snippet:get('description').slice(0,500)}
  }).filter(row=>row.title && /^https?:\/\//.test(row.url))
}
export async function intelligenceCall(ctx,role,system,user,signal) {
  const result=await callModel(ctx,{role:'topics',system,user:JSON.stringify(user),signal,maxTokens:3200,json:true})
  const data=result.json ?? extractJson(result.text)
  if (!data || typeof data!=='object') throw Error('角色未交付有效结果')
  const field={planner:'queries',analyst:'events',evaluator:'ratings',editor:'titles'}[role]
  if(field && !Array.isArray(data[field])) throw Error('角色交稿缺少 '+field)
  return {data,model:result.model}
}
export function safeQueries(rows,fallback,sites=intelligenceSites) {
  const allowed=sites.map(([,domain])=>domain)
  const queries=(Array.isArray(rows)?rows:[]).filter(q=>typeof q==='string'&&q.trim().length>2&&q.length<=160&&!/https?:|@|localhost|127\.0\.0\.1/.test(q)).map(q=>q.trim())
    .filter(q=>!q.includes('site:')||allowed.some(domain=>q.includes('site:'+domain)))
  return [...new Set(queries.length?queries:fallback)].filter(q=>!q.includes('site:')||allowed.some(domain=>q.includes('site:'+domain))).slice(0,6)
}
export function sourcePool(groups,limit=48) {
  // 交替取各组，保留不同检索词和官方订阅的覆盖面。
  const seen=new Set(),out=[]
  for(let i=0;i<Math.max(0,...groups.map(g=>g.length));i++){
    for(const group of groups){const row=group[i];if(row&&!seen.has(row.url)){seen.add(row.url);out.push(row)}}
    if(out.length>=limit) break
  }
  return out.slice(0,limit)
}

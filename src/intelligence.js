import { callModel, extractJson } from './ai.js'
import { professionalSources } from './professional-sources.js'
export { parseFeed } from './modules/topics/direct.js'

export const intelligenceSites = [...professionalSources.map(row => [row.name, row.domain]), ['掘金', 'juejin.cn']]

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

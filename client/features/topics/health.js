// 桌面端可能只热更新前端。旧版事件接口也有健康信息，可从原始排名恢复前三条。
export async function readHealth(request,signal) {
  try {
    const result=await request('topics/health',{signal})
    if (Array.isArray(result?.health)) return result.health
  } catch(error) {
    if (error.status!==404 || signal.aborted) throw error
  }
  const result=await request('topics/intelligence',{signal})
  if (!Array.isArray(result?.health)) throw Error('后台没有返回来源状态，请完全退出并重新打开 DeepSeek Harness。')
  const top=new Map()
  for (const event of result.events??[]) {
    for (const row of event.entries??[]) {
      if (row.rank<1 || row.rank>3) continue
      if (!top.has(row.sourceId)) top.set(row.sourceId,[])
      top.get(row.sourceId)[row.rank-1]=row.title
    }
  }
  return result.health.map(info=>({...info,top:info.top??top.get(info.id)?.filter(Boolean)??[]}))
}

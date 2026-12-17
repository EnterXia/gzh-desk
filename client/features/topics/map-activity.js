import { intelligenceRoles } from '../../../src/intelligence-roles.js'

const roleIcons = ['search','layers','edit','target','sparkles']
const phases = {sources:'采集热点', searching:'检索资料', thinking:'整理线索'}

// 只把正在执行的角色或来源点亮。已返回的节点在同一批采集里独立停下。
export function mapActivity({tab,sources,health,fallback,active,reading,collecting,scan,feedback}) {
  if (tab==='recommend') {
    const nodes=intelligenceRoles.map(([id,name],i)=>{
      const step=scan?.activity?.find(row=>row.role===id)
      return {id,name,icon:roleIcons[i],moving:scan?.phase===id && (!step || step.status==='running'),step:step?.status}
    })
    const role=nodes.find(n=>n.moving)
    return {nodes,working:!!scan,label:scan && (role?.name || phases[scan.phase] || '整理推荐')}
  }
  const nodes=sources.map(source=>{
    const info=health.get(source.id)??fallback
    const pending=collecting && !(info?.attempt>=collecting)
    const selected=tab==='hot' && source.id===active && reading
    return {...source,health:info,moving:!!(selected || pending || info?.refreshing)}
  })
  const busy=nodes.filter(n=>n.moving)
  const working=!!collecting || busy.length>0
  const label=collecting ? '采集中 · '+(nodes.length-busy.length)+'/'+nodes.length
    : busy.length ? (reading==='search'?'原站搜索':busy.length>1?'更新榜单':'读取榜单')
    : feedback?.label
  return {nodes,working,label,flash:working ? null : feedback}
}

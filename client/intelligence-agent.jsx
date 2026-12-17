import React from 'react'
import { intelligenceRoles } from '../src/intelligence-roles.js'
import { Icon } from './ui.jsx'

const duties = {
  planner:'根据账号领域、关注词和选题偏好，设计中英文检索词。',
  analyst:'汇总来源材料，合并事件，找出新变化、争议和资料缺口。',
  curator:'结合所选 DNA 和材料，为账号设计可写的选题和切入角度。',
  evaluator:'评估选题匹配度、材料充分度和实操空间，说明推荐理由。',
  editor:'汇总候选与评估结果，决定推荐顺序和取舍。',
}
const labels = {
  queries:'检索词',reason:'判断依据',events:'事件分析',event:'事件',basis:'参考材料编号',change:'近期变化',
  risk:'待核实',topics:'候选选题',title:'选题',why:'推荐理由',angle:'切入角度',audience:'目标读者',
  keywords:'关键词',heat:'紧迫度',source:'灵感来源',ratings:'选题评估',score:'编辑评分',
  experiment:'实操建议',titles:'推荐顺序',domain:'账号领域',niche:'账号定位',direction:'方向',
  directionLabel:'方向',topicLogic:'选题偏好',sites:'检索站点',dna:'所选 DNA',analysis:'热点分析',
  sources:'来源材料',hot:'热榜线索',id:'材料编号',url:'原文链接',publishedAt:'发布时间',snippet:'材料摘要',count:'推荐数量',
  assessment:'编辑评估',professional:'来源状态',
}
function Content({value}) {
  if(value==null || value==='')return null
  if(Array.isArray(value))return <ol className="gz-agent-items">{value.map((item,i)=><li key={i}><Content value={item}/></li>)}</ol>
  if(typeof value==='object')return <dl className="gz-agent-fields">{Object.entries(value).filter(([,v])=>v!=null&&v!==''&&(!Array.isArray(v)||v.length)).map(([key,v])=>
    <div key={key}><dt>{labels[key] ?? key}</dt><dd><Content value={v}/></dd></div>)}</dl>
  if(typeof value==='string' && /^https?:\/\//.test(value))return <a href={value} target="_blank" rel="noreferrer">{value} ↗</a>
  return <span>{String(value)}</span>
}

export function IntelligenceAgent({role,activity,generatedAt,sources,onBack}) {
  const row=activity.find(row=>row.role===role)
  const name=intelligenceRoles.find(([id])=>id===role)?.[1]
  const status=!row?'尚未调用':row.status==='done'?'已交稿':row.status==='error'?'未完成':'工作中'
  return <section className="gz-agent-work" aria-label={name+'的工作内容'}>
    <button type="button" className="gz-linkbtn" onClick={onBack}><Icon name="chevronLeft" size={14}/>返回智能推荐</button>
    <header><h2>{name}</h2><span role="status">{status}</span></header>
    <p className="gz-agent-duty">{duties[role]}</p>
    {row ? <>
      <small>{[row.model,row.started && new Date(row.started).toLocaleString(),generatedAt && '本轮已结束'].filter(Boolean).join(' · ')}</small>
      {row.error && <p className="gz-trace-error">{row.error}</p>}
      {row.data!=null ? <div className="gz-agent-delivery"><h3>工作内容</h3><Content value={row.data}/></div>
        : <p className="gz-agent-empty">{row.status==='error'?'本次没有可用交稿，可返回推荐列表查看其余角色的结果。':'正在处理，本次交稿会显示在这里。'}</p>}
      {row.input && <details className="gz-agent-input"><summary>查看本次接收的任务和材料</summary><Content value={row.input}/></details>}
    </> : <p className="gz-agent-empty">本轮尚未调用{name}。开始一轮热点发现后，可以在这里查看它的工作内容。</p>}
    {role==='analyst' && sources?.length>0 && <details className="gz-agent-input"><summary>查看来源采集状态</summary>
      {sources.map((r,i)=><p key={i}>{r.name} · {r.count} 条{r.error?' · '+r.error:''}</p>)}
    </details>}
  </section>
}

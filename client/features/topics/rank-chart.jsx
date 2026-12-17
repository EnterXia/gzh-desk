import React from 'react'

const hour=3600000
const format=(at,dayOnly=false)=>new Date(at).toLocaleString('zh-CN',{
  month:'numeric',day:'numeric',...(!dayOnly && {hour:'2-digit',minute:'2-digit'}),
})
const tick=(at,days)=>days===7 ? format(at,true) : new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})

function Plot({row,times,asOf,days}) {
  const [cursor,setCursor]=React.useState(null)
  const start=asOf-days*24*hour
  const points=times.map((at,i)=>({at,rank:row.ranks[i]})).filter(p=>p.at>=start && p.at<=asOf)
  const valid=points.filter(p=>p.rank!=null)
  const best=valid.length ? Math.min(...valid.map(p=>p.rank)) : null
  const bottom=Math.max(5,...valid.map(p=>p.rank))
  const x=p=>100*(p.at-start)/(asOf-start)
  const y=p=>100*(p.rank-1)/(bottom-1)
  const current=points[cursor] ?? points.at(-1)
  const desc=p=>format(p.at)+' · '+(p.rank==null?'未在榜':'第 '+p.rank+' 名')
  const path=points.map((p,i)=>{
    if (p.rank==null) return ''
    const prev=points[i-1]
    const connect=prev?.rank!=null && p.at-prev.at<=2*hour
    return (connect?'L':'M')+x(p)+' '+y(p)
  }).join(' ')
  const locate=e=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const target=(e.clientX-rect.left)/rect.width*100
    setCursor(points.reduce((nearest,p,i)=>Math.abs(x(p)-target)<Math.abs(x(points[nearest])-target)?i:nearest,0))
  }
  const move=e=>{
    const i=cursor??points.length-1
    const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:points.length-1}[e.key]
    if (next==null) return
    e.preventDefault()
    setCursor(Math.max(0,Math.min(points.length-1,next)))
  }
  return <>
    <div className="gz-rank-stats">
      <span>最近排名 <b>#{row.rank}</b></span>
      <span>区间最高 <b>{best==null?'—':'#'+best}</b></span>
      <span>首次发现 {format(row.firstSeen)}</span>
    </div>
    {valid.length<2 ? <p>本时段只有 {valid.length} 次在榜记录，至少需要 2 次才能查看走势。</p> :
      <>
        <div className="gz-rank-readout">{desc(current)}</div>
        <div className="gz-rank-plot" role="slider" tabIndex={0} aria-label={row.sourceName+' 排名采样时间'}
          aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={(cursor??points.length-1)+1}
          aria-valuetext={desc(current)} onKeyDown={move} onPointerMove={locate} onPointerDown={locate}
          onPointerLeave={()=>setCursor(null)} onBlur={()=>setCursor(null)}>
          {[1,Math.ceil(bottom/2),bottom].map(rank=><span key={rank} style={{top:y({rank})+'%'}}>#{rank}</span>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={path} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
          </svg>
          {valid.map(p=><i key={p.at} style={{left:x(p)+'%',top:y(p)+'%'}}/>)}
          <b style={{left:x(current)+'%'}}>{current.rank!=null && <i style={{top:y(current)+'%'}}/>}</b>
        </div>
        <div className="gz-rank-axis">{[0,0.5,1].map(r=><span key={r}>{tick(start+(asOf-start)*r,days)}</span>)}</div>
        <small>排名越高越靠上。未在榜或采样间隔超过 2 小时会断开。</small>
      </>}
  </>
}

export function RankChart({event,health,asOf,mode}) {
  const match=event.entries.find(r=>mode==='rising'?r.rise===event.rise:mode==='steady'?r.sustained
    :mode==='new'?r.debut:['day','week'].includes(mode)?r.sourceId==='github':false)
  const [source,setSource]=React.useState(match?.sourceId ?? event.entries[0].sourceId)
  const [days,setDays]=React.useState(mode==='week'?7:1)
  const row=event.entries.find(r=>r.sourceId===source) ?? event.entries[0]
  const times=health.find(s=>s.id===row.sourceId)?.times ?? []
  return <section className="gz-rank-chart" aria-label="排名走势">
    <div className="gz-rank-options">
      {event.entries.length===1 ? <b>{row.sourceName}</b> :
        <select value={row.sourceId} onChange={e=>setSource(e.target.value)} aria-label="选择排名来源">
          {event.entries.map(r=><option key={r.sourceId} value={r.sourceId}>{r.sourceName}</option>)}
        </select>}
      <div>{[1,7].map(n=><button key={n} type="button" aria-pressed={days===n} onClick={()=>setDays(n)}>{n===1?'24 小时':'7 天'}</button>)}</div>
    </div>
    <Plot key={row.sourceId+':'+days+':'+asOf} row={row} times={times} days={days} asOf={asOf}/>
  </section>
}

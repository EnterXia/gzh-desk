import React from 'react'

export function RadarMap({nodes,positions,active,preview,working,flash}) {
  return <>
    <div className="gz-scope" aria-hidden="true">
      <div className="gz-scope-scale"/>
      {(working || flash) && <div key={working?'live':flash.token} className="gz-scope-sweep" data-loop={working}/>}
    </div>
    <svg className="gz-routes" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
      {nodes.map(({id,moving},i)=>{
        const [x,y]=positions[i]
        const dx=x-50,dy=y-50
        const startY=Math.abs(dx)<1 && dy<0 ? Math.min(47,y+6) : y
        const path=`M${x} ${startY} C${x-dx*.54} ${startY} ${50+dx*.6} ${50+dy*.27} 50 50`
        const matched=flash?.ids.includes(id)
        const focus=preview===id || (!preview && active===id)
        return <g key={id} data-focus={focus} data-live={moving} data-match={!!matched}>
          <path className="gz-route" d={path}/>
          {(moving || matched) && <g key={moving?'flow':flash.token} className="gz-stream" style={{'--offset':moving?-i*.19+'s':'0s'}}>
            <path d={path} pathLength="100" className="gz-stream-tail"/>
            <path d={path} pathLength="100" className="gz-stream-dot"/>
          </g>}
        </g>
      })}
    </svg>
  </>
}

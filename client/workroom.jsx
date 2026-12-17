import React from 'react'
import { SourceCount, SourcePreview, PanelDivider } from './features/topics/source-map.jsx'
import { sourceLayout } from './features/topics/source-layout.js'
import { RadarMap } from './features/topics/radar-map.jsx'
import { Island } from './department.jsx'
import { Icon } from './ui.jsx'
import { scarves } from './office.jsx'
import { pageForActive, pageWindow } from './workroom-paging.js'

const seats = [[23,20],[77,20],[13,50],[87,50],[23,80],[77,80],[50,10],[50,90]]
const librarySeats = {
  1:[[50,18]], 2:[[22,23],[78,77]], 3:[[22,23],[78,23],[50,83]],
  4:[[22,22],[78,22],[22,78],[78,78]], 5:[[22,22],[78,22],[13,54],[87,54],[50,83]],
}
const colors = ['#4578da','#ed6858','#27354b','#dd9241','#9770cc','#269a82','#3d7fa6','#c05a8e']

export function Workroom({ wide=false, lab=false, title, note, status, action, nodes, active, onSelect, working, mapLabel, flash, onAgent, agentLabel, tabs, tab, onTab, children }) {
  const panel = React.useRef(null)
  const hintId = React.useId()
  const [hint,setHint] = React.useState(null)
  const [preview,setPreview]=React.useState(null)
  const showHealth=!lab && tab!=='recommend'
  const mapRef=React.useRef(null)
  const [size,setSize]=React.useState({width:600,height:700})
  React.useLayoutEffect(()=>{
    if (!showHealth) return
    const map=mapRef.current
    const measure=()=>{if(map.clientWidth && map.clientHeight) setSize({width:map.clientWidth,height:map.clientHeight})}
    const observer=new ResizeObserver(measure)
    observer.observe(map)
    measure()
    return ()=>observer.disconnect()
  },[showHealth])
  const layout=React.useMemo(()=>showHealth ? sourceLayout(nodes.length,size.width,size.height) : null,
    [showHealth,nodes.length,size.width,size.height])
  const selected = nodes.findIndex(node=>node.id===active)
  const activePage = lab ? pageForActive(nodes, active) : 0
  const [page, setPage] = React.useState(activePage)
  const { page: currentPage, pages, items: visible } = lab ? pageWindow(nodes, page)
    : {page:0,pages:1,items:nodes}
  const previewIndex=showHealth ? visible.findIndex(n=>n.id===preview) : -1
  const positions = layout?.positions ?? ((!lab || !tabs) ? librarySeats[visible.length] ?? seats : seats)
  const agent = lab ? '蒸馏研究员' : '热点观察员'
  React.useEffect(()=>{ setPage(activePage) }, [active, nodes.length, selected, activePage])
  React.useLayoutEffect(()=>{panel.current.scrollTop=0},[tab,active])
  return <div className="gz-write">
    <div className="gz-studio-team">
      <section className="gz-workroom gz-studio-layout" data-wide={wide} data-split={!lab} aria-label={title}>
        <header>
          <strong>{title}</strong><small>{note}</small>
          <span role="status">{status}</span>{action}
        </header>
        <div className="gz-network" data-lab={lab}>
          <div ref={mapRef} className="gz-network-map" data-live={working} data-layout={layout?.mode}
            style={layout?{'--site-width':layout.w+'px','--site-icon':layout.icon+'px','--site-font':layout.font+'px','--agent-width':layout.center+'px'}:undefined}
            data-icons={layout?.icon>0}>
            {!lab ? <RadarMap nodes={visible} positions={positions} active={active} preview={preview} working={working} flash={flash}/> :
            <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {visible.map(({id},i)=>{
                const [x,y]=positions[i]
                const path = `M${x} ${y} Q50 ${y} 50 52`
                const moving = working
                return <g key={id}>
                  <path d={path} className={moving ? 'is-moving' : ''}/>
                  {moving && <path className="gz-signal" d={path} pathLength="100" style={{animationDelay:-i*.24+'s'}}/>}
                </g>
              })}
            </svg>}
            <button type="button" className="gz-network-agent" onClick={onAgent} aria-label={agentLabel} title={agentLabel}>
              <strong data-feedback={!!flash} data-error={!!flash?.error}>{mapLabel || agent}</strong>
              <Island color={lab?scarves.dna:scarves.topics} live={working}/>
            </button>
            {visible.map(({id,name,icon,mark,health,moving,step},i)=>
              <button key={id} type="button" className="gz-network-site" onClick={()=>{setPreview(null);onSelect(id)}}
                data-live={moving} data-match={!!flash?.ids.includes(id)} aria-busy={moving}
                aria-pressed={active===id} title={showHealth?undefined:name}
                aria-describedby={previewIndex===i ? hintId+'-source' : undefined}
                onMouseEnter={()=>setPreview(id)} onMouseLeave={()=>setPreview(null)}
                onFocus={e=>{if(e.currentTarget.matches(':focus-visible')) setPreview(id)}}
                onKeyDown={e=>{if(e.key==='Escape') setPreview(null)}} onBlur={()=>setPreview(null)}
                style={{left:positions[i][0]+'%',top:positions[i][1]+'%','--tone':colors[i%colors.length]}}>
                <i aria-hidden="true">{icon ? <Icon name={icon} size={24}/> : mark || name.slice(0,1)}</i>
                <span>{name}</span>
                {showHealth && <SourceCount info={health} moving={moving}/>}
                {!lab && !showHealth && <small className="gz-role-step" data-step={step}>{moving?'处理中':step==='done'?'已完成':step==='error'?'未完成':''}</small>}
              </button>
            )}
            {previewIndex>=0 && <SourcePreview node={visible[previewIndex]} tooltipId={hintId+'-source'}
              position={positions[previewIndex]}/>}
          </div>
          {lab && pages > 1 && <div className="gz-network-pager" aria-label="节点分页">
            <button type="button" aria-label="上一页" disabled={currentPage<=0} onClick={()=>setPage(currentPage-1)}><Icon name="chevronLeft" size={13}/></button>
            <span>第 {currentPage+1} / {pages} 页</span>
            <button type="button" aria-label="下一页" disabled={currentPage>=pages-1} onClick={()=>setPage(currentPage+1)}><Icon name="chevronRight" size={13}/></button>
          </div>}
        </div>
        {!lab && <PanelDivider/>}
        <div className={lab ? "gz-room-data" : "gz-room-data gz-topic-panel"}>
          {tabs && <nav className="gz-side-tabs" aria-label={title+'内容'}>
            {tabs.map(([key,label,description],index)=>{
              const position = ((index+0.5)/tabs.length*100)+'%'
              return <React.Fragment key={key}>
                <button type="button" aria-pressed={tab===key} aria-describedby={description ? hintId+key : undefined}
                  onMouseEnter={()=>setHint(key)} onMouseLeave={()=>setHint(null)}
                  onFocus={event=>{if (event.currentTarget.matches(':focus-visible')) setHint(key)}}
                  onBlur={()=>setHint(null)} onKeyDown={event=>{if (event.key==='Escape') setHint(null)}}
                  onClick={()=>{setHint(null);onTab(key)}}>{label}</button>
                {description && <span id={hintId+key} role="tooltip" hidden={hint!==key}
                  className="gz-room-hint" style={{left:position,transform:'translateX(-'+position+')'}}>
                  {description}
                </span>}
              </React.Fragment>
            })}
          </nav>}
          <div ref={panel} className={lab?'gz-lab-page':'gz-ideas-page'}>{children}</div>
        </div>
      </section>
    </div>
  </div>
}

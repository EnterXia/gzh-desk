import React from 'react'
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

export function Workroom({ lab=false, title, note, status, action, nodes, active, onSelect, working, gathering=false, onAgent, agentLabel, tabs, tab, onTab, children }) {
  const panel = React.useRef(null)
  const hintId = React.useId()
  const [hint,setHint] = React.useState(null)
  const selected = nodes.findIndex(node=>node.id===active)
  const activePage = pageForActive(nodes, active)
  const [page, setPage] = React.useState(activePage)
  const { page: currentPage, pages, items: visible } = pageWindow(nodes, page)
  const positions = lab && !tabs ? librarySeats[visible.length] ?? seats : seats
  const agent = lab ? '蒸馏研究员' : '热点观察员'
  React.useEffect(()=>{ setPage(activePage) }, [active, nodes.length, selected, activePage])
  React.useLayoutEffect(()=>{panel.current.scrollTop=0},[tab,active])
  return <div className="gz-write">
    <div className="gz-studio-team">
      <section className="gz-workroom gz-studio-layout" aria-label={title}>
        <header>
          <strong>{title}</strong><small>{note}</small>
          <span role="status">{status}</span>{action}
        </header>
        <div className="gz-network" data-lab={lab}>
          <div className="gz-network-map">
            <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {visible.map(({id},i)=>{
                const [x,y]=positions[i]
                const path = `M${x} ${y} Q50 ${y} 50 52`
                const moving = working && (lab || gathering || active===id)
                return <g key={id}>
                  <path d={path} className={moving ? 'is-moving' : ''}/>
                  {moving && <path className="gz-signal" d={path} pathLength="100" style={{animationDelay:-i*.24+'s'}}/>}
                </g>
              })}
            </svg>
            <button type="button" className="gz-network-agent" onClick={onAgent} aria-label={agentLabel} title={agentLabel}>
              <strong>{agent}</strong>
              <Island color={lab?scarves.dna:scarves.topics} live={working}/>
            </button>
            {visible.map(({id,name,icon,mark},i)=>
              <button key={id} type="button" className="gz-network-site" onClick={()=>onSelect(id)}
                aria-pressed={active===id} title={name}
                style={{left:positions[i][0]+'%',top:positions[i][1]+'%','--tone':colors[i]}}>
                <i aria-hidden="true">{icon ? <Icon name={icon} size={24}/> : mark || name.slice(0,1)}</i>
                <span>{name}</span>
              </button>
            )}
          </div>
          {pages > 1 && <div className="gz-network-pager" aria-label="节点分页">
            <button type="button" aria-label="上一页" disabled={currentPage<=0} onClick={()=>setPage(currentPage-1)}><Icon name="chevronLeft" size={13}/></button>
            <span>第 {currentPage+1} / {pages} 页</span>
            <button type="button" aria-label="下一页" disabled={currentPage>=pages-1} onClick={()=>setPage(currentPage+1)}><Icon name="chevronRight" size={13}/></button>
          </div>}
        </div>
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

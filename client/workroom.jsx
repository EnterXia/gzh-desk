import React from 'react'
import { Island } from './department.jsx'
import { Icon } from './ui.jsx'
import { scarves } from './office.jsx'

const seats = [[23,20],[77,20],[13,50],[87,50],[23,80],[77,80]]
const librarySeats = {
  1:[[50,18]], 2:[[22,23],[78,77]], 3:[[22,23],[78,23],[50,83]],
  4:[[22,22],[78,22],[22,78],[78,78]], 5:[[22,22],[78,22],[13,54],[87,54],[50,83]],
}
const colors = ['#4578da','#ed6858','#27354b','#dd9241','#9770cc','#269a82']

export function Workroom({ lab=false, title, note, status, action, nodes, active, onSelect, working, gathering=false, onAgent, agentLabel, tabs, tab, onTab, children }) {
  const panel = React.useRef(null)
  const selected = nodes.findIndex(node=>node.id===active)
  const first = Math.max(0, Math.floor(selected/seats.length))*seats.length
  const visible = nodes.slice(first,first+seats.length)
  const positions = lab && !tabs ? librarySeats[visible.length] ?? seats : seats
  const agent = lab ? '蒸馏研究员' : '热点观察员'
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
        </div>
        <div className="gz-room-data">
          {tabs && <nav className="gz-side-tabs" aria-label={title+'内容'}>
            {tabs.map(([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>onTab(key)}>{label}</button>)}
          </nav>}
          <div ref={panel} className={lab?'gz-lab-page':'gz-ideas-page'}>{children}</div>
        </div>
      </section>
    </div>
  </div>
}

import React from 'react'
import { positionFor } from '../../roaming.jsx'
import { manuscript, officeTransitions } from './office-state.js'

export const deskTones = {
  chief:'#245ed2',study:'#9c5c06',writing:'#245ecf',editing:'#007e6b',publishing:'#754eb9',advisor:'#087b94',
}

export function WorkTool({id}) {
  return <g className="gz-work-tool" transform="translate(46 29)" aria-hidden="true">
    <circle r="14" fill="white" stroke="#dce5f0"/>
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {id==='chief' && <path className="gz-dispatch" d="M-8-6L9-1L-4 8L-3 1L4-1L-3-2Z"/>}
      {(id==='study'||id==='advisor') && <g className="gz-lens"><circle r="5.5" cx="-1.5" cy="-1.5"/><path d="M3 3l5 5"/></g>}
      {id==='writing' && <g className="gz-pencil"><path d="M-7 7l1-5 10-10 4 4-10 10Z M1-5l4 4"/></g>}
      {id==='editing' && <><path d="M-7-6H7M-7-1H3"/><path className="gz-pencil-line" d="M-7 5H7" stroke="#db7342" pathLength="1"/></>}
      {id==='publishing' && <><rect x="-7" y="-8" width="14" height="16" rx="2"/><path className="gz-pencil-line" d="M-4 0l3 3 5-6" pathLength="1"/></>}
    </g>
  </g>
}

export function Manuscript({session,article,desks,printing}) {
  const paper=React.useMemo(()=>manuscript(session,article),[session,article])
  const live=desks.filter(d=>d.mode==='live')
  const writing=live.some(d=>d.id==='writing')
  const proofing=live.some(d=>d.id==='editing')
  const scan=live.find(d=>d.id==='publishing'||d.id==='advisor')
  const action=live.map(d=>d.action).join(' · ')
  return <section className="gz-office-paper" aria-label="本轮稿件" title={paper.title}
    data-writing={writing} data-marking={proofing} data-scan={scan?.id} data-delivered={paper.delivered}>
    <div><span>{paper.heading}</span><span>V{paper.version}</span></div>
    <strong>{paper.title}</strong>
    {paper.entries.length>0 && !writing && !paper.count
      ? <ul>{paper.entries.map((row,i)=><li key={i}>{row}</li>)}</ul>
      : <div className="gz-script-lines" aria-hidden="true" data-empty={!paper.count && !writing}>
          {[97,84,94,59,90,99,74,82].map((width,i)=><i key={i} style={{width:width+'%', '--line':i}}/>)}
        </div>}
    {paper.state ? <b className="gz-sheet-stamp" data-printing={printing}>{paper.state}</b>
      : <small>{action || '交接中'}</small>}
  </section>
}

export function useHandoffs(session,desks,departments) {
  const previous=React.useRef(session)
  const [batch,show]=React.useState(null)
  React.useEffect(()=>{
    const before=previous.current
    previous.current=session
    if (before===session) return
    const flights=officeTransitions(before,session,desks,departments)
    if (flights.length) show({flights,id:performance.now()})
    else if (!['running','saving','done'].includes(session.phase) || before.runId!==session.runId) show(null)
  },[session,desks,departments])
  React.useEffect(()=>{
    if (!batch) return
    const timer=setTimeout(()=>show(null),1450)
    return ()=>clearTimeout(timer)
  },[batch])
  return batch
}

export function Handoff({batch,height}) {
  if(!batch) return null
  return <svg key={batch.id} className="gz-room gz-handoffs" viewBox={'0 0 640 '+height} aria-hidden="true">
    {batch.flights.map(({from,to,revision},index)=>{
      const a=positionFor(from,height), b=positionFor(to,height)
      // 稿纸从桌边出发，避开头顶的岗位名和中间一排工位。
      const side=a.x===b.x ? (a.x<400 ? 1 : -1) : Math.sign(b.x-a.x)
      const start=a.x+side*45
      const end=b.x+(a.x===b.x ? side : -side)*45
      const x=(a.x+b.x)/2+(a.x===b.x?side*162:0)
      const y=(a.y+b.y)/2+(a.x===b.x?60:-7)
      const path='M'+start+' '+(a.y+63)+' Q'+x+' '+y+' '+end+' '+(b.y+63)
      return <g key={index} className="gz-flying-draft" style={{offsetPath:'path("'+path+'")',animationDelay:index*.08+'s'}}>
        <g className="gz-sheet-float">
          <rect x="-15" y="-16" width="28" height="34" rx="3" fill="#c8d3e0" transform="rotate(-9)"/>
          <path d="M-13-18H6L14-10V17H-13Z" fill="white" stroke="#c5d0df"/>
          <path d="M6-18V-10H14" fill="#cfdef3"/>
          <path d="M-8-9H2" stroke={revision?'#da642e':'#336de2'} strokeWidth="2.4"/>
          <path d="M-8-3H9M-8 2H9M-8 7H4" stroke="#96a8bf" strokeWidth="1.8"/>
          {revision && <path d="M-8 0H7M-7 10H2" stroke="#db612b" strokeWidth="1.6"/>}
        </g>
      </g>
    })}
  </svg>
}

import React from 'react'
import { readHealth } from './health.js'
import { request } from '../../desk.js'

const states={ready:'正常',stale:'缓存过期',failed:'采集失败',idle:'待采集',loading:'更新中',offline:'状态读取失败',waiting:'读取中',restart:'需重启后台',missing:'来源未同步'}
export function healthState(info) {
  if (!info) return 'waiting'
  if (info.unavailable) return info.unavailable
  if (info.refreshing) return 'loading'
  if (info.error) return 'failed'
  if (info.success==null) return 'idle'
  return info.stale ? 'stale' : 'ready'
}

// 只查询本地状态。请求结束后立即同步，闲时以低频跟进后台定时采集。
export function useSourceHealth(enabled,sourceKey,working) {
  const [health,setHealth]=React.useState(new Map())
  const [fallback,setFallback]=React.useState({unavailable:'waiting'})
  React.useEffect(()=>{
    if (!enabled) return
    let timer
    const controller=new AbortController()
    const {signal}=controller
    async function sync() {
      let delay=30000
      try {
        const rows=await readHealth(request,signal)
        if (signal.aborted) return
        setHealth(new Map(rows.map(s=>[s.id,s])))
        setFallback({unavailable:'missing',warning:'当前后台未返回这个来源，请检查已启用的热源。'})
        if (working || rows.some(s=>s.refreshing)) delay=1000
      } catch (error) {
        if (signal.aborted) return
        const warning=error.status===404 ? '请完全退出并重新打开 DeepSeek Harness，加载新版后台。'
          : '状态更新失败，'+(error.message||'稍后重试')
        setHealth(previous=>new Map([...previous].map(([id,info])=>[id,{...info,stale:true,warning}])))
        setFallback({unavailable:error.status===404?'restart':'offline',warning})
      }
      if (!signal.aborted) timer=setTimeout(sync,delay)
    }
    sync()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[enabled,sourceKey,working])
  return {health,fallback}
}

export function SourcePreview({node,position,tooltipId}) {
  const info=node.moving ? {...node.health,refreshing:true} : node.health
  const state=healthState(info)
  return <div className="gz-source-preview" style={{'--node-x':position[0]+'%','--node-y':position[1]+'%'}} id={tooltipId} role="tooltip">
    <b>{node.name}</b> · {states[state]}{info?.success!=null ? ' · '+info.count+' 条' : ''}
    {info?.success && <small>更新于 {new Date(info.success).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>}
    {info?.ms!=null && <small>最近耗时 {info.ms} ms</small>}
    {(info?.error || info?.warning) && <p>{info.error || info.warning}</p>}
    {!!info?.top?.length && <ol>{info.top.map((title,i)=><li key={i}>{title}</li>)}</ol>}
    {state==='idle' && <small>点击读取榜单</small>}
  </div>
}

export function SourceCount({info,moving}) {
  const state=moving ? 'loading' : healthState(info)
  return <small className="gz-source-count" data-state={state}>
    <em aria-hidden="true"/>{!moving && info?.success!=null ? info.count+' 条' : states[state]}
  </small>
}

const storageKey='gzh-desk:topic-split'
const initial=6/11

export function PanelDivider() {
  const divider=React.useRef(null)
  const [ratio,setRatio]=React.useState(()=>{
    try {
      const saved=Number(localStorage.getItem(storageKey))
      if (saved>0 && saved<1) return saved
    } catch {}
    return initial
  })
  const [bounds,setBounds]=React.useState({min:0,max:1})
  React.useLayoutEffect(()=>{
    const el=divider.current, room=el.parentElement
    const measure=()=>{
      const width=room.clientWidth-el.offsetWidth
      if (el.offsetWidth && width>605) setBounds({min:260/width,max:1-345/width})
    }
    const observer=new ResizeObserver(measure)
    observer.observe(room)
    measure()
    return ()=>observer.disconnect()
  },[])
  const clamp=r=>Math.min(bounds.max,Math.max(bounds.min,r))
  const actual=clamp(ratio)
  React.useLayoutEffect(()=>{
    divider.current.parentElement.style.setProperty('--map-share',String(actual))
  },[actual])
  const save=value=>{
    setRatio(value)
    try { localStorage.setItem(storageKey,String(value)) } catch {}
  }
  const move=e=>{
    const el=e.currentTarget
    if (!el.hasPointerCapture(e.pointerId)) return
    const rect=el.parentElement.getBoundingClientRect()
    setRatio(clamp((e.clientX-rect.left-el.offsetWidth/2)/(rect.width-el.offsetWidth)))
  }
  return <div ref={divider} className="gz-map-divider" role="separator" aria-label="调整热点面板宽度"
    aria-orientation="vertical" tabIndex={0} title="拖动调整宽度，双击恢复默认"
    aria-valuenow={Math.round(actual*100)} aria-valuemin={Math.round(bounds.min*100)} aria-valuemax={Math.round(bounds.max*100)}
    onPointerDown={e=>{if (e.button===0) e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={move} onPointerUp={()=>save(ratio)} onDoubleClick={()=>save(initial)}
    onKeyDown={e=>{
      const value={ArrowLeft:actual-.025,ArrowRight:actual+.025,Home:bounds.min,End:bounds.max,Enter:initial}[e.key]
      if (value!=null) { e.preventDefault();save(e.key==='Enter'?initial:clamp(value)) }
    }}/>
}

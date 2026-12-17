import React from 'react'
import { RankChart } from './rank-chart.jsx'
import { Icon } from '../../ui.jsx'
import { request } from '../../desk.js'

const time = value => value == null ? '尚未成功' : new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const delta = n => n == null ? '暂无数据' : (n>0 ? '+' : '')+n.toLocaleString('zh-CN')
const modes = [['all','全部事件'],['multi','多源报道'],['day','GitHub 24 小时'],['week','GitHub 7 天']]

const filters=[
  ['new','新上榜',e=>e.debut,'近 24 小时首次发现，首次采集的整榜不计入。'],
  ['rising','快速上升',e=>e.rise>0,'同一来源近 3 小时内从低点上升至少 5 位，按升幅排序。'],
  ['steady','持续热门',e=>e.sustained,'同一来源连续至少 6 小时保持前十，采样间隔不超过 2 小时。'],
  ['sync','多平台共振',e=>e.simultaneous>=2,'最近 1 小时内在至少两个不同来源同时上榜。'],
]

export function Trends({ onTake,onBegin,ideas,busy,onRefresh,onCollecting,onMatch,sourceHealth }) {
  const [expanded,setExpanded]=React.useState(null)
  const [refreshing,setRefreshing]=React.useState(false)
  React.useEffect(()=>{
    onCollecting?.(refreshing)
    return ()=>onCollecting?.(false)
  },[refreshing,onCollecting])
  const [data,setData] = React.useState(null)
  const [loading,setLoading] = React.useState(true)
  const [error,setError] = React.useState('')
  const [mode,setMode] = React.useState('all')
  const [query,setQuery] = React.useState('')
  const [limit,setLimit] = React.useState(15)
  const [saving,setSaving] = React.useState('')
  const load = async (force=false,signal) => {
    setLoading(true)
    if (force) setRefreshing(true)
    setError('')
    try {
      const next = await request(force ? 'topics/intelligence/refresh' : 'topics/intelligence',
        force ? {method:'POST',body:{}} : {signal})
      if (!signal?.aborted) setData(next)
      if (force) onRefresh()
    } catch (e) {
      if (!signal?.aborted) setError(e.message)
    } finally {
      if (!signal?.aborted) setLoading(false)
      if (force) setRefreshing(false)
    }
  }
  React.useEffect(() => {
    const controller = new AbortController()
    load(false,controller.signal)
    return () => controller.abort()
  },[])
  const {health=[],events=[]} = data || {}
  const hasHistory=Number.isFinite(data?.asOf)
  // 同一批后台采集只触发一次更新，避免网络延迟造成重复请求。
  const lastSync=React.useRef(0)
  React.useEffect(()=>{
    if (!data || loading || error || !sourceHealth?.size) return
    const latest=Math.max(0,...health.map(s=>sourceHealth.get(s.id)?.attempt??0))
    if (latest<=lastSync.current || !health.some(s=>(sourceHealth.get(s.id)?.attempt??0)>(s.attempt??0))) return
    lastSync.current=latest
    load()
  },[sourceHealth,data,loading,error])
  const failed = health.filter(s => s.error || s.warning).length
  const growth = mode==='day' || mode==='week'
  const quick=filters.find(([id])=>id===mode)
  const choose=id=>{setMode(id);setLimit(15);setExpanded(null)}
  const filtered = events.filter(event => {
    if (quick && !quick[2](event)) return false
    if (mode==='multi' && event.sourceCount<2) return false
    if (growth && event.stars == null) return false
    return event.entries.some(row => [row.title,row.sourceName,row.snippet].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  })
  React.useEffect(()=>{
    if(!query.trim() || loading) { onMatch?.();return }
    const timer=setTimeout(()=>{
      const ids=new Set(filtered.flatMap(event=>event.entries.map(row=>row.sourceId)))
      onMatch?.([...ids],'匹配 · '+filtered.length+' 个事件')
    },220)
    return ()=>clearTimeout(timer)
  },[query,mode,data,loading,onMatch])
  if (mode==='rising') filtered.sort((a,b)=>b.rise-a.rise)
  if (mode==='new') filtered.sort((a,b)=>b.firstSeen-a.firstSeen)
  if (mode==='sync') filtered.sort((a,b)=>b.simultaneous-a.simultaneous)
  if (growth) filtered.sort((a,b) => (b[mode] ?? -Infinity)-(a[mode] ?? -Infinity))
  return <section className="gz-panel gz-trends">
    <div className="gz-panel-head">
      <h2>事件趋势</h2><span>{events.length} 个事件 · {health.length} 个来源</span>
      <button className="gz-btn is-small" disabled={loading || (!error && !health.length)} onClick={()=>load(!!data)}><Icon name="refresh" size={13}/>{loading ? '读取中…' : !data ? '重试' : '刷新全部来源'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <details className="gz-health">
      <summary><Icon name="chevronDown" size={14}/>来源状态
        <span>{health.filter(s=>s.success && !s.error && !s.warning).length} 个已成功</span>
        {failed>0 && <b>{failed} 个异常</b>}
      </summary>
      {health.map(s=><div key={s.id}>
        <b>{s.name}</b> · {s.refreshing ? '更新中' : s.error ? '采集失败' : s.stale ? s.count ? '缓存已过期' : '待采集' : '正常'} · {s.count} 条 · 缓存 {s.ttlMinutes} 分钟
        <small>上次成功 {time(s.success)} · 耗时 {s.ms == null ? '—' : s.ms+' ms'} · 连续失败 {s.failures} 次</small>
        {(s.error || s.warning) && <span role="alert">{[s.error,s.warning].filter(Boolean).join(' · ')}</span>}
      </div>)}
    </details>
    {data && !hasHistory && health.length>0 && <p>已读取旧版榜单。完全退出并重新打开 DeepSeek Harness 后可查看排名走势。</p>}
    {hasHistory && <div className="gz-trend-filters" role="group" aria-label="趋势快选">
      {filters.map(([id,label,test,hint])=><button type="button" key={id} title={hint}
        aria-pressed={mode===id} onClick={()=>choose(mode===id?'all':id)}>
        {label}<b>{events.filter(test).length}</b>
      </button>)}
    </div>}
    {quick && <p className="gz-trend-rule">{quick[3]} <button className="gz-linkbtn" onClick={()=>choose('all')}>查看全部</button></p>}
    <div className="gz-toolbar">
      <select aria-label="趋势类型" value={mode} onChange={e=>choose(e.target.value)}>
        {quick && <option value={mode}>{quick[1]}</option>}
        {modes.map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
      <input type="search" aria-label="筛选事件" placeholder="搜索标题、摘要或来源" value={query} onChange={e=>{setQuery(e.target.value);setLimit(15)}}/>
      <span>{filtered.length} 条</span>
    </div>
    {growth && <p>按本地两次采集的 Star 差值排序。缺少对应时间的样本时显示暂无数据。</p>}
    {!loading && !filtered.length && <p>{!health.length ? '请先在「管理热源」启用来源。' : growth && !health.some(s=>s.id==='github') ? '请先在「管理热源」启用 GitHub。' : !events.length ? '点击「刷新全部来源」采集首批数据，无需调用模型。' : '当前没有匹配的事件。'}</p>}
    {filtered.slice(0,limit).map(event=>{
      const key=JSON.stringify([event.source,event.title,event.link])
      const tags=filters.filter(([, ,test])=>test(event))
      return <article key={key}>
      <div>
        <strong>{event.title}</strong>
        {!!tags.length && <div className="gz-trend-tags">{tags.map(([id,label,,hint])=>
          <span key={id} title={hint}>{label}{id==='rising'?' ↑'+event.rise:id==='sync'?' · '+event.simultaneous+' 源':''}</span>)}</div>}
        <small>{event.sourceCount} 个来源 · 首次发现 {time(event.firstSeen)}{event.entries.some(r=>r.stale) && ' · 含过期缓存'}</small>
        {event.stars != null && <small>★ {event.stars.toLocaleString()} · 24 小时 {delta(event.day)} · 7 天 {delta(event.week)}</small>}
        {event.entries.map(row=><div key={row.sourceId}>
          {row.sourceName} #{row.rank} {row.rankChange != null && (row.rankChange===0 ? '持平' : row.rankChange>0 ? '↑'+row.rankChange : '↓'+Math.abs(row.rankChange))}{' '}
          {/^https?:\/\//i.test(row.link) && <a href={row.link} target="_blank" rel="noopener noreferrer">{event.entries.length>1 ? row.title : '原文'} ↗</a>}
        </div>)}
        {hasHistory && <button type="button" className="gz-rank-toggle" aria-expanded={expanded===key} onClick={()=>setExpanded(expanded===key?null:key)}>
          排名走势 <Icon name="chevronDown" size={13}/>
        </button>}
      </div>
      <div className="gz-board-actions">
        {ideas.some(row=>row.title===event.title) ? <span>已收录</span> :
          <button className="gz-take" disabled={!!saving || !!busy} onClick={async()=>{setSaving(event.title);try {await onTake(event)} finally {setSaving('')}}}>收录</button>}
        <button className="gz-take is-go" disabled={!!busy || !!saving} onClick={()=>onBegin(event)}>开始创作</button>
      </div>
      {expanded===key && <RankChart event={event} health={health} asOf={data.asOf} mode={mode}/>}
    </article>})}
    {filtered.length>limit && <button className="gz-btn is-small" onClick={()=>setLimit(limit+15)}>查看更多</button>}
  </section>
}

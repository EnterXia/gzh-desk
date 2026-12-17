import React from 'react'
import { Modal } from '../../ui.jsx'
import { request,toast } from '../../desk.js'
import { directionOf } from '../../../src/directions.js'

const localDay=iso=>{
  const date=new Date(iso)
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
}
export function RecommendationHistory({onClose,onSelect,onDeleted}) {
  const [records,setRecords]=React.useState(null)
  const [date,setDate]=React.useState('')
  const [direction,setDirection]=React.useState('')
  const [query,setQuery]=React.useState('')
  const [confirm,setConfirm]=React.useState('')
  const [busy,setBusy]=React.useState(false)
  const [error,setError]=React.useState('')
  React.useEffect(()=>{
    const controller=new AbortController()
    request('topics/history',{signal:controller.signal}).then(data=>setRecords(data.records))
      .catch(err=>{if(!controller.signal.aborted)setError(err.status===404?'请完全退出并重新打开 DeepSeek Harness 以加载推荐历史。':err.message)})
    return ()=>controller.abort()
  },[])
  const read=async id=>{
    setBusy(true)
    try { onSelect(await request('topics/history?id='+encodeURIComponent(id))) }
    catch(err){toast(err.message,'error')}
    finally {setBusy(false)}
  }
  const remove=async id=>{
    setBusy(true)
    try {
      await request('topics/history/delete',{method:'POST',body:{id}})
      setRecords(list=>list.filter(r=>r.recordId!==id))
      setConfirm('')
      onDeleted(id)
    } catch(err){toast(err.message,'error')}
    finally {setBusy(false)}
  }
  const filtered=(records??[]).filter(r=>(!date || localDay(r.generatedAt)===date) &&
    (!direction || r.direction===direction) && [r.keywords,...r.titles].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <Modal title="推荐历史" subtitle="查看当前作者的历史结果。删除记录不会删除已收录的选题和文章。" onClose={onClose} width={660}>
    <div className="gz-history-search gz-library-controls">
      <input aria-label="推荐日期" type="date" value={date} onChange={e=>setDate(e.target.value)}/>
      <select aria-label="历史方向" value={direction} onChange={e=>setDirection(e.target.value)}>
        <option value="">全部方向</option>
        {[...new Set((records??[]).map(r=>r.direction))].map(id=><option key={id} value={id}>{directionOf(id).label}</option>)}
      </select>
      <input type="search" placeholder="搜关键词或推荐标题" aria-label="搜索推荐历史" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {!filtered.length && <p className="gz-board-note">{error || (!records?'正在读取…':records.length?'没有匹配的记录':'还没有推荐记录。下次生成成功后会自动保存。')}</p>}
    {filtered.map(r=><div key={r.recordId} className="gz-history-item">
      <button type="button" disabled={busy} onClick={()=>read(r.recordId)}>
        <small>{new Date(r.generatedAt).toLocaleString('zh-CN')} · {directionOf(r.direction).label} · {r.count} 条{r.source==='auto'?' · 自动':''}</small>
        <strong>{r.titles[0]}</strong>
        {r.keywords && <span>{r.keywords}</span>}
      </button>
      {confirm===r.recordId ? <div>
        <button className="gz-linkbtn" disabled={busy} onClick={()=>setConfirm('')}>取消</button>
        <button className="gz-linkbtn is-danger" disabled={busy} onClick={()=>remove(r.recordId)}>确认删除</button>
      </div> : <button className="gz-linkbtn" disabled={busy} onClick={()=>setConfirm(r.recordId)}>删除</button>}
    </div>)}
  </Modal>
}

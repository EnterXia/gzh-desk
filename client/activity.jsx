import React from 'react'
import { Icon } from './ui.jsx'
import { journal } from './journal.js'
import { roles } from './pipeline.js'
import { statusMeta } from './format.js'
import { wordCount } from '../shared/markdown.js'
import { activityRows, calendar, dayKey, participation } from './activity.js'

const phases = {running:'协作中', saving:'保存中', paused:'待确认', stopped:'已停止', error:'已中断', blocked:'待决定', done:'已交稿'}

function Fish() {
  return <svg width="17" height="13" viewBox="0 0 24 16" aria-hidden="true">
    <path fill="currentColor" d="M1 8Q8 -3 17 6L23 2V14L17 10Q8 19 1 8Z"/>
    <circle cx="7" cy="7" r="1.4" fill="white"/>
  </svg>
}

export function Activity({ articles, current, session, onOpen, locked }) {
  const [period, range] = React.useState('all')
  const [role, filter] = React.useState('')
  const [day, pick] = React.useState('')
  const [history, setHistory] = React.useState(null)
  const [today, setToday] = React.useState(()=>new Date())
  React.useEffect(()=>{
    const timer = setInterval(()=>setToday(new Date()),60000)
    return ()=>clearInterval(timer)
  },[])
  const keys = JSON.stringify(articles.map(a=>a.id).filter(id=>id!==current))
  React.useEffect(()=>{
    let alive = true
    async function load() {
      const records = new Map()
      let failed = false
      for (const id of JSON.parse(keys)) {
        if (!alive) return
        try {
          const data = await journal(id)
          if (data) records.set(id,{days:participation(data),phase:data.phase})
        } catch { failed = true }
      }
      if (alive) setHistory({records,failed})
    }
    load()
    return ()=>{alive=false}
  },[keys])
  const records = new Map(history?.records)
  if (current) records.set(current,{days:participation(session),phase:session.phase})
  const grid = calendar(today,period)
  const now = dayKey(today)
  const selected = grid.includes(day) ? day : ''
  const rows = activityRows(articles,records,role,period==='all'?null:grid)
  const shown = selected ? activityRows(articles,records,role,[selected]) : rows
  const active = new Set(rows.flatMap(row=>row.dates))
  const available = new Set([...records.values()].flatMap(r=>Object.values(r.days).flatMap(Object.keys)))
  return <section className="gz-activity" aria-label="写作记录">
    <div className="gz-activity-tools">
      <label><select aria-label="参与角色" value={role} onChange={e=>{filter(e.target.value);pick('')}}>
        <option value="">全部角色</option>
        {available.size>0 && <option value="chief">阿 Q</option>}
        {Object.entries(roles).filter(([id])=>available.has(id)).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
      </select><Icon name="chevronDown" size={13}/></label>
      <label><select aria-label="记录范围" value={period} onChange={e=>{range(e.target.value);pick('')}}>
        <option value="week">本周</option><option value="month">本月</option><option value="all">全部</option>
      </select><Icon name="chevronDown" size={13}/></label>
    </div>
    {history?.failed && <small>部分协作记录读取失败</small>}
    <div className="gz-days">
      {[...'日一二三四五六'].map(s=><small key={s}>{s}</small>)}
      {grid.map((date,i)=>{
        if (!date) return <span key={i}/>
        const fish = history && !history.failed && date<=now && !active.has(date)
        const label = date + (fish ? ' · 摸鱼' : active.has(date) ? ' · 有记录' : '')
        return <button type="button" key={date} title={label} aria-label={label} aria-pressed={selected===date}
          aria-current={date===now?'date':undefined} disabled={date>now} data-active={active.has(date)}
          onClick={()=>pick(selected===date?'':date)}>{fish ? <Fish/> : Number(date.slice(-2))}</button>
      })}
    </div>
    <div className="gz-activity-caption">
      <strong>{selected || ({week:'本周',month:'本月',all:'全部'})[period]} · {shown.length} 篇</strong>
      {selected ? <button type="button" onClick={()=>pick('')}>清除日期</button> : <small><Fish/> 摸鱼{period==='all'?' · 上方为本周':''}</small>}
    </div>
    <div className="gz-activity-list">
      {!shown.length && <p>{!history?'正在读取…':selected?'这天没有符合条件的写作记录':'暂无符合条件的稿件'}</p>}
      {shown.map(({article,participants,latest,phase})=><button type="button" key={article.id}
        disabled={locked && article.id!==current} onClick={()=>onOpen(article.id)} aria-current={article.id===current?'true':undefined}>
        <span><strong>{article.title || '未命名文章'}</strong><em>{phases[phase] || statusMeta(article.status).label}</em></span>
        <small>{dayKey(latest)} · {wordCount(article.body || '')} 字</small>
        {participants.length>0 && <small>阿 Q · {participants.map(id=>roles[id]?.[0] || id).join(' · ')}</small>}
      </button>)}
    </div>
  </section>
}

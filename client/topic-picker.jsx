import { Publication } from './publication.jsx'
import React from 'react'
import { IdeasPage } from './ideas.jsx'
import { Modal, Icon } from './ui.jsx'
import { loadBoard, loadSettings, radarLatest, useDesk } from './desk.js'
import { resolveSources } from '../src/sources.js'
import { recommendationDirections, recommendationDirection } from './recommendation-directions.js'
import { boardTopic, recommendation, writingTopic } from '../shared/writing-topic.js'

const hotLabel = value => {
  const text = String(value ?? '').trim()
  return text.length >= 24 && !/[….!?！？]$/.test(text) ? `${text}…` : text
}

function Picker({close, choose}) {
  const {state,settings} = useDesk()
  const [discover,setDiscover] = React.useState(false)
  const [tab,setTab] = React.useState('board')
  const [board,setBoard] = React.useState('')
  const [dir,setDir] = React.useState('')
  const [query,search] = React.useState('')
  const [reload,refresh] = React.useState(0)
  const [data,setData] = React.useState({})
  const sources = resolveSources(settings?.discovery?.sources)
  const source = sources.find(s=>s.id===board) ?? sources[0]
  const direction = dir || recommendationDirection(settings?.discovery?.direction)
  const key = [tab,source?.id,direction,reload].join('/')
  React.useEffect(()=>{
    if (discover || tab==='pool') return
    let active = true
    async function read() {
      if (!settings) { await loadSettings(); return }
      if (tab==='board') {
        if (!source) return []
        const result = await loadBoard(source.id)
        return result.items.map(row=>boardTopic(row,source.name))
      }
      const result = await radarLatest(direction)
      if (result.generatedAt && new Date(result.generatedAt).toDateString() !== new Date().toDateString()) return []
      return result.topics.map(row=>recommendation(row,result))
    }
    read().then(rows=>{if (active && rows) setData({key,rows})})
      .catch(error=>{if (active) setData({key,error:error.message})})
    return ()=>{active=false}
  },[key,!!settings,discover])
  const list = tab==='pool' ? (state?.ideas ?? []).map(writingTopic) : data.key===key ? data.rows : null
  const error = tab!=='pool' && data.key===key && data.error
  const filtered = list?.filter(row=>row && [row.title,row.hot,row.angle,row.source,...row.keywords].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  if (discover) return <Modal title="选题观察室 · 发现热点" subtitle="选用热点后会带回当前稿件。" onClose={close} width={800}
    footer={<button type="button" className="gz-btn is-small" onClick={()=>{setDiscover(false); refresh(n=>n+1)}}>返回选择热点</button>}>
    <IdeasPage pickDirection={direction} onPickDirection={setDir} onPick={choose}
      onBoard={()=>{setDiscover(false); setTab('board'); search('')}}/>
  </Modal>
  return <Modal title="选择热点" subtitle="为尚无正文的稿件添加写作背景；正文开始后热点会随文章锁定。" onClose={close} width={600}>
    <div className="gz-side-tabs">{[['board','热门榜单'],['recommend','智能推荐'],['pool','话题库']].map(([id,label])=>
      <button type="button" key={id} aria-pressed={id===tab} onClick={()=>{setTab(id); search('')}}>{label}</button>)}</div>
    <div className="gz-hot-filter">
      {tab==='board' && <select aria-label="榜单" value={source?.id ?? ''} onChange={e=>setBoard(e.target.value)}>
        {sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
      {tab==='recommend' && <select aria-label="推荐方向" value={direction} onChange={e=>setDir(e.target.value)}>
        {recommendationDirections.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select>}
      <input type="search" aria-label="搜索热点" placeholder="搜索标题、关键词或来源" value={query} onChange={e=>search(e.target.value)}/>
      {tab!=='pool' && <button type="button" className="gz-linkbtn" onClick={()=>refresh(n=>n+1)}>刷新</button>}
    </div>
    <div className="gz-hot-results" key={key}>
      {tab==='recommend' && list?.length===0 && !error ?
        <div className="gz-hot-empty">
          <span>当前方向暂无推荐</span>
          <button type="button" className="gz-btn is-primary is-small" onClick={()=>setDiscover(true)}>
            去发现热点<Icon name="chevronRight" size={14}/>
          </button>
        </div> :
        error || !filtered?.length ? <p role="status">{error || (!filtered ? '读取中…' : query ? '没有匹配的热点' :
        tab==='pool' ? '话题库暂无选题' : '暂无榜单内容，请检查热源。')}</p> :
        filtered.map((row,i)=><button type="button" key={i} onClick={()=>choose(row)}>
          <span className="gz-hot-line">
            {row.rank ? <em className="gz-hot-rank">#{row.rank}</em> : <span className="gz-hot-mark" aria-hidden="true"/>}
            <strong>{row.title}</strong>
          </span>
          <Publication topic={row} hideUnknown/>
          {row.angle && <span className="gz-hot-angle">{row.angle}</span>}
          <small>{[row.hot && '热搜 '+hotLabel(row.hot),row.source,row.boardHeat].filter(Boolean).join(' · ')}</small>
        </button>)}
      </div>
    </Modal>
}

function TopicCard({topic}) {
  const references = Array.isArray(topic.references) ? topic.references : []
  const keywords = [...new Set(Array.isArray(topic.keywords) ? topic.keywords.filter(Boolean) : [])]
  const facts = [['为什么值得写',topic.why],['目标读者',topic.audience]].filter(([,value])=>value)
  return <article className="gz-topic-card" aria-label="热点选题信息">
    <div className="gz-topic-meta">
      <span className="gz-topic-kicker"><Icon name="ideas" size={13}/>热点选题</span>
      {topic.source && <span className="gz-topic-source" title={topic.source}>{topic.source}</span>}
      {topic.rank && <span>榜单第 {topic.rank} 名</span>}
      {topic.boardHeat ? <span>热度 {topic.boardHeat}</span> : topic.heat > 0 && <span>推荐热度 {topic.heat}/5</span>}
    </div>
    <h3 className="gz-topic-title">{topic.title}</h3>
    <Publication topic={topic} hideUnknown/>
    {topic.hot && <p className="gz-topic-hot"><span>热搜</span><strong title={topic.hot}>“{hotLabel(topic.hot)}”</strong></p>}
    {topic.angle && <p className="gz-topic-angle"><span>切入角度</span>{topic.angle}</p>}
    {facts.length > 0 && <dl className="gz-topic-facts">{facts.map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {keywords.length > 0 && <ul className="gz-topic-keywords" aria-label="关键词">
      {keywords.map(word=><li key={word}>{word}</li>)}</ul>}
    {(topic.link || references.length > 0) && <details className="gz-topic-refs">
      <summary>来源与参考资料{references.length ? ` (${references.length})` : ''}</summary>
      {topic.link && <a href={topic.link} target="_blank" rel="noreferrer">查看榜单原文 ↗</a>}
      {references.map((reference,i)=><p key={i}>
        <a href={reference.url} target="_blank" rel="noreferrer">{reference.title || reference.url} ↗</a>
        <Publication topic={reference} hideUnknown/>
        {reference.snippet && <span>{reference.snippet}</span>}
      </p>)}
    </details>}
  </article>
}

export function TopicPicker({topic,change,disabled,locked = false}) {
  const [open,setOpen] = React.useState(false)
  if (locked && !topic) return null
  return <section className={'gz-writing-topic'+(topic?' is-picked':'')} aria-label="写作热点背景">
    <div className="gz-topic-head">
      <div>
        <span className="gz-topic-kicker"><Icon name="ideas" size={14}/>热点背景</span>
        {locked ? <p className="gz-topic-lock-note"><b>正文已开始，热点已锁定。</b>如需更换热点，请新建一篇文章。</p>
          : !topic && <p>还没有带入热点资料。选一个热点，标题、热度、切入角度、来源和参考资料会一起留在这篇稿件里。</p>}
      </div>
      {!locked && <div className="gz-topic-actions">
        <button type="button" className="gz-btn is-small" disabled={disabled} onClick={()=>setOpen(true)}>
          <Icon name="ideas" size={14}/>{topic?'更换热点':'选择热点'}</button>
        {topic && <button className="gz-linkbtn" type="button" disabled={disabled} onClick={()=>change(null)}>移除</button>}
      </div>}
    </div>
    {topic && <TopicCard topic={topic}/>}
    {open && !locked && <Picker close={()=>setOpen(false)} choose={row=>{setOpen(false); change(row)}}/>}
  </section>
}

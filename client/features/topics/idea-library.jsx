import React from 'react'
import { stages, selectIdeas, similarityIndex } from '../../../shared/idea-library.js'
import { changesSince, eventIndex } from '../../../src/modules/topics/tracking.js'
import { dispatchOps, openArticle, request, toast } from '../../desk.js'
import { formatDate } from '../../format.js'
import { Icon, Modal, StatusPill } from '../../ui.jsx'
import { RankChart } from './rank-chart.jsx'

function StageSelect({value,onChange,all=false}) {
  return <select aria-label={all?'筛选阶段':'更改阶段'} value={value} onChange={e=>onChange(e.target.value)}>
    {all && <option value="all">全部阶段</option>}
    {stages.map(([id,label])=><option key={id} value={id}>{label}</option>)}
  </select>
}

function IdeaDetails({idea,event,data,article,similar,onMerge,onClose,onEdit,onWrite,update}) {
  const [notes,setNotes]=React.useState(idea.notes??'')
  const [confirm,setConfirm]=React.useState(null)
  const refs=[...(idea.references??[])]
  if(idea.link && !refs.some(r=>r.url===idea.link)) refs.unshift({title:idea.hot||idea.title,url:idea.link})
  const changes=changesSince(idea,event)
  return <Modal title="选题资料" subtitle={idea.title} width={640} onClose={onClose} footer={<>
    <button className="gz-linkbtn" onClick={onEdit}>编辑选题</button>
    <button className="gz-btn is-primary" onClick={onWrite}>{article?'打开关联文章':'开始创作'}</button>
  </>}>
    <div className="gz-research">
      {article && <button className="gz-linkbtn" onClick={onWrite}>关联文章 · {article.title} ↗</button>}
      {!article && ['used','writing'].includes(idea.status) && <p>尚未关联稿件，可在「编辑选题」中选择已有文章。</p>}
      {idea.angle && <p><b>切入角度</b> {idea.angle}</p>}
      {idea.why && <p><b>推荐理由</b> {idea.why}</p>}
      {idea.assessment && <p><b>编辑推荐 {idea.assessment.score??'未评分'}</b> {idea.assessment.reason}</p>}
      {idea.assessment?.risk && <p><b>待核实</b> {idea.assessment.risk}</p>}
      {similar.length>0 && <section>
        <h3>相似选题</h3>
        {similar.map(other=><div className="gz-merge-line" key={other.id}>
          <span>{other.title}</span>
          <button className="gz-linkbtn" onClick={()=>setConfirm(other)}>合并到本题</button>
        </div>)}
        {confirm && <div className="gz-merge-confirm">
          将《{confirm.title}》的标签与资料合并到当前选题，保留当前标题和切入角度，原选题归档。可撤销。
          <div><button className="gz-btn is-small" onClick={()=>setConfirm(null)}>取消</button>
          <button className="gz-btn is-primary is-small" onClick={async()=>{if(await onMerge(confirm))setConfirm(null)}}>确认合并</button></div>
        </div>}
      </section>}
      <section>
        <h3>热点追踪</h3>
        {event ? <>
          <p>{changes.length?'较收录时 · '+changes.join(' · '):idea.tracking?'暂未发现可比较的变化':'当前榜单记录，收录时未保存对比数据'}</p>
          {event.entries.some(r=>r.stale) && <p>含过期缓存，以下为最近一次成功采集的结果。</p>}
          {data.asOf && <RankChart event={event} health={data.health} asOf={data.asOf}/>}
          {event.entries.map(r=><div key={r.sourceId}>{r.sourceName} #{r.rank} {/^https?:\/\//i.test(r.link)?<a href={r.link} target="_blank" rel="noreferrer">{r.title} ↗</a>:r.title}</div>)}
        </> : <p>{!data?'正在读取本地榜单…':data.error||'当前榜单没有匹配的热点，已保存的资料仍可查看。'}</p>}
      </section>
      <section>
        <h3>收录时的资料 · {refs.length}</h3>
        {refs.filter(r=>/^https?:\/\//i.test(r.url)).map((r,i)=><div key={i}>
          <a href={r.url} target="_blank" rel="noreferrer">{r.title||r.url} ↗</a>
          {r.snippet && <p>{r.snippet}</p>}
        </div>)}
      </section>
      <label>研究笔记<textarea rows={4} maxLength={6000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="待核实的事实、采访线索或新的写作角度"/></label>
      <button className="gz-btn is-small" disabled={notes===(idea.notes??'')} onClick={()=>update(idea,{notes},'保存研究笔记')}>保存笔记</button>
    </div>
  </Modal>
}

export function IdeaLibrary({ideas,articles,health,onCollecting,onMatch,board,setBoard,onEdit,onDelete,onWrite}) {
  const [query,setQuery]=React.useState('')
  const [status,setStatus]=React.useState('all')
  const [tag,setTag]=React.useState('')
  const [sort,setSort]=React.useState('createdAt')
  const [selected,setSelected]=React.useState(null)
  const [drop,setDrop]=React.useState(null)
  const [data,setData]=React.useState(null)
  const [loading,setLoading]=React.useState(false)
  const generation=React.useRef(0)
  const refresh=React.useCallback(async(force=false,signal)=>{
    if(force)onCollecting(true)
    const token=++generation.current
    setLoading(true)
    try {
      const result=await request(force?'topics/intelligence/refresh':'topics/intelligence',force?{method:'POST',body:{}}:{signal})
      if(token===generation.current && !signal?.aborted) setData(result)
    } catch(e) {
      if(token===generation.current && !signal?.aborted) {setData(old=>old??{error:e.message});toast(e.message,'error')}
    } finally {
      if(force)onCollecting(false)
      if(token===generation.current && !signal?.aborted)setLoading(false)
    }
  },[onCollecting])
  const revision=JSON.stringify([...health.values()].map(h=>[h.id,h.attempt,h.stale]))
  React.useEffect(()=>{
    const controller=new AbortController()
    refresh(false,controller.signal)
    return ()=>controller.abort()
  },[revision,refresh])
  const match=React.useMemo(()=>eventIndex(data?.events??[]),[data])
  const tags=[...new Set(ideas.flatMap(i=>i.tags??[]))]
  const filtered=selectIdeas(ideas,{query,tag:tags.includes(tag)?tag:'',sort,status:board?'all':status})
  React.useEffect(()=>{
    if(board || !query.trim()) { onMatch();return }
    const timer=setTimeout(()=>{
      const ids=new Set(filtered.flatMap(idea=>match(idea)?.entries.map(row=>row.sourceId)??[]))
      onMatch([...ids],'匹配 · '+filtered.length+' 条')
    },220)
    return ()=>clearTimeout(timer)
  },[query,board,tag,status,match,ideas,onMatch])
  const detail=ideas.find(i=>i.id===selected)
  const articleFor=idea=>articles.find(a=>a.id===idea.articleId)
  const write=idea=>{
    const article=articleFor(idea)
    if(article) openArticle(article.id)
    else onWrite(idea)
  }
  const run=async(op,label)=>{
    try {await dispatchOps([op],{label});return true}
    catch(e){toast(e.message,'error');return false}
  }
  const update=(idea,patch,label)=>run({type:'idea.update',id:idea.id,patch},label)
  const move=(idea,next)=>{if(idea && idea.status!==next) update(idea,{status:next},'移动选题')}
  const similar=React.useMemo(()=>similarityIndex(ideas),[ideas])
  const card=idea=>{
    const article=articleFor(idea)
    const event=match(idea)
    const changes=changesSince(idea,event)
    const count=similar.get(idea.id).length
    return <article className="gz-library-card" key={idea.id} draggable={board}
      onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-gzh-idea',idea.id)}}
      onDragEnd={()=>setDrop(null)}>
      <div className="gz-library-byline">
        {!board && <StatusPill small status={idea.status}/>}
        {idea.assessment?.score!=null && <span>推荐 {idea.assessment.score} 分</span>}
        <span>热度 {idea.heat}/5</span>{(!board || idea.assessment?.score==null) && <span>{formatDate(idea.createdAt)}</span>}
        <button type="button" className="gz-linkbtn" aria-pressed={!!idea.pinned} onClick={()=>update(idea,{pinned:!idea.pinned},idea.pinned?'取消置顶':'置顶选题')}>{idea.pinned?'已置顶':'置顶'}</button>
      </div>
      <button className="gz-library-title" onClick={()=>setSelected(idea.id)}>{idea.title}</button>
      {!!idea.tags?.length && <div className="gz-library-tags">{idea.tags.map(t=><span key={t}>{t}</span>)}</div>}
      {!board && (idea.angle||idea.why) && <p>{idea.angle||idea.why}</p>}
      {changes.length>0 && <button className="gz-library-change" onClick={()=>setSelected(idea.id)}>{event.entries.some(r=>r.stale)?'缓存 · ':''}{changes.join(' · ')}</button>}
      {count>0 && <button className="gz-library-similar" onClick={()=>setSelected(idea.id)}>有 {count} 条相似选题 · 查看合并</button>}
      <div className="gz-library-actions">
        {board && <StageSelect value={idea.status} onChange={next=>move(idea,next)}/>}
        <button className="gz-linkbtn" onClick={()=>setSelected(idea.id)}>{board?'资料':'资料与趋势'}</button>
        <button className="gz-linkbtn" title="编辑" aria-label="编辑" onClick={()=>onEdit(idea)}><Icon name="edit" size={15}/></button>
        <button className="gz-linkbtn" title="删除" aria-label="删除" onClick={()=>onDelete(idea)}><Icon name="trash" size={15}/></button>
        {!article && idea.status==='archived' ? <button className="gz-take" onClick={()=>move(idea,'open')}>恢复待写</button>
          : !article && ['writing','used'].includes(idea.status) ? <button className="gz-take" onClick={()=>onEdit(idea)}>关联文章</button>
          : <button className="gz-take is-go" onClick={()=>write(idea)}>{article?(['ready','published'].includes(article.status)?'查看成稿':'继续写作'):'开始写'}</button>}
      </div>
    </article>
  }
  return <section className="gz-library">
    <header><h2>话题库 <small>{filtered.length} / {ideas.length}</small></h2>
      <button className="gz-linkbtn" disabled={loading} onClick={()=>refresh(true)}>{loading?'读取中…':'更新热点'}</button>
      <button className="gz-btn is-small" onClick={()=>onEdit(null)}><Icon name="plus" size={14}/>记下选题</button>
    </header>
    <div className="gz-library-controls">
      <input type="search" placeholder="搜索题目、标签或关键词" aria-label="搜索话题库" value={query} onChange={e=>setQuery(e.target.value)}/>
      <div className="gz-library-switch">{[[false,'列表'],[true,'看板']].map(([value,label])=><button key={label} aria-pressed={board===value} onClick={()=>setBoard(value)}>{label}</button>)}</div>
    </div>
    <div className="gz-library-controls">
      {!board && <StageSelect all value={status} onChange={setStatus}/>}
      <select aria-label="分类标签" value={tags.includes(tag)?tag:''} onChange={e=>setTag(e.target.value)}>
        <option value="">全部标签</option>{tags.map(t=><option key={t}>{t}</option>)}
      </select>
      <select aria-label="选题排序" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="createdAt">最近收录</option><option value="score">推荐分数</option><option value="heat">热度优先</option>
      </select>
    </div>
    {board ? <div className="gz-kanban">
      {stages.map(([id,label])=>{
        const rows=filtered.filter(i=>i.status===id)
        return <section key={id} data-stage={id} data-drop={drop===id} onDragOver={e=>{
          if(!e.dataTransfer.types.includes('application/x-gzh-idea')) return
          e.preventDefault();setDrop(id)
        }} onDrop={e=>{
          e.preventDefault();setDrop(null)
          move(ideas.find(i=>i.id===e.dataTransfer.getData('application/x-gzh-idea')),id)
        }}>
          <h3>{label} <small>{rows.length}</small></h3>
          {rows.map(card)}
          {!rows.length && <p>拖动选题至此</p>}
        </section>
      })}
    </div>:filtered.length ? filtered.map(card) : <p className="gz-board-note">{ideas.length?'没有匹配的选题，请调整筛选条件。':'还没有选题，可以从榜单收录或手动添加。'}</p>}
    {detail && <IdeaDetails key={detail.id} idea={detail} event={match(detail)} data={data} article={articleFor(detail)}
      similar={similar.get(detail.id)} onClose={()=>setSelected(null)} onWrite={()=>write(detail)} update={update}
      onEdit={()=>onEdit(detail)} onMerge={other=>run({type:'idea.merge',id:detail.id,from:other.id},'合并选题')}/>}
  </section>
}

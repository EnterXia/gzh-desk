import { Publication } from './publication.jsx'
import { boardTopic } from '../shared/writing-topic.js'
import React from 'react'
import { loadBoard } from './desk.js'
import { Icon } from './ui.jsx'

const PAGE_SIZE = 10

export function Board({ visible=true, sources, ideas, onTake, onBegin, busy, id, setId, onLoading, onMatch }) {
  const [boards, setBoards] = React.useState(new Map())
  const [saving, setSaving] = React.useState('')
  const active = sources.find(row => row.id === id)
  const board = boards.get(id)
  const submitted=React.useRef(null)

  // 每个榜单独保存请求状态和页码，慢请求只更新自己的榜。
  const update = React.useCallback((key, patch) => {
    setBoards(current => new Map(current).set(key, patch.items ? patch : { ...current.get(key), ...patch }))
  }, [])
  const refresh = React.useCallback((query = '', force=false, local=false) => {
    if (!active?.searchable && board?.fetchedAt && !force && (local || query !== board.query)) {
      update(id, { query, page: 1 })
      return
    }
    update(id, { loading: true, error: '', query, ...(query !== board?.query && { items: [] }) })
    loadBoard(id, active?.searchable ? query : '', force).then(data => update(id, { ...data, query, page: query===board?.query && !force ? Math.min(board.page || 1, Math.ceil(data.items.length/PAGE_SIZE) || 1) : 1, loading: false }))
      .catch(error => update(id, { error: error.message, loading: false }))
  }, [id, update, board, active?.searchable])

  React.useEffect(() => {
    if (!visible || !id || board?.loading) return
    if (!board) { refresh(); return }
    if (board.error || board.preview) return
    const delay = board.stale ? 2500 : Math.max(1000, (board.expiresAt || Date.now()+300000)-Date.now())
    const timer = setTimeout(()=>refresh(board.query),delay)
    return ()=>clearTimeout(timer)
  }, [board, id, refresh, visible])

  React.useEffect(()=>{
    onLoading(visible && active && (!board || board.loading)
      ? (active.searchable && board?.query ? 'search' : 'board') : false)
  },[id,!!active,board?.loading,onLoading,visible])



  const { items: rows = [], page = 1, loading, error, fetchedAt, total } = board ?? {}
  const items = board?.query && !active.searchable
    ? rows.filter(row => [row.title, row.snippet].join(' ').toLowerCase().includes(board.query.toLowerCase()))
    : rows
  React.useEffect(()=>{
    if(!visible || submitted.current!==id) { submitted.current=null;return }
    if(!board || loading)return
    submitted.current=null
    onMatch?.(error?[]:[id],error?'读取失败':(active.searchable?'搜索':'筛选')+' · '+items.length+' 条',!!error)
  },[visible,id,board,onMatch])
  if (!active) return <div className="gz-radar gz-board-note">还没有启用的榜单，点「管理热源」选择要看的平台。</div>
  const pages = Math.ceil(items.length / PAGE_SIZE)
  const start = (page - 1) * PAGE_SIZE
  const save = async row => {
    setSaving(row.title)
    try {
      await onTake(boardTopic(row,active.name))
    } finally {
      setSaving('')
    }
  }

  return <>
    <section className="gz-radar gz-board" aria-label={active.name}>
      <div className="gz-brief-head">
        <div className="gz-brief-meta" role="status">
          <label className="gz-board-source">
            <b>{active.name}</b><Icon name="chevronDown" size={16}/>
            <select aria-label="选择榜单" value={id} onChange={event=>setId(event.target.value)}>
              {sources.map(source=><option key={source.id} value={source.id}>{source.name}</option>)}
            </select>
          </label>
          <span>{!board || loading ? '正在读取…' : board.preview ? '仅显示试抓样本' : fetchedAt
            ? `${!board.query && total > items.length ? '前' : '共'} ${items.length} 条 · ${new Date(fetchedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 更新`
            : ''}</span>
        </div>
        <button type="button" className="gz-btn is-small" disabled={!board || loading} onClick={() => refresh(board?.query,true)}>
          <Icon name="refresh" size={13} />{error ? '重试' : '刷新'}
        </button>
      </div>
      <form key={id} className="gz-dirs-kw" onSubmit={event => {
        event.preventDefault()
        if (!loading) {
          submitted.current=id
          refresh(event.currentTarget.elements.keyword.value.trim(),false,true)
        }
      }}>
        <label><Icon name="search" size={14} />
          <input name="keyword" type="search" maxLength={100} defaultValue={board?.query || ''}
            placeholder={active.searchable ? '输入关键词搜索 ' + active.name : '筛选本榜的标题和摘要'} aria-label="榜单关键词" />
        </label>
        <button className="gz-btn is-small" disabled={loading}>{active.searchable ? '原站搜索' : '筛选本榜'}</button>
        {board?.query && <button className="gz-linkbtn" type="button" disabled={loading}
          onClick={event => { event.currentTarget.form.elements.keyword.value = ''; refresh('') }}>清除</button>}
      </form>
      {board?.warning && <p className="gz-board-note">{board.warning}</p>}
      {board?.stale && !error && <p className="gz-board-note">正在后台更新，当前显示上次采集的结果。</p>}
      {board?.notice && <p className="gz-board-note gz-board-origin">{board.notice}</p>}
      {error && <p className="gz-board-note" role="alert">{error}{items.length ? '，当前显示上次的结果。' : ''}</p>}
      {board && !loading && !error && !items.length && <p className="gz-board-note">{board?.query ? '没有匹配的条目，试试其他关键词。' : '暂时没有可读的条目，换个榜单或稍后刷新。'}</p>}
      {items.slice(start, start + PAGE_SIZE).map((row, index) => {
        const saved = ideas.some(idea => idea.title === row.title)
        return (
          <div className="gz-board-row" key={row.rank ?? index}>
            <b data-rank={row.rank}>{row.rank ?? '·'}</b>
            <div className="gz-board-story">
              {/^https?:\/\//i.test(row.link)
                ? <a href={row.link} target="_blank" rel="noopener noreferrer">{row.title} <span aria-hidden="true">↗</span></a>
                : <span>{row.title}</span>}
              <div className="gz-board-stats">
                {row.heat && <span>{/^\d+$/.test(row.heat) ? '热度 '+Number(row.heat).toLocaleString('zh-CN') : row.heat}</span>}
                {row.rankChange != null && <span data-movement={Math.sign(row.rankChange)}>
                  {row.rankChange===0 ? '持平' : row.rankChange>0 ? '↑ '+row.rankChange+' 位' : '↓ '+Math.abs(row.rankChange)+' 位'}
                </span>}
                <Publication topic={row} hideUnknown/>
              </div>
            </div>
            <div className="gz-board-actions">
              <button type="button" className="gz-take" disabled={saved || !!saving} onClick={() => save(row)}
                title={saved ? '已收录' : '收进话题库'} aria-label={saved ? '已收录' : '收进话题库'}>
                <Icon name={saved ? 'check' : 'bookmark'} size={16}/>
                <span>{saved ? '已收录' : saving === row.title ? '收录中…' : '收录'}</span>
              </button>
              <button type="button" className="gz-take is-go" disabled={!!busy || !!saving} onClick={()=>onBegin(boardTopic(row,active.name))}>
                <Icon name="write" size={14}/>开始创作
              </button>
            </div>
          </div>
        )
      })}
      {pages > 1 && (
        <nav className="gz-board-pages" aria-label="榜单分页">
          <button type="button" className="gz-btn is-small" disabled={page === 1} onClick={() => update(id, { page: page - 1 })}>上一页</button>
          <span aria-live="polite">第 {page} / {pages} 页</span>
          <button type="button" className="gz-btn is-small" disabled={page === pages} onClick={() => update(id, { page: page + 1 })}>下一页</button>
        </nav>
      )}
    </section>
  </>
}

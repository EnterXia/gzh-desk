import { styleText } from '../shared/style-text.js'
// 文章库：所有稿子的状态、归属和最近动作。
import React from 'react'
import { wordCount } from '../shared/markdown.js'
import { createArticle, deleteArticle, openArticle, useDesk } from './desk.js'
import { Empty, Field, Icon, Modal, StatusPill, Confirm } from './ui.jsx'
import { formatDate, formatNumber, statusMeta } from './format.js'
import { toast } from './desk.js'

const STATUS_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'drafting', label: '写作中' },
  { id: 'review', label: '审校中' },
  { id: 'ready', label: '待发布' },
  { id: 'scheduled', label: '已排期' },
  { id: 'published', label: '已发布' },
]

function NewArticleDialog({ onClose }) {
  const { state } = useDesk()
  const [form, setForm] = React.useState({ title: '', column: '', dnaId: state?.activeDnaId || '', digest: '', status: 'drafting' })
  const [busy, setBusy] = React.useState(false)
  const update = key => event => setForm(row => ({ ...row, [key]: event.target.value }))
  const submit = async event => {
    event.preventDefault()
    if (!form.title.trim()) return
    setBusy(true)
    try {
      await createArticle({ ...form, title: form.title.trim(), status: form.status })
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="新建文章" subtitle="先给稿子一个工作标题，正文可以慢慢长。" onClose={onClose} width={540} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="submit" form="new-article" className="gz-btn is-primary" disabled={busy}>{busy ? '创建中…' : '创建并开始写'}</button>
      </>
    )}>
      <form id="new-article" className="gz-form" onSubmit={submit}>
        <Field label="工作标题">
          <input autoFocus value={form.title} onChange={update('title')} placeholder="不用想得太漂亮，能认出这篇稿子就行" maxLength={120} required />
        </Field>
        <div className="gz-form-grid">
          <Field label="栏目">
            <input value={form.column} onChange={update('column')} placeholder="观察 / 工具与方法" maxLength={40} />
          </Field>
          <Field label="风格档案">
            <select value={form.dnaId} onChange={update('dnaId')}>
              <option value="">不指定，使用当前风格档案</option>
              {state?.dnAs?.map(dna => <option key={dna.id} value={dna.id}>{styleText(dna.name)}</option>)}
            </select>
          </Field>
        </div>
        <Field label="摘要 / 文章承诺" hint="读者为什么要点开？一句话就够。">
          <textarea rows={2} value={form.digest} onChange={update('digest')} placeholder="例如：真正的变化不是 prompt 写得更好了，而是我终于知道自己该问什么。" maxLength={120} />
        </Field>
        <Field label="状态">
          <select value={form.status} onChange={update('status')}>
            <option value="drafting">写作中</option>
            <option value="draft">草稿</option>
            <option value="review">审校中</option>
            <option value="ready">待发布</option>
          </select>
        </Field>
      </form>
    </Modal>
  )
}

export function ArticlesPage() {
  const { state } = useDesk()
  const [filter, setFilter] = React.useState('all')
  const [query, setQuery] = React.useState('')
  const [dnaFilter, setDnaFilter] = React.useState('all')
  const [creating, setCreating] = React.useState(false)
  const [removing, setRemoving] = React.useState(null)
  const [sort, setSort] = React.useState('updated')

  const articles = state?.articles ?? []
  const dnAs = state?.dnAs ?? []
  const totalWords = articles.reduce((sum, row) => sum + wordCount(row.body), 0)
  const ready = articles.filter(row => row.status === 'ready').length
  const scheduled = articles.filter(row => row.status === 'scheduled').length
  const published = articles.filter(row => row.status === 'published').length
  const visible = [...articles]
    .filter(row => (filter === 'all' || row.status === filter)
      && (dnaFilter === 'all' || row.dnaId === dnaFilter)
      && (!query || `${row.title}${row.digest}${row.tags?.join('')}${row.column}`.toLowerCase().includes(query.toLowerCase())))
    .sort((a, b) => sort === 'words'
      ? wordCount(b.body) - wordCount(a.body)
      : new Date(b.updatedAt) - new Date(a.updatedAt))

  const remove = async () => {
    try {
      await deleteArticle(removing.id)
      setRemoving(null)
      toast('文章已删除，可用撤销找回')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  return (
    <div className="gz-page">
      <header className="gz-page-head">
        <div>
          <span className="gz-eyebrow">文章</span>
          <h1>稿子都在这里</h1>
          <p>从工作标题到发布，先把每一篇的状态说清楚。</p>
        </div>
        <button type="button" className="gz-btn is-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />新建文章</button>
      </header>

      <div className="gz-stat-strip">
        <div><span>全部稿件</span><b>{articles.length}</b><small>篇</small></div>
        <div><span>待发布</span><b>{ready}</b><small>篇已就绪</small></div>
        <div><span>已排期</span><b>{scheduled}</b><small>篇等待推送</small></div>
        <div><span>累计字数</span><b>{formatNumber(totalWords)}</b><small>约 {Math.max(1, Math.round(totalWords / 420))} 分钟阅读</small></div>
      </div>

      <section className="gz-panel">
        <div className="gz-toolbar">
          <div className="gz-tabs" role="tablist">
            {STATUS_FILTERS.map(row => (
              <button key={row.id} type="button" role="tab" aria-selected={filter === row.id} className={filter === row.id ? 'is-on' : ''} onClick={() => setFilter(row.id)}>
                {row.label}<em>{row.id === 'all' ? articles.length : articles.filter(article => article.status === row.id).length}</em>
              </button>
            ))}
          </div>
          <div className="gz-toolbar-right">
            <label className="gz-search">
              <Icon name="search" size={15} />
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索标题、摘要、标签" />
            </label>
            <select className="gz-select-compact" value={dnaFilter} onChange={event => setDnaFilter(event.target.value)} aria-label="按风格档案筛选">
              <option value="all">全部风格档案</option>
              {dnAs.map(dna => <option key={dna.id} value={dna.id}>{styleText(dna.name)}</option>)}
            </select>
            <select className="gz-select-compact" value={sort} onChange={event => setSort(event.target.value)} aria-label="排序">
              <option value="updated">最近更新</option>
              <option value="words">字数最多</option>
            </select>
          </div>
        </div>

        {visible.length ? (
          <div className="gz-table-wrap">
            <table className="gz-table">
              <thead>
                <tr>
                  <th className="gz-col-cover">封面</th>
                  <th>标题</th>
                  <th>状态</th>
                  <th>归属</th>
                  <th className="is-num">字数</th>
                  <th>更新</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {visible.map(article => {
                  const dna = dnAs.find(row => row.id === article.dnaId)
                  const words = wordCount(article.body)
                  const meta = statusMeta(article.status)
                  return (
                    <tr key={article.id} onClick={() => openArticle(article.id)} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter') openArticle(article.id) }}>
                      <td>
                        <span className={`gz-thumb tone-${meta.tone}`}>
                          {article.cover ? <img src={article.cover} alt="" /> : <b>{(article.title || '稿').slice(0, 1)}</b>}
                        </span>
                      </td>
                      <td className="gz-col-title">
                        <strong>{article.title || '未命名'}</strong>
                        <small>{article.digest || article.column || '还没有摘要'}</small>
                        {article.tags?.length ? <span className="gz-row-tags">{article.tags.slice(0, 3).map(tag => <em key={tag}>{tag}</em>)}</span> : null}
                      </td>
                      <td><StatusPill status={article.status} small /></td>
                      <td className="gz-col-dna"><span>{dna ? styleText(dna.name) : '未指定'}</span><small>{article.column || '未分栏目'}</small></td>
                      <td className="is-num">{words ? formatNumber(words) : '—'}</td>
                      <td className="gz-col-date">{formatDate(article.updatedAt)}</td>
                      <td>
                        <span className="gz-row-actions">
                          <button type="button" className="gz-linkbtn" onClick={event => { event.stopPropagation(); openArticle(article.id) }}>打开</button>
                          <button type="button" className="gz-linkbtn is-danger" onClick={event => { event.stopPropagation(); setRemoving(article) }}>删除</button>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="articles" title={query || filter !== 'all' ? '没有符合条件的文章' : '还没有文章'} text={query || filter !== 'all' ? '清掉筛选，或者换一个关键词。' : '从一个工作标题开始，先写完最丑的第一版。'} action={<button type="button" className="gz-btn is-primary" onClick={() => setCreating(true)}><Icon name="plus" size={15} />新建文章</button>} />
        )}
      </section>

      {creating ? <NewArticleDialog onClose={() => setCreating(false)} /> : null}
      {removing ? <Confirm title="删除这篇文章？" text={`《${removing.title}》会从文章库移除，撤销可以找回。`} confirmLabel="删除" onClose={() => setRemoving(null)} onConfirm={remove} /> : null}
    </div>
  )
}

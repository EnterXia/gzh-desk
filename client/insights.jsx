// 数据页：只呈现作者手动记录过的指标，不伪造打开率、完读率或平台数据。
import React from 'react'
import { dispatchOps, toast, useDesk } from './desk.js'
import { Empty, Field, Icon, Modal, StatusPill } from './ui.jsx'
import { formatDate, formatNumber, toDateInput } from './format.js'

const METRIC_FIELDS = [
  { key: 'reads', label: '阅读', hint: '公众号后台 · 阅读人数' },
  { key: 'likes', label: '点赞', hint: '文章底部的赞' },
  { key: 'wow', label: '在看', hint: '转发到「看一看」' },
  { key: 'shares', label: '转发', hint: '分享次数' },
  { key: 'follows', label: '涨粉', hint: '文章带来的关注' },
]

function hasMetrics(article) {
  return article.metrics && METRIC_FIELDS.some(field => Number(article.metrics[field.key]) > 0)
}

function metric(article, key) {
  return Number(article.metrics?.[key]) || 0
}

function interactionRate(article) {
  const reads = metric(article, 'reads')
  if (!reads) return 0
  return ((metric(article, 'likes') + metric(article, 'wow') + metric(article, 'shares')) / reads) * 100
}

function followRate(article) {
  const reads = metric(article, 'reads')
  if (!reads) return 0
  return (metric(article, 'follows') / reads) * 100
}

function Rate({ value }) {
  return <span className={`gz-rate ${value >= 5 ? 'is-good' : value >= 2 ? 'is-mid' : ''}`}>{value.toFixed(1)}%</span>
}

function RecordDialog({ article, onClose }) {
  const { state } = useDesk()
  const candidates = state.articles.filter(row => row.status === 'published' || hasMetrics(row))
  const [id, setId] = React.useState(article?.id ?? candidates[0]?.id ?? '')
  const chosen = state.articles.find(row => row.id === id)
  const [form, setForm] = React.useState(() => ({
    reads: chosen?.metrics?.reads ?? 0,
    likes: chosen?.metrics?.likes ?? 0,
    wow: chosen?.metrics?.wow ?? 0,
    shares: chosen?.metrics?.shares ?? 0,
    follows: chosen?.metrics?.follows ?? 0,
    date: chosen?.metrics?.date || toDateInput(new Date()),
  }))
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    if (!chosen) return
    setForm({
      reads: chosen.metrics?.reads ?? 0,
      likes: chosen.metrics?.likes ?? 0,
      wow: chosen.metrics?.wow ?? 0,
      shares: chosen.metrics?.shares ?? 0,
      follows: chosen.metrics?.follows ?? 0,
      date: chosen.metrics?.date || toDateInput(new Date()),
    })
  }, [id])

  const save = async () => {
    if (!chosen) return toast('先选择一篇已发布文章', 'error')
    setBusy(true)
    try {
      const metrics = {}
      for (const field of METRIC_FIELDS) metrics[field.key] = Math.max(0, Number(form[field.key]) || 0)
      metrics.date = form.date
      await dispatchOps([{ type: 'article.update', id: chosen.id, patch: { metrics } }], { label: '记录文章数据' })
      toast('数据已记录')
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title="记录一篇的数据" subtitle="从公众号后台抄过来即可。只保存在本地，用于复盘。" onClose={onClose} width={620} footer={(
      <>
        <span className="gz-modal-foot-note">单位：人数 / 次数</span>
        <button type="button" className="gz-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="gz-btn is-primary" onClick={save} disabled={busy || !chosen}>{busy ? '保存中…' : '保存'}</button>
      </>
    )}>
      <div className="gz-form">
        <Field label="文章">
          <select value={id} onChange={event => setId(event.target.value)}>
            {candidates.length ? candidates.map(row => <option key={row.id} value={row.id}>{row.title}</option>) : <option value="">还没有已发布文章</option>}
          </select>
        </Field>
        <div className="gz-form-grid is-three">
          {METRIC_FIELDS.map(field => (
            <Field key={field.key} label={field.label} hint={field.hint}>
              <input type="number" min="0" step="1" value={form[field.key]} onChange={event => setForm(row => ({ ...row, [field.key]: event.target.value }))} />
            </Field>
          ))}
        </div>
        <Field label="数据日期" hint="记录的是哪一天的后台数据。">
          <input type="date" value={form.date} onChange={event => setForm(row => ({ ...row, date: event.target.value }))} />
        </Field>
      </div>
    </Modal>
  )
}

function DownloadCsv({ rows }) {
  const download = () => {
    const head = ['标题', '栏目', '发布时间', '阅读', '点赞', '在看', '转发', '涨粉', '数据日期']
    const body = rows.map(article => [
      article.title,
      article.column || '',
      article.publishedAt ? formatDate(article.publishedAt, true) : '',
      metric(article, 'reads'),
      metric(article, 'likes'),
      metric(article, 'wow'),
      metric(article, 'shares'),
      metric(article, 'follows'),
      article.metrics?.date || '',
    ])
    const escape = value => `"${String(value).replace(/"/g, '""')}"`
    const csv = '\ufeff' + [head, ...body].map(row => row.map(escape).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `公众号数据-${toDateInput(new Date())}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }
  return <button type="button" className="gz-btn is-small" onClick={download} disabled={!rows.length}><Icon name="download" size={14} />导出 CSV</button>
}

export function InsightsPage() {
  const { state } = useDesk()
  const [recording, setRecording] = React.useState(null)
  const [tab, setTab] = React.useState('overview')
  const measured = state.articles.filter(hasMetrics).sort((a, b) => metric(b, 'reads') - metric(a, 'reads'))
  const published = state.articles.filter(article => article.status === 'published')
  const totals = METRIC_FIELDS.reduce((acc, field) => ({ ...acc, [field.key]: measured.reduce((sum, article) => sum + metric(article, field.key), 0) }), {})
  const avgReads = measured.length ? Math.round(totals.reads / measured.length) : 0
  const best = measured[0] ?? null

  const columns = React.useMemo(() => {
    const map = new Map()
    for (const article of measured) {
      const key = article.column || '未分栏目'
      const row = map.get(key) ?? { name: key, count: 0, reads: 0 }
      row.count += 1
      row.reads += metric(article, 'reads')
      map.set(key, row)
    }
    return [...map.values()].sort((a, b) => b.reads - a.reads)
  }, [measured])

  const maxReads = Math.max(1, ...measured.map(article => metric(article, 'reads')))
  const latest = [...measured].sort((a, b) => String(b.metrics?.date || '').localeCompare(String(a.metrics?.date || ''))).slice(0, 4)

  if (!measured.length) {
    return (
      <div className="gz-page">
        <header className="gz-page-head">
          <div><span className="gz-eyebrow">数据</span><h1>先记录，再复盘</h1><p>公众号没有开放数据接口。这里只整理你从后台手动记下来的数字，不猜、不补。</p></div>
          <button type="button" className="gz-btn is-primary" onClick={() => setRecording({})}><Icon name="plus" size={16} />记录第一篇数据</button>
        </header>
        <div className="gz-insights-empty">
          <div className="gz-insights-empty-copy">
            <span className="gz-seal">数</span>
            <h2>没有数据，也是一种信息。</h2>
            <p>与其用一套漂亮但虚构的增长率，不如先记录三五个真实数字：阅读、点赞、在看、转发、涨粉。有了这些，才知道下一篇文章该改什么。</p>
            <div className="gz-empty-metrics">
              {METRIC_FIELDS.map(field => <div key={field.key}><span>{field.label}</span><b>—</b><small>{field.hint}</small></div>)}
            </div>
            <button type="button" className="gz-btn is-primary" onClick={() => setRecording({})}><Icon name="plus" size={16} />记录数据</button>
            <p className="gz-hint">当前有 {published.length} 篇已发布文章。先把文章标成「已发布」，再回来记录。</p>
          </div>
          <div className="gz-panel">
            <h3>这个页面不会做什么</h3>
            <ul className="gz-dont-list">
              <li>不编造阅读量、打开率、完读率。</li>
              <li>不把「点赞」换算成「潜在客户」。</li>
              <li>不拿单篇爆款推导可复制的规律。</li>
              <li>不对没有数据的栏目做排名。</li>
            </ul>
            <p className="gz-hint">数据只写在本机；导出 CSV 后可以自己分析。</p>
          </div>
        </div>
        {recording ? <RecordDialog onClose={() => setRecording(null)} /> : null}
      </div>
    )
  }

  return (
    <div className="gz-page">
      <header className="gz-page-head">
        <div><span className="gz-eyebrow">数据</span><h1>用真实数字复盘</h1><p>覆盖 {measured.length} 篇 / 已发布 {published.length} 篇。数据来自手动记录，不包含平台推荐流。</p></div>
        <div className="gz-head-actions">
          <DownloadCsv rows={measured} />
          <button type="button" className="gz-btn is-primary" onClick={() => setRecording({})}><Icon name="plus" size={16} />记录数据</button>
        </div>
      </header>

      <div className="gz-insight-cards">
        <div className="is-lead">
          <span>总阅读</span><b>{formatNumber(totals.reads)}</b><small>{measured.length} 篇有记录的文章</small>
        </div>
        <div><span>平均阅读</span><b>{formatNumber(avgReads)}</b><small>每篇</small></div>
        <div><span>总点赞</span><b>{formatNumber(totals.likes)}</b><small>互动率 {((totals.likes + totals.wow + totals.shares) / Math.max(1, totals.reads) * 100).toFixed(1)}%</small></div>
        <div><span>总在看</span><b>{formatNumber(totals.wow)}</b><small>二次传播</small></div>
        <div><span>总涨粉</span><b>{formatNumber(totals.follows)}</b><small>关注转化 {(totals.follows / Math.max(1, totals.reads) * 100).toFixed(2)}%</small></div>
      </div>

      <div className="gz-insights-layout">
        <div className="gz-insights-main">
          <section className="gz-panel">
            <div className="gz-panel-head"><h2>单篇阅读</h2><span>按阅读量排序 · 取有记录的文章</span></div>
            <div className="gz-bar-chart">
              {measured.slice(0, 8).map(article => (
                <button key={article.id} type="button" className="gz-bar-row" onClick={() => setTab('overview')}>
                  <span className="gz-bar-label" title={article.title}>{article.title}</span>
                  <span className="gz-bar-track"><i style={{ width: `${Math.max(3, (metric(article, 'reads') / maxReads) * 100)}%` }} /></span>
                  <b>{formatNumber(metric(article, 'reads'))}</b>
                  <Rate value={interactionRate(article)} />
                </button>
              ))}
            </div>
            <div className="gz-chart-legend"><span><i className="is-reads" />阅读</span><span><i className="is-rate" />互动率</span><span className="gz-hint">点击标题可在写作台打开文章</span></div>
          </section>

          <section className="gz-panel">
            <div className="gz-panel-head">
              <h2>读者动作</h2>
              <span>每千次阅读里有多少人动手</span>
            </div>
            <div className="gz-funnel">
              {[
                { key: 'reads', label: '阅读', tone: 'ink' },
                { key: 'likes', label: '点赞', tone: 'blue' },
                { key: 'wow', label: '在看', tone: 'violet' },
                { key: 'shares', label: '转发', tone: 'amber' },
                { key: 'follows', label: '关注', tone: 'green' },
              ].map((row, index) => {
                // 点赞、在看、转发、关注是彼此独立的动作，不是逐层漏斗；统一按阅读算比率才可比
                const value = totals[row.key]
                const rate = totals.reads ? (value / totals.reads) * 100 : 0
                return (
                  <div key={row.key} className={`gz-funnel-row tone-${row.tone}`}>
                    <span>{row.label}</span>
                    <span className="gz-funnel-track"><i style={{ width: `${Math.max(2, (value / Math.max(1, totals.reads)) * 100)}%` }} /></span>
                    <b>{formatNumber(value)}</b>
                    <small>{index === 0 ? '基数' : `${rate.toFixed(rate < 1 ? 2 : 1)}%`}</small>
                  </div>
                )
              })}
            </div>
            <p className="gz-hint">比率 = 动作数 ÷ 阅读数。在看率和转发率决定能不能出圈，关注转化决定这篇文章有没有把读者留下。</p>
          </section>

          <section className="gz-panel">
            <div className="gz-panel-head"><h2>文章明细</h2><span>最近记录在前</span></div>
            <div className="gz-table-wrap">
              <table className="gz-table gz-metrics-table">
                <thead><tr><th>文章</th><th>阅读</th><th>点赞</th><th>在看</th><th>转发</th><th>涨粉</th><th>互动率</th><th>记录日</th></tr></thead>
                <tbody>
                  {[...measured].sort((a, b) => String(b.metrics?.date || '').localeCompare(String(a.metrics?.date || ''))).map(article => (
                    <tr key={article.id}>
                      <td><b>{article.title}</b><small>{article.column || '未分栏目'}</small></td>
                      <td>{formatNumber(metric(article, 'reads'))}</td>
                      <td>{formatNumber(metric(article, 'likes'))}</td>
                      <td>{formatNumber(metric(article, 'wow'))}</td>
                      <td>{formatNumber(metric(article, 'shares'))}</td>
                      <td>{formatNumber(metric(article, 'follows'))}</td>
                      <td><Rate value={interactionRate(article)} /></td>
                      <td className="gz-muted">{article.metrics?.date || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="gz-insights-side">
          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>本期结论</h2><span>自动观察</span></div>
            <div className="gz-findings">
              <div><span className="gz-finding-no">01</span><p>阅读最高的是《{best?.title}》，{formatNumber(metric(best, 'reads'))} 阅读。先看它解决了谁的什么问题，再谈复制。</p></div>
              <div><span className="gz-finding-no">02</span><p>互动率最高的是《{[...measured].sort((a, b) => interactionRate(b) - interactionRate(a))[0]?.title}》。高互动不等于高传播，但通常说明读者有话想说。</p></div>
              <div><span className="gz-finding-no">03</span><p>关注转化率 {((totals.follows / Math.max(1, totals.reads)) * 100).toFixed(2)}%。如果低于 0.5%，优先检查文末是否有清晰的「为什么关注」。</p></div>
              {measured.length < 3 ? <div className="is-note"><Icon name="info" size={14} /><p>目前只有 {measured.length} 篇记录，结论只够当线索，不够当规律。</p></div> : null}
            </div>
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>栏目表现</h2><span>{columns.length} 个栏目</span></div>
            <div className="gz-column-stats">
              {columns.map(row => (
                <div key={row.name}>
                  <span>{row.name}</span>
                  <b>{formatNumber(Math.round(row.reads / row.count))}</b>
                  <small>{row.count} 篇 · 平均阅读</small>
                </div>
              ))}
            </div>
            <p className="gz-hint">样本小的时候，栏目差异很可能只是选题差异。</p>
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>最近记录</h2><button type="button" className="gz-linkbtn" onClick={() => setRecording({})}>补记</button></div>
            <div className="gz-recent-metrics">
              {latest.map(article => (
                <button key={article.id} type="button" className="gz-recent-row" onClick={() => setRecording({ id: article.id })}>
                  <span>{article.metrics?.date || '未填日期'}</span>
                  <b>{article.title}</b>
                  <small>{formatNumber(metric(article, 'reads'))} 阅读</small>
                </button>
              ))}
            </div>
            <p className="gz-hint">数据不会自动同步。每次从后台抄完，顺手记录即可。</p>
          </div>
        </aside>
      </div>

      {recording ? <RecordDialog article={recording.id ? state.articles.find(row => row.id === recording.id) : null} onClose={() => setRecording(null)} /> : null}
    </div>
  )
}

// 排期页：把「哪天发什么」放回日历上。只做本地排期，发布动作仍由作者完成。
import React from 'react'
import { dispatchOps, openArticle, toast, useDesk } from './desk.js'
import { Empty, Field, Icon, Modal, StatusPill } from './ui.jsx'
import { formatDate, monthMatrix, toDateInput, toDateTimeInput } from './format.js'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']

function localKey(date) {
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function sameDay(a, b) {
  return a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function timeOf(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function eventDate(article) {
  if (article.status === 'scheduled' && article.scheduledAt) return article.scheduledAt
  if (article.status === 'published' && article.publishedAt) return article.publishedAt
  return null
}

function nextPublishSlot(value) {
  const d = value ? new Date(value) : new Date()
  if (Number.isNaN(d.getTime())) return new Date()
  d.setHours(20, 0, 0, 0)
  if (d.getTime() > Date.now()) return d
  const next = new Date()
  next.setHours(20, 0, 0, 0)
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1)
  return next
}

function startOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const shift = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - shift)
  return d
}

function ScheduleDialog({ articleId, initialDate, onClose }) {
  const { state } = useDesk()
  const candidates = state.articles.filter(row => row.status !== 'published')
  const initial = candidates.find(row => row.id === articleId) ?? candidates.find(row => row.status === 'ready' || row.status === 'review') ?? candidates[0] ?? null
  const [id, setId] = React.useState(initial?.id ?? '')
  const chosen = candidates.find(row => row.id === id)
  const [when, setWhen] = React.useState(toDateTimeInput(chosen?.scheduledAt || nextPublishSlot(initialDate)))
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    if (!chosen) return
    const next = chosen.scheduledAt ? new Date(chosen.scheduledAt) : nextPublishSlot()
    setWhen(toDateTimeInput(next))
  }, [id])

  const schedule = async () => {
    if (!chosen) return toast('先选一篇文章', 'error')
    if (!when) return toast('选一个发布时间', 'error')
    setBusy(true)
    try {
      await dispatchOps([{ type: 'article.schedule', id: chosen.id, at: new Date(when).toISOString() }], { label: '安排发布' })
      toast(`《${chosen.title}》已排期`)
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  const unschedule = async () => {
    if (!chosen) return
    setBusy(true)
    try {
      await dispatchOps([{ type: 'article.unschedule', id: chosen.id }], { label: '取消排期' })
      toast('已取消排期，文章回到待发布')
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title={chosen?.status === 'scheduled' ? '调整排期' : '安排发布'} subtitle="给文章一个具体的时间。到点后，工作台会把它标成待发。" onClose={onClose} width={540} footer={(
      <>
        {chosen?.status === 'scheduled' ? <button type="button" className="gz-btn" onClick={unschedule} disabled={busy}>取消排期</button> : null}
        <span className="gz-modal-foot-note" />
        <button type="button" className="gz-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="gz-btn is-primary" onClick={schedule} disabled={busy || !chosen}>{busy ? '保存中…' : '确认排期'}</button>
      </>
    )}>
      <div className="gz-form">
        <Field label="文章">
          <select value={id} onChange={event => setId(event.target.value)}>
            {candidates.length ? candidates.map(row => <option key={row.id} value={row.id}>{row.title} · {row.status === 'scheduled' ? '已排期' : row.status === 'ready' ? '待发布' : '草稿'}</option>) : <option value="">还没有可排期的文章</option>}
          </select>
        </Field>
        <div className="gz-form-grid">
          <Field label="发布时间" hint="北京时间；公众号发布后无法在这里改动。">
            <input type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
          </Field>
          <Field label="节奏提示" hint="20:00–22:00 是公众号阅读的高峰，但不是绝对规律。">
            <div className="gz-schedule-hint">
              <Icon name="clock" size={15} />
              <span>{chosen?.scheduledAt ? `现在是 ${formatDate(chosen.scheduledAt, true)}` : '建议提前 1–2 天排好，留出审校时间。'}</span>
            </div>
          </Field>
        </div>
      </div>
    </Modal>
  )
}

function Calendar({ cursor, onShift, onToday, onPickDay, onOpenArticle }) {
  const { state } = useDesk()
  const cells = monthMatrix(cursor.getFullYear(), cursor.getMonth())
  const today = new Date()
  const [picked, setPicked] = React.useState(null)

  const events = React.useMemo(() => {
    const map = new Map()
    for (const article of state.articles) {
      const iso = eventDate(article)
      if (!iso) continue
      const key = localKey(iso)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(article)
    }
    for (const list of map.values()) list.sort((a, b) => new Date(eventDate(a)) - new Date(eventDate(b)))
    return map
  }, [state.articles])

  return (
    <div className="gz-calendar-wrap">
      <div className="gz-calendar-head">
        <div>
          <span className="gz-eyebrow">发布日历</span>
          <h2>{cursor.getFullYear()} 年 {MONTHS[cursor.getMonth()]}</h2>
        </div>
        <div className="gz-calendar-actions">
          <button type="button" className="gz-btn is-small" onClick={onToday}>回到本月</button>
          <button type="button" className="gz-iconbtn" aria-label="上个月" onClick={() => onShift(-1)}><Icon name="chevronLeft" size={16} /></button>
          <button type="button" className="gz-iconbtn" aria-label="下个月" onClick={() => onShift(1)}><Icon name="chevronRight" size={16} /></button>
        </div>
      </div>
      <div className="gz-calendar">
        {WEEKDAYS.map((day, index) => <div key={day} className={`gz-calendar-week ${index > 4 ? 'is-weekend' : ''}`}>{day}</div>)}
        {cells.map((date, index) => {
          if (!date) return <div key={`empty-${index}`} className="gz-calendar-day is-empty" />
          const key = localKey(date)
          const list = events.get(key) ?? []
          const isToday = sameDay(date, today)
          const weekend = index % 7 > 4
          return (
            <div
              key={key}
              className={`gz-calendar-day ${isToday ? 'is-today' : ''} ${weekend ? 'is-weekend' : ''} ${picked === key ? 'is-picked' : ''}`}
              onClick={() => { setPicked(key); onPickDay(date) }}
            >
              <div className="gz-calendar-date"><span>{date.getDate()}</span>{isToday ? <em>今天</em> : null}</div>
              <div className="gz-calendar-events">
                {list.slice(0, 3).map(article => (
                  <button
                    key={article.id}
                    type="button"
                    className={`gz-calendar-event tone-${article.status === 'published' ? 'ink' : article.status === 'scheduled' ? 'green' : 'blue'}`}
                    title={`${article.title} · ${formatDate(eventDate(article), true)}`}
                    onClick={event => { event.stopPropagation(); onOpenArticle(article.id) }}
                  >
                    <i />
                    <span>{article.status === 'published' ? '已发' : timeOf(eventDate(article))}</span>
                    <b>{article.title}</b>
                  </button>
                ))}
                {list.length > 3 ? <span className="gz-calendar-more">还有 {list.length - 3} 篇</span> : null}
              </div>
            </div>
          )
        })}
      </div>
      <div className="gz-calendar-legend">
        <span><i className="tone-blue" />待发布</span>
        <span><i className="tone-green" />已排期</span>
        <span><i className="tone-ink" />已发布</span>
        <span className="gz-calendar-tip">点击空白日期安排文章</span>
      </div>
      {picked ? null : null}
    </div>
  )
}

export function SchedulePage() {
  const { state } = useDesk()
  const now = new Date()
  const [cursor, setCursor] = React.useState(new Date(now.getFullYear(), now.getMonth(), 1))
  const [dialog, setDialog] = React.useState(null)

  const events = React.useMemo(() => state.articles
    .map(article => ({ article, iso: eventDate(article) }))
    .filter(row => row.iso)
    .sort((a, b) => new Date(a.iso) - new Date(b.iso)), [state.articles])

  const monthEvents = events.filter(row => {
    const d = new Date(row.iso)
    return d.getFullYear() === cursor.getFullYear() && d.getMonth() === cursor.getMonth()
  })
  const monthScheduled = monthEvents.filter(row => row.article.status === 'scheduled')
  const monthPublished = monthEvents.filter(row => row.article.status === 'published')

  const weekStart = startOfWeek(now)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 7)
  const weekCount = events.filter(row => {
    const d = new Date(row.iso)
    return d >= weekStart && d < weekEnd
  })

  const upcoming = events
    .filter(row => row.article.status === 'scheduled' && new Date(row.iso) >= new Date(now.getFullYear(), now.getMonth(), now.getDate()))
    .slice(0, 5)

  const backlog = state.articles
    .filter(row => row.status !== 'published' && row.status !== 'scheduled')
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, 5)

  const shift = delta => setCursor(date => new Date(date.getFullYear(), date.getMonth() + delta, 1))

  return (
    <div className="gz-page">
      <header className="gz-page-head">
        <div>
          <span className="gz-eyebrow">排期</span>
          <h1>把发布放回日历</h1>
          <p>不追求日更，只让每一篇都有一个确定的出口。排期是承诺，不是 KPI。</p>
        </div>
        <button type="button" className="gz-btn is-primary" onClick={() => setDialog({ initialDate: new Date() })}><Icon name="calendarPlus" size={16} />安排发布</button>
      </header>

      <div className="gz-schedule-stats">
        <div><span>本月已排</span><b>{monthScheduled.length}</b><small>篇</small></div>
        <div><span>本月已发</span><b>{monthPublished.length}</b><small>篇</small></div>
        <div><span>本周节奏</span><b>{weekCount.length}</b><small>个发布日</small></div>
        <div><span>待安排</span><b>{state.articles.filter(row => row.status !== 'published' && row.status !== 'scheduled').length}</b><small>篇</small></div>
      </div>

      <div className="gz-schedule-layout">
        <Calendar
          cursor={cursor}
          onShift={shift}
          onToday={() => setCursor(new Date(now.getFullYear(), now.getMonth(), 1))}
          onPickDay={date => setDialog({ initialDate: date })}
          onOpenArticle={openArticle}
        />

        <aside className="gz-schedule-side">
          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>接下来</h2><span>{upcoming.length} 个排期</span></div>
            {upcoming.length ? (
              <div className="gz-upcoming">
                {upcoming.map(row => (
                  <button key={row.article.id} type="button" className="gz-upcoming-row" onClick={() => openArticle(row.article.id)}>
                    <span className="gz-upcoming-date"><b>{new Date(row.iso).getDate()}</b><small>{new Date(row.iso).getMonth() + 1} 月</small></span>
                    <span className="gz-upcoming-text"><b>{row.article.title}</b><small>{timeOf(row.iso)} · {row.article.column || '未分栏目'}</small></span>
                    <Icon name="chevronRight" size={14} />
                  </button>
                ))}
              </div>
            ) : <Empty icon="calendarPlus" title="还没有排期" text="从「待安排」里挑一篇，给它一个发布时间。" />}
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>待安排</h2><span>{backlog.length} 篇</span></div>
            {backlog.length ? (
              <div className="gz-backlog">
                {backlog.map(article => (
                  <div key={article.id} className="gz-backlog-row">
                    <button type="button" className="gz-backlog-main" onClick={() => openArticle(article.id)}>
                      <b>{article.title}</b>
                      <small><StatusPill status={article.status} small /> {article.column || '未分栏目'}</small>
                    </button>
                    <button type="button" className="gz-linkbtn" onClick={() => setDialog({ articleId: article.id, initialDate: new Date() })}>安排</button>
                  </div>
                ))}
              </div>
            ) : <p className="gz-hint">手头没有等待排期的文章。可以先从选题里挑一个。</p>}
            {backlog.length ? <p className="gz-hint">写作中的稿也可以先占一个发布位；到日子前没过审校，就挪走它。</p> : null}
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>排期原则</h2><span>编辑判断</span></div>
            <ol className="gz-editor-list">
              <li><b>一篇只解决一个问题。</b>排期表不是内容清单，是读者的时间预算。</li>
              <li><b>给审校留出一天。</b>当天写、当天发的稿子，通常会把判断力花在错别字上。</li>
              <li><b>别把日历填满。</b>每周留一个空位，给真正重要的突发选题。</li>
            </ol>
          </div>
        </aside>
      </div>

      {dialog ? <ScheduleDialog articleId={dialog.articleId} initialDate={dialog.initialDate} onClose={() => setDialog(null)} /> : null}
    </div>
  )
}

// 选题页：每天从热搜里挑一轮，挑出来的题带着「为什么现在值得写」。
import React from 'react'
import { dispatchOps, loadSettings, openArticle, radarLatest, runDiscovery, saveSettings, setDesk, toast, useDesk } from './desk.js'
import { Empty, Field, Heat, Icon, Modal, StatusPill } from './ui.jsx'
import { Board } from './board.jsx'
import { resolveSources } from '../src/sources.js'
import { SourcePicker } from './sources.jsx'
import { formatDate } from './format.js'
import { DIRECTIONS, directionOf, normalizeDirection } from '../src/directions.js'

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'open', label: '待写' },
  { id: 'writing', label: '写作中' },
  { id: 'used', label: '已用' },
]

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const isToday = iso => {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
}

const clockOf = iso => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function todayEyebrow() {
  const now = new Date()
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 ${WEEK[now.getDay()]}`
}

/** 一圈一圈的雷达：外环、中环、扫描扇面、两个忽明忽暗的亮点，中间是真实的秒数。 */
function Dial({ state = 'idle', seconds = 0 }) {
  return (
    <div className={`gz-dial is-${state}`} aria-hidden="true">
      <span className="gz-dial-face" />
      <span className="gz-dial-ring" />
      <span className="gz-dial-sweep" />
      <span className="gz-dial-blip" style={{ '--gz-angle': '38deg' }} />
      <span className="gz-dial-blip is-second" style={{ '--gz-angle': '196deg' }} />
      <b className="gz-dial-core">{seconds ? `${seconds}s` : '—'}</b>
    </div>
  )
}

/**
 * 一边扫一边读。三个阶段各自是真实的：先抓榜（每个榜给一行，抓到了写条数），
 * 再联网检索，最后模型挑角度。不画假进度条，秒数是真的。
 */
function ScanStage({ scan }) {
  const phase = scan.phase === 'sources' ? 'sources' : scan.phase === 'thinking' ? 'thinking' : 'searching'
  const banks = scan.banks ?? []
  const label = phase === 'sources'
    ? '正在抓今天的热榜'
    : phase === 'thinking'
      ? '读到了材料，正在挑角度'
      : '在看热榜上今天在聊什么'
  const note = phase === 'sources'
    ? `逐个榜去抓，先到先用。抓到 ${banks.filter(row => row.ok).length} / ${banks.length || '—'} 个。`
    : phase === 'thinking'
      ? (scan.sourceCount ? `读了 ${scan.sourceCount} 条材料。` : '这一轮没检索到材料。') + '扫完给你几条候选，收不收由你点。'
      : '几条检索同时跑，命中哪条算哪条。'
  const rows = phase === 'sources' && banks.length
    ? banks.map(row => ({ key: row.id, text: row.name, done: row.ok, count: row.count }))
    : (scan.queries ?? []).map(query => ({ key: query, text: query, done: phase !== 'searching' }))
  return (
    <div className="gz-scan">
      <Dial state={phase === 'thinking' ? 'thinking' : 'searching'} seconds={scan.seconds} />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">{label}</p>
        <ul className="gz-scan-queries">
          {rows.map(row => (
            <li key={row.key} className={row.done ? 'is-done' : ''}>
              <i />
              {row.text}
              {typeof row.count === 'number' && row.count ? <em className="gz-scan-tally">{row.count} 条</em> : null}
            </li>
          ))}
          {!rows.length ? <li><i />正在准备检索词</li> : null}
        </ul>
        <p className="gz-scan-note">{note}</p>
      </div>
    </div>
  )
}

function ReadyStage({ result, direction, taken, busy, onOpen, onBegin, onScan, onTakeAll }) {
  const rows = result.topics ?? []
  const left = rows.filter(row => !taken.has(row.title)).length
  const banks = (result.hotlist?.reports ?? []).filter(row => row.ok && row.count)
  const meta = [
    clockOf(result.generatedAt) ? `扫于 ${clockOf(result.generatedAt)}` : '',
    banks.length ? `${banks.map(row => row.name).slice(0, 3).join('、')} ${result.hotlist.count} 条` : '',
    result.web?.used ? `参考 ${result.web.sources.length} 条材料` : '未联网，凭模型已有知识',
    result.dropped ? `去重 ${result.dropped} 条` : '',
    result.partial ? '输出被截断，只留了完整的几条' : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="gz-brief">
      <div className="gz-brief-head">
        <div className="gz-brief-meta">
          <b>今天 {rows.length} 条</b>
          <span>{direction.label} · {meta}</span>
        </div>
        <div className="gz-brief-actions">
          <button type="button" className="gz-btn is-small" onClick={onScan}><Icon name="refresh" size={14} />重扫</button>
          {left ? <button type="button" className="gz-btn is-small" onClick={onTakeAll}>先收进选题池</button> : null}
        </div>
      </div>
      <div className="gz-picks">
        {rows.map(row => {
          const takenNow = taken.has(row.title)
          const busyNow = busy === row.title
          return (
            <article className={`gz-pick${takenNow ? ' is-taken' : ''}`} key={row.title}>
              {/* 整块可点：点题就是看完整判断，不让人为了看理由先点进一个按钮 */}
              <div
                className="gz-pick-body"
                role="button"
                tabIndex={0}
                aria-label={`看「${row.title}」的完整判断`}
                onClick={() => onOpen(row)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpen(row)
                  }
                }}
              >
                <div className="gz-pick-top">
                  {row.hot ? <span className="gz-pick-hot">{row.hot}</span> : <span className="gz-pick-hot is-quiet">{direction.label}</span>}
                  <Heat value={row.heat} readOnly />
                </div>
                <h3>{row.title}</h3>
                {row.why ? <p className="gz-pick-why">{row.why}</p> : null}
              </div>
              <div className="gz-pick-foot">
                <span className="gz-pick-who">{row.audience || `写给 ${direction.label} 的读者`}</span>
                {takenNow ? (
                  <span className="gz-take is-done"><Icon name="check" size={13} />已在池里</span>
                ) : (
                  <button type="button" className="gz-take is-go" onClick={() => onBegin(row)} disabled={busyNow}>
                    {busyNow ? '建稿中…' : <>开始创作<Icon name="write" size={12} /></>}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

/**
 * 卡片的详情：把一条候选的全部判断摊开——为什么现在写、准备怎么写、写给谁。
 * 点「开始创作」就直接进稿纸，不再绕回选题池。
 */
function PickDetail({ row, direction, busy, onClose, onBegin, onCollect }) {
  const fields = [
    { key: 'why', label: '为什么现在值得写', value: row.why },
    { key: 'angle', label: '准备怎么写', value: row.angle },
    { key: 'audience', label: '写给谁', value: row.audience || `写给 ${direction.label} 的读者` },
  ].filter(item => item.value)
  return (
    <Modal
      title={row.hot ? `#${row.hot}` : direction.label}
      subtitle={`${direction.label} · 热度 ${row.heat}/5${row.source ? ` · 来自 ${row.source}` : ''}`}
      onClose={onClose}
      width={580}
      footer={(
        <>
          <button type="button" className="gz-linkbtn" onClick={() => onCollect(row)} disabled={busy}>先收进选题池</button>
          <button type="button" className="gz-btn is-primary" onClick={() => onBegin(row)} disabled={busy}>
            <Icon name="write" size={14} />{busy ? '建稿中…' : '开始创作'}
          </button>
        </>
      )}
    >
      <div className="gz-detail">
        <h3 className="gz-detail-title">{row.title}</h3>
        {fields.map(item => (
          <div className="gz-detail-field" key={item.key}>
            <span>{item.label}</span>
            <p>{item.value}</p>
          </div>
        ))}
        {row.keywords?.length ? (
          <div className="gz-detail-tags">
            {row.keywords.map(word => <em key={word}>{word}</em>)}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

/** 还没扫 / 扫空了 / 正在问今天扫过没有，三种都走这一屏，文案不撒谎。 */
function IdleStage({ direction, onScan, customEmpty, scanning, tried }) {
  const title = scanning ? '看看今天扫过没有' : tried ? '这一轮没挑出题' : '今天还没扫'
  const note = scanning
    ? '读到上一次的结果就接着用，不会重复花钱。'
    : customEmpty
      ? '自定义方向还没填关注词，现在扫的还是综合热榜。'
      : tried
        ? '热榜里没有你能写的角度也算正常。换个方向，或者自己记一条。'
        : `${direction.hint}。先看一圈今天的三个热榜，再挑出你能写的题。`
  return (
    <div className="gz-scan is-idle">
      <Dial />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">{title}</p>
        <p className="gz-scan-note">{note}</p>
        <button type="button" className="gz-btn is-primary" onClick={onScan} disabled={scanning}>
          <Icon name="target" size={15} />{scanning ? '稍等一下……' : tried ? '再扫一轮' : '扫一轮今日热搜'}
        </button>
      </div>
    </div>
  )
}

function ErrorStage({ message, onScan }) {
  return (
    <div className="gz-scan is-error">
      <Dial state="idle" />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">这一轮没扫成</p>
        <p className="gz-scan-error"><Icon name="alert" size={14} />{message}</p>
        <p className="gz-scan-note">多半是「热点与选题」的模型没配好，或者联网检索停用了。改完再扫。</p>
        <button type="button" className="gz-btn" onClick={onScan}><Icon name="refresh" size={14} />再试一次</button>
      </div>
    </div>
  )
}

/** 一轮发现的候选：点「开始创作」直接建稿，点「先收进选题池」就先存着。 */
function acceptIdea(row) {
  return {
    type: 'idea.add',
    idea: {
      title: row.title,
      hot: row.hot,
      angle: row.angle,
      audience: row.audience,
      keywords: row.keywords,
      heat: row.heat,
      source: row.source || '热搜',
      why: row.why,
    },
  }
}

function IdeaDialog({ idea, onClose }) {
  const [form, setForm] = React.useState(() => ({
    title: idea?.title ?? '',
    hot: idea?.hot ?? '',
    angle: idea?.angle ?? '',
    audience: idea?.audience ?? '',
    keywords: (idea?.keywords ?? []).join('、'),
    heat: idea?.heat ?? 3,
    source: idea?.source ?? '',
  }))
  const [busy, setBusy] = React.useState(false)
  const update = key => event => setForm(row => ({ ...row, [key]: event.target.value }))
  const submit = async event => {
    event.preventDefault()
    if (!form.title.trim()) return
    setBusy(true)
    try {
      const payload = {
        title: form.title.trim(),
        hot: form.hot.trim(),
        angle: form.angle.trim(),
        audience: form.audience.trim(),
        keywords: form.keywords.split(/[、,，\s]+/).map(word => word.trim()).filter(Boolean),
        heat: Number(form.heat) || 3,
        source: form.source.trim(),
      }
      if (idea) await dispatchOps([{ type: 'idea.update', id: idea.id, patch: payload }], { label: '修改选题' })
      else await dispatchOps([{ type: 'idea.add', idea: payload }], { label: '记下选题' })
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title={idea ? '编辑选题' : '记下一个选题'} subtitle="先把判断写下来，标题可以之后再改。" onClose={onClose} width={560} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="submit" form="idea-form" className="gz-btn is-primary" disabled={busy}>{busy ? '保存中…' : '保存选题'}</button>
      </>
    )}>
      <form id="idea-form" className="gz-form" onSubmit={submit}>
        <Field label="题目 / 一句话">
          <input autoFocus value={form.title} onChange={update('title')} placeholder="例如：为什么收藏夹越满，越不敢开始写" maxLength={120} required />
        </Field>
        <Field label="切入角度" hint="这句话在反驳什么？你打算从哪个具体场景切进去？">
          <textarea rows={3} value={form.angle} onChange={update('angle')} placeholder="不要写「聊聊 XX」，写清楚你的判断和例子。" maxLength={240} />
        </Field>
        <div className="gz-form-grid">
          <Field label="挂靠的热搜" hint="一条热搜词或榜单条目，留空也行。">
            <input value={form.hot} onChange={update('hot')} placeholder="早八人 / 供暖第一天" maxLength={24} />
          </Field>
          <Field label="写给谁">
            <input value={form.audience} onChange={update('audience')} placeholder="内容新手 / 独立开发者" maxLength={80} />
          </Field>
        </div>
        <div className="gz-form-grid">
          <Field label="来源">
            <input value={form.source} onChange={update('source')} placeholder="读者留言 / 自己的笔记" maxLength={40} />
          </Field>
          <Field label="关键词" hint="用顿号或逗号分开，最多 6 个。">
            <input value={form.keywords} onChange={update('keywords')} placeholder="收藏、行动、第一次发布" />
          </Field>
        </div>
        <Field label="热度" hint="1 = 随手记下，5 = 现在就写。">
          <Heat value={Number(form.heat)} onChange={value => setForm(row => ({ ...row, heat: value }))} />
        </Field>
      </form>
    </Modal>
  )
}

function IdeaRow({ idea, onEdit, onDelete, onWrite }) {
  return (
    <article className="gz-idea-row">
      <div className="gz-idea-main">
        <div className="gz-idea-top">
          <span className="gz-idea-heat" title={`热度 ${idea.heat}/5`}>
            <Heat value={idea.heat} readOnly />
            <span>{idea.heat}</span>
          </span>
          <h3>{idea.title}</h3>
          {idea.hot ? <span className="gz-idea-hot">{idea.hot}</span> : null}
          <StatusPill status={idea.status} small />
        </div>
        {idea.why ? <p className="gz-idea-why"><Icon name="target" size={13} />{idea.why}</p> : null}
        <div className="gz-idea-foot">
          <div className="gz-idea-meta">
            {idea.audience ? <span><Icon name="user" size={13} />{idea.audience}</span> : null}
            {idea.keywords?.length ? <span className="gz-idea-tags">{idea.keywords.map(word => <em key={word}>{word}</em>)}</span> : null}
            <span>{idea.source || '未记来源'}</span>
            <span>{formatDate(idea.createdAt)}</span>
          </div>
          <div className="gz-idea-actions">
            {idea.status !== 'used' ? <button type="button" className="gz-btn is-small" onClick={onWrite}><Icon name="write" size={14} />开始写</button> : null}
            <button type="button" className="gz-linkbtn" onClick={onEdit}>编辑</button>
            <button type="button" className="gz-linkbtn is-danger" onClick={onDelete}>删除</button>
          </div>
        </div>
      </div>
    </article>
  )
}

export function IdeasPage() {
  const { state, settings, pendingNewIdea: pending } = useDesk()
  const [filter, setFilter] = React.useState('all')
  const [query, setQuery] = React.useState('')
  const [dialog, setDialog] = React.useState(null)
  const [confirm, setConfirm] = React.useState(null)
  const [dir, setDir] = React.useState(() => normalizeDirection(settings?.discovery?.direction))
  const [result, setResult] = React.useState(null)
  const [scan, setScan] = React.useState(null)
  const [taken, setTaken] = React.useState(() => new Set())
  // 点开的候选详情；busy 是正在建稿的那一条的标题
  const [detail, setDetail] = React.useState(null)
  const [busy, setBusy] = React.useState('')
  const [overview, setOverview] = React.useState([])
  const [probing, setProbing] = React.useState(true)
  const [browse, setBrowse] = React.useState(false)
  const sources = resolveSources(settings?.discovery?.sources)
  const [srcOpen, setSrcOpen] = React.useState(false)
  // 热源在弹窗里改，点「保存」才落盘：不然改个源名每敲一个字都在存设置。
  const [srcDraft, setSrcDraft] = React.useState(null)
  const [srcBusy, setSrcBusy] = React.useState(false)
  const tried = React.useRef(new Set())
  const alive = React.useRef(true)
  // 每轮扫描一个号：连点两下方向时，先起的那轮收尾不能把后起的那轮界面抹掉。
  const seq = React.useRef(0)

  const ideas = state?.ideas ?? []
  const direction = directionOf(dir)
  const visible = ideas.filter(row => (filter === 'all' || row.status === filter) && (!query || `${row.title}${row.hot ?? ''}${row.angle}${row.keywords?.join('')}`.toLowerCase().includes(query.toLowerCase())))

  React.useEffect(() => () => { alive.current = false }, [])

  // 指令台（⌘K）里点了「记下一个选题」，到这里把输入框打开。
  React.useEffect(() => {
    if (!pending) return
    setDialog({ idea: null })
    setDesk({ pendingNewIdea: false })
  }, [pending])

  // 设置可能比这个页面晚到：拿到就以它保存的方向为准。
  React.useEffect(() => {
    if (settings?.discovery?.direction) setDir(normalizeDirection(settings.discovery.direction))
  }, [settings?.discovery?.direction])

  React.useEffect(() => {
    if (settings) return
    loadSettings().catch(() => {})
  }, [settings])

  /** 把一轮扫描期间的阶段、秒数、检索词摊开：页面靠它转圈。 */
  const watch = React.useCallback(async target => {
    const token = ++seq.current
    const startedAt = Date.now()
    const tick = setInterval(() => {
      if (!alive.current) return
      setScan(row => (row ? { ...row, seconds: Math.round((Date.now() - startedAt) / 1000) } : row))
    }, 500)
    setScan({ direction: target, phase: 'sources', queries: [], banks: [], seconds: 0, sourceCount: null })
    let polling = true
    const poll = (async () => {
      while (polling && alive.current) {
        try {
          const data = await radarLatest(target)
          if (!alive.current) return
          setOverview(data.directions ?? [])
          if (!data.running) {
            if (!data.topics?.length) setResult(data)
            return
          }
          setScan(row => (row && row.direction === target
            ? {
              ...row,
              phase: data.phase ?? row.phase,
              queries: data.queries?.length ? data.queries : row.queries,
              banks: data.hotlist?.sources?.length ? data.hotlist.sources : row.banks,
              sourceCount: data.sourceCount ?? row.sourceCount,
            }
            : row))
        } catch {
          return
        }
        await new Promise(resolve => setTimeout(resolve, 900))
      }
    })()
    try {
      const done = await runDiscovery({ direction: target })
      if (!alive.current || token !== seq.current) return
      setResult(done)
      setOverview(done.directions ?? [])
      // 扫完还留着上一轮的「已在池里」状态没意义，清掉。
      setTaken(new Set())
    } catch (error) {
      if (alive.current && token === seq.current) {
        setResult({ direction: target, ok: false, error: error.message, topics: [], generatedAt: new Date().toISOString() })
      }
    } finally {
      polling = false
      clearInterval(tick)
      await poll.catch(() => {})
      if (alive.current && token === seq.current) setScan(null)
    }
  }, [])

  const startScan = React.useCallback(target => {
    tried.current.add(target)
    watch(target)
  }, [watch])

  // 打开页面先看今天扫过没有；没扫过就直接扫一轮——「每天都是新的选题」不用点。
  React.useEffect(() => {
    let cancelled = false
    setProbing(true)
    radarLatest(dir).then(data => {
      if (cancelled || !alive.current) return
      setOverview(data.directions ?? [])
      setResult(data)
      if (data.running) {
        watch(dir)
        return
      }
      if (!data.topics?.length && !tried.current.has(dir)) startScan(dir)
    }).catch(() => {}).finally(() => {
      if (alive.current) setProbing(false)
    })
    return () => { cancelled = true }
    // 只在进页面和切方向时跑
  }, [dir, startScan, watch])

  const pickDir = id => {
    if (id === dir) return
    setResult(null)
    setTaken(new Set())
    setDir(id)
  }

  const take = async row => {
    try {
      await dispatchOps([acceptIdea(row)], { label: '收进选题池' })
      setTaken(current => new Set(current).add(row.title))
      setDetail(null)
      toast('已收进选题池')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  /**
   * 开始创作：记下选题、建好草稿、直接跳进写作页。
   * 这是一步操作而不是两步——点完就该看到稿纸，不该先回池子里再找一遍。
   */
  const begin = async row => {
    if (busy) return
    setBusy(row.title)
    try {
      // 宿主是链接过来的目录，改了 src/ 要等 profile 重组才重新加载。那次重组没发生之前，
      // 它不认 idea.begin —— 这时候退回到「先记选题，再转文章」两条老操作，
      // 让这一次点击也能真的开始写，而不是弹一个看不懂的错。
      const receipt = await dispatchOps([{ ...acceptIdea(row), type: 'idea.begin' }], { label: '开始创作' })
        .then(rows => rows.find(item => item.type === 'idea.begin'))
        .catch(async error => {
          if (!/未知操作/.test(error.message ?? '')) throw error
          const [added] = await dispatchOps([acceptIdea(row)], { label: '开始创作' })
          if (!added?.id) throw error
          const rows = await dispatchOps([{ type: 'idea.toArticle', id: added.id }], { label: '开始创作' })
          return rows.find(item => item.type === 'idea.toArticle')
        })
      setTaken(current => new Set(current).add(row.title))
      setDetail(null)
      if (receipt?.id) openArticle(receipt.id)
      else toast('草稿已经建好了，去「写作」里找这一篇')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const takeAll = async () => {
    const rest = (result?.topics ?? []).filter(row => !taken.has(row.title))
    if (!rest.length) return
    try {
      await dispatchOps(rest.map(acceptIdea), { label: `收进选题池 ${rest.length} 条` })
      setTaken(current => {
        const next = new Set(current)
        for (const row of rest) next.add(row.title)
        return next
      })
      toast(`已收进选题池 ${rest.length} 条`)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const write = async idea => {
    try {
      const receipts = await dispatchOps([{ type: 'idea.toArticle', id: idea.id }], { label: '从选题开始写' })
      const receipt = receipts.find(row => row.type === 'idea.toArticle')
      if (receipt?.id) openArticle(receipt.id)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const refreshOverview = React.useCallback(() => {
    radarLatest(dir).then(data => setOverview(data.directions ?? [])).catch(() => {})
  }, [dir])

  const scanning = Boolean(scan)
  const fresh = result && result.direction === dir && isToday(result.generatedAt)
  const failed = result && result.direction === dir && isToday(result.generatedAt) && result.ok === false
  const list = fresh && result.topics?.length ? result.topics : []
  const customEmpty = dir === 'custom' && !(settings?.discovery?.keywords ?? '').trim()

  return (
    <div className="gz-page gz-ideas-page">
      <header className="gz-page-head">
        <div>
          <span className="gz-eyebrow">{todayEyebrow()}</span>
          <h1>今天写什么</h1>
          <p>从今日热搜里选一个角度，看看为什么值得写。</p>
        </div>
        <svg className="gz-manuscript" viewBox="0 0 230 108" fill="none" aria-hidden="true">
          <ellipse cx="120" cy="93" rx="92" ry="6" fill="currentColor" opacity=".07" />
          <g strokeLinejoin="round" strokeLinecap="round">
            <path d="M35 78 82 12l91 14-37 72Z" fill="#cfddff" stroke="#93b1f6" />
            <path d="M46 91 69 23l99-16-18 77Z" fill="white" stroke="currentColor" strokeWidth="1.5" />
            <path d="m81 34 39-6" stroke="currentColor" strokeWidth="5" />
            <path d="m78 45 68-10M74 54l69-9M71 63l30-4" stroke="#b6cafa" strokeWidth="3" />
            <path d="M65 78q37-22 23-9t10 0q5-3 1 2l18-6" stroke="currentColor" strokeWidth="1.7" />
            <g transform="translate(117 65) rotate(-30)">
              <path d="M0 0 17-8l10 8-10 8Z" fill="#ffcc73" stroke="#885418" />
              <path d="M0 0h12" stroke="#885418" />
              <rect x="20" y="-8" width="78" height="16" rx="7" fill="currentColor" />
              <path d="M24-8V8M68-8V8" stroke="#142e73" strokeWidth="4" />
              <path d="M75-4h17" stroke="white" strokeWidth="2" />
            </g>
            <path d="M38 27v16m-8-8h16m136 35v12m-6-6h12" stroke="currentColor" strokeWidth="2" />
          </g>
        </svg>
      </header>

      <div className="gz-board-switch">
        <div className="gz-tabs" role="group" aria-label="浏览方式">
          <button type="button" aria-pressed={!browse} className={!browse ? 'is-on' : ''} onClick={() => setBrowse(false)}>智能推荐</button>
          <button type="button" aria-pressed={browse} className={browse ? 'is-on' : ''} onClick={() => setBrowse(true)}>分榜浏览</button>
        </div>
        <button type="button" className="gz-linkbtn" onClick={() => { setSrcDraft(settings?.discovery?.sources ?? null); setSrcOpen(true) }}>
          <Icon name="settings" size={14} />管理热源 · {sources.length}
        </button>
      </div>
      {browse ? (
        <Board key={JSON.stringify(settings?.discovery?.sources)} sources={sources} ideas={ideas} onTake={take} />
      ) : <>
        <div className="gz-dirs-bar">
          <nav className="gz-dirs" aria-label="热点方向">
            {DIRECTIONS.map(row => {
              const cached = overview.find(item => item.direction === row.id)
              return (
                <button
                  key={row.id}
                  type="button"
                  className={dir === row.id ? 'is-on' : ''}
                  aria-pressed={dir === row.id}
                  onClick={() => pickDir(row.id)}
                >
                  {row.label}
                  {cached?.count ? <i title="今天扫过" /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        <section className="gz-radar" aria-live="polite">
          {scanning ? <ScanStage scan={scan} /> : null}
          {!scanning && list.length ? (
            <ReadyStage
              result={result}
              direction={direction}
              taken={taken}
              busy={busy}
              onOpen={row => setDetail(row)}
              onBegin={begin}
              onScan={() => startScan(dir)}
              onTakeAll={takeAll}
            />
          ) : null}
          {!scanning && !list.length && failed ? <ErrorStage message={result.error} onScan={() => startScan(dir)} /> : null}
          {!scanning && !list.length && !failed ? (
            <IdleStage
              direction={direction}
              customEmpty={customEmpty}
              scanning={probing}
              tried={tried.current.has(dir)}
              onScan={() => startScan(dir)}
            />
          ) : null}
        </section>

      </>}

      <section className="gz-panel gz-pool">
        <div className="gz-panel-head">
          <h2>选题池</h2>
          <span>{ideas.length} 条 · 待写 {ideas.filter(row => row.status === 'open').length}</span>
          <button type="button" className="gz-btn is-small" onClick={() => setDialog({ idea: null })}><Icon name="plus" size={14} />记下选题</button>
        </div>
        <div className="gz-toolbar">
          <div className="gz-tabs" role="tablist">
            {FILTERS.map(row => (
              <button key={row.id} type="button" role="tab" aria-selected={filter === row.id} className={filter === row.id ? 'is-on' : ''} onClick={() => setFilter(row.id)}>
                {row.label}<em>{row.id === 'all' ? ideas.length : ideas.filter(idea => idea.status === row.id).length}</em>
              </button>
            ))}
          </div>
          <label className="gz-search">
            <Icon name="search" size={15} />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜题目、热搜词、关键词" />
          </label>
        </div>
        {visible.length ? (
          <div className="gz-idea-list">
            {visible.map(idea => (
              <IdeaRow key={idea.id} idea={idea} onEdit={() => setDialog({ idea })} onDelete={() => setConfirm({ idea })} onWrite={() => write(idea)} />
            ))}
          </div>
        ) : (
          <Empty
            icon="ideas"
            title={query ? '没有搜到匹配的选题' : '选题池还是空的'}
            text={query ? '换个关键词，或者收一条上面的热搜。' : '在上面扫一轮热搜，或者自己记一条。'}
            action={<button type="button" className="gz-btn is-primary" onClick={() => setDialog({ idea: null })}><Icon name="plus" size={15} />记下第一条</button>}
          />
        )}
      </section>

      {detail ? (
        <PickDetail
          row={detail}
          direction={direction}
          busy={busy === detail.title}
          onClose={() => setDetail(null)}
          onBegin={begin}
          onCollect={row => take(row)}
        />
      ) : null}
      {srcOpen ? (
        <Modal
          title="热源"
          subtitle="这一轮从哪几个榜取题。改完保存，下一轮扫描就按新的来。"
          onClose={() => setSrcOpen(false)}
          width={620}
          footer={(
            <>
              <button type="button" className="gz-linkbtn" onClick={() => setSrcOpen(false)}>取消</button>
              <button
                type="button"
                className="gz-btn is-primary"
                disabled={srcBusy}
                onClick={async () => {
                  setSrcBusy(true)
                  try {
                    await saveSettings({ discovery: { sources: srcDraft ?? settings?.discovery?.sources } })
                    setSrcOpen(false)
                    refreshOverview()
                  } catch (error) {
                    toast(error.message, 'error')
                  } finally {
                    setSrcBusy(false)
                  }
                }}
              >
                {srcBusy ? '保存中…' : '保存'}
              </button>
            </>
          )}
        >
          <SourcePicker
            value={srcDraft ?? settings?.discovery?.sources}
            onChange={next => setSrcDraft(next)}
          />
        </Modal>
      ) : null}
      {dialog ? <IdeaDialog idea={dialog.idea} onClose={() => { setDialog(null); refreshOverview() }} /> : null}
      {confirm ? <ConfirmDelete idea={confirm.idea} onClose={() => setConfirm(null)} /> : null}
    </div>
  )
}

function ConfirmDelete({ idea, onClose }) {
  const [busy, setBusy] = React.useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await dispatchOps([{ type: 'idea.delete', id: idea.id }], { label: '删除选题' })
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="删除这条选题？" subtitle="删除后可以从撤销里找回。" onClose={onClose} width={420} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="button" className="gz-btn is-danger" onClick={remove} disabled={busy}>{busy ? '删除中…' : '删除'}</button>
      </>
    )}>
      <p className="gz-confirm-text">《{idea.title}》</p>
    </Modal>
  )
}

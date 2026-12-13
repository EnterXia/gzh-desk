// 公众号工作台浏览器半片：侧栏导航 + 六个工作页面。
import React from 'react'
import { ArticlesPage } from './articles.jsx'
import { DnaPage } from './dna.jsx'
import { IdeasPage } from './ideas.jsx'
import { InsightsPage } from './insights.jsx'
import { SchedulePage } from './schedule.jsx'
import { SettingsPage } from './settings.jsx'
import { WritePage } from './write.jsx'
import { createArticle, loadDesk, openArticle, openDna, redo, setDesk, setView, toast, undo, useDesk } from './desk.js'
import { Icon, IconButton, Toast } from './ui.jsx'
import css from './styles.css'

const PANEL_ID = 'gzh-desk'

const NAV_GROUPS = [
  {
    title: '内容',
    items: [
      { id: 'ideas', label: '选题', icon: 'ideas' },
      { id: 'articles', label: '文章', icon: 'articles' },
    ],
  },
  {
    title: '创作',
    items: [
      { id: 'write', label: '写作台', icon: 'write' },
      { id: 'dna', label: '写作 DNA', icon: 'dna' },
    ],
  },
  {
    title: '运营',
    items: [
      { id: 'schedule', label: '排期', icon: 'schedule' },
      { id: 'insights', label: '数据', icon: 'insights' },
    ],
  },
]

const VIEWS = { ideas: IdeasPage, articles: ArticlesPage, write: WritePage, dna: DnaPage, schedule: SchedulePage, insights: InsightsPage, settings: SettingsPage }
const TITLES = { ideas: '选题', articles: '文章', write: '写作台', dna: '写作 DNA', schedule: '排期', insights: '数据', settings: '设置' }

/** AI 此刻在做什么：只用真实状态推断，不编造进度。 */
function aiStatus({ state, model, modelOk, dnaJobs }) {
  const jobs = dnaJobs ?? {}
  const running = (state?.dnAs ?? []).find(row => jobs[row.id]?.status === 'running')
  if (running) {
    const job = jobs[running.id]
    const stage = DNA_STAGES[job.stage] ?? '蒸馏中'
    // 服务端只给 index / total（见 src/dna-run.js status()），没有 progress 字段
    const pct = job.total > 0 && Number.isFinite(job.index) ? Math.round(Math.min(1, job.index / job.total) * 100) : null
    return { tone: 'busy', label: `${stage}${pct != null ? ` ${pct}%` : ''}`, sub: '写作 DNA', title: running.name }
  }
  if (modelOk === false) return { tone: 'off', label: '模型未连接', sub: '点这里去接模型', title: '' }
  return { tone: 'idle', label: '就位待命', sub: model || '跟随 DSH 模型', title: '' }
}

// 与 src/dna-ai.js 的 DNA_STAGES 对齐：read → l1 → l2 → l3l5 → l6 → writing
const DNA_STAGES = { prepare: '准备语料', starting: '准备语料', read: '读稿', l1: '语言层', l2: '结构层', l3l5: '选题与认知', l6: '视觉层', writing: '整合 Writing-DNA', done: '收尾' }

function Rail({ onCommand }) {
  const { state, view, model, modelOk, modelError, dnaJobs } = useDesk()
  const profile = state?.profile
  const sample = state?.demo
  const dna = (state?.dnAs ?? []).find(row => row.id === state?.activeDnaId) ?? state?.dnAs?.[0] ?? null
  const status = aiStatus({ state, model, modelOk, dnaJobs })
  const openIdeas = (state?.ideas ?? []).filter(row => row.status === 'open').length
  const layers = dna ? [1, 2, 3, 4, 5, 6].filter(n => dna.layers?.[`l${n}`]?.markdown) : []
  return (
    <aside className="gz-rail">
      <div className="gz-brand" onClick={() => setView('ideas')} role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter') setView('ideas') }}>
        <span className="gz-seal">稿</span>
        <span className="gz-brand-text">
          <b>公众号工作台</b>
          <small>AI 编辑部</small>
        </span>
      </div>

      <button type="button" className="gz-account" onClick={() => setView('settings')} title="账号与设置">
        <span className="gz-account-mark">{(profile?.name || '未').slice(0, 1)}</span>
        <span className="gz-account-text">
          <b>{profile?.name || '未命名公众号'}</b>
          <small>{profile?.handle ? `@${profile.handle}` : (profile?.vertical || '先完善账号资料')}</small>
        </span>
        <Icon name="chevronDown" size={14} />
      </button>

      <nav className="gz-nav" aria-label="工作台导航">
        {NAV_GROUPS.map(group => (
          <div className="gz-nav-group" key={group.title}>
            <span className="gz-nav-title">{group.title}</span>
            {group.items.map(item => (
              <button type="button" key={item.id} className={`gz-nav-item ${view === item.id ? 'is-on' : ''}`} aria-current={view === item.id ? 'page' : undefined} onClick={() => setView(item.id)}>
                <Icon name={item.icon} size={17} />
                <span>{item.label}</span>
                {item.id === 'write' && state?.articles?.length ? <em>{state.articles.length}</em> : null}
                {item.id === 'ideas' && openIdeas ? <em>{openIdeas}</em> : null}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className={`gz-ai-card ${status.tone === 'off' ? 'is-off' : ''}`} title={modelError || undefined}>
        <div className="gz-ai-head">
          <span className={`gz-ai-orb is-${status.tone}`} />
          <span className="gz-ai-titles">
            <b>{status.label}</b>
            <small className={status.tone === 'off' ? 'is-off' : ''}>{status.sub}</small>
          </span>
        </div>
        <div className="gz-ai-lines">
          <span>语料<i /><b>{dna ? `${dna.sources?.length ?? 0} 篇` : '—'}</b></span>
          <span>DNA 六层<i /><b>{dna ? `${layers.length}/6` : '—'}</b></span>
          <span>待写选题<i /><b>{openIdeas}</b></span>
        </div>
        <button type="button" className="gz-ai-cmd" onClick={() => onCommand?.()}>
          <Icon name="spark" size={12} />
          召唤 AI 干活
          <kbd>⌘K</kbd>
        </button>
      </div>

      <div className="gz-rail-foot">
        {sample ? <span className="gz-sample-chip" title="当前包含示例内容，可在设置里开始自己的账号">示例数据</span> : null}
        <button type="button" className="gz-rail-button" onClick={() => setView('settings')}>
          <Icon name="settings" size={15} />
          <span>设置与模型</span>
        </button>
      </div>
    </aside>
  )
}

function Topbar() {
  const { view, state, canUndo, canRedo } = useDesk()
  const today = new Date()
  const dateText = `${today.getMonth() + 1} 月 ${today.getDate()} 日 · 周${'日一二三四五六'[today.getDay()]}`
  // 模型、语料、六层、待写数只在左栏 AI 卡片里出现一次，顶栏只放导航与动作
  return (
    <header className="gz-topbar" data-window-drag="">
      <div className="gz-crumb">
        <span>{state?.profile?.name || '公众号工作台'}</span>
        <i>/</i>
        <b>{TITLES[view] || '选题'}</b>
      </div>
      <span className="gz-topbar-spacer" />
      <span className="gz-today">{dateText}</span>
      <span className="gz-top-divider" />
      <IconButton icon="undo" label="撤销（⌘Z）" onClick={undo} disabled={!canUndo} />
      <IconButton icon="redo" label="重做（⇧⌘Z）" onClick={redo} disabled={!canRedo} />
      <button type="button" className="gz-btn is-primary" onClick={() => setView('write')}>
        <Icon name="write" size={15} />
        开始写作
      </button>
    </header>
  )
}

const CMD_GROUPS = [{ id: 'go', title: '前往' }, { id: 'do', title: '让 AI 干活' }]

function CommandPalette({ open, onClose }) {
  const { state, view, model, modelOk, dnaJobs, canUndo, canRedo } = useDesk()
  const [query, setQuery] = React.useState('')
  const [cursor, setCursor] = React.useState(0)
  const inputRef = React.useRef(null)
  const dna = (state?.dnAs ?? []).find(row => row.id === state?.activeDnaId) ?? state?.dnAs?.[0] ?? null
  const status = aiStatus({ state, model, modelOk, dnaJobs })

  React.useEffect(() => {
    if (!open) return
    setQuery('')
    setCursor(0)
    const timer = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(timer)
  }, [open])

  const commands = React.useMemo(() => {
    const go = [
      { id: 'ideas', group: 'go', label: '选题池', hint: '今天写什么', icon: 'ideas', run: () => setView('ideas') },
      { id: 'articles', group: 'go', label: '全部文章', hint: '列表、状态、导出', icon: 'articles', run: () => setView('articles') },
      { id: 'write', group: 'go', label: '写作台', hint: '打开正在写的那篇', icon: 'write', run: () => setView('write') },
      { id: 'dna', group: 'go', label: '写作 DNA', hint: dna ? `${dna.sources?.length ?? 0} 篇语料` : '还没有蒸馏', icon: 'dna', run: () => setView('dna') },
      { id: 'schedule', group: 'go', label: '排期', hint: '这周发什么', icon: 'schedule', run: () => setView('schedule') },
      { id: 'insights', group: 'go', label: '数据', hint: '读完率与复盘', icon: 'insights', run: () => setView('insights') },
      { id: 'settings', group: 'go', label: '设置与模型', hint: modelOk === false ? '模型未连接' : (model || '跟随 DSH 模型'), icon: 'settings', run: () => setView('settings') },
    ].filter(row => row.id !== view)
    const doRows = [
      {
        id: 'new-idea', group: 'do', ai: true, label: '记下一个选题', hint: '先写判断，再看标题', icon: 'ideas',
        run: () => { setView('ideas'); setDesk({ pendingNewIdea: true }) },
      },
      {
        id: 'new-article', group: 'do', ai: true, label: '起草一篇新文章', hint: '直接进写作台', icon: 'plus',
        run: async () => {
          try { await createArticle({ title: '未命名文章', status: 'drafting' }) } catch (error) { toast(error.message, 'error') }
        },
      },
      {
        id: 'continue', group: 'do', ai: true, label: '接着写最近那篇', hint: state?.articles?.[0]?.title?.slice(0, 18) || '还没有文章', icon: 'write',
        run: () => { if (state?.articles?.[0]) openArticle(state.articles[0].id) },
      },
      {
        id: 'dna-run', group: 'do', ai: true, label: dna ? '重新蒸馏写作 DNA' : '去蒸馏写作 DNA', hint: dna ? '读完全部语料再提炼六层' : '先导入历史文章', icon: 'dna',
        run: () => { if (dna) openDna(dna.id); else setView('dna') },
      },
      { id: 'undo', group: 'do', label: '撤销上一步', hint: '⌘Z', icon: 'undo', run: () => undo(), disabled: !canUndo },
      { id: 'redo', group: 'do', label: '重做', hint: '⇧⌘Z', icon: 'redo', run: () => redo(), disabled: !canRedo },
    ]
    return [...go, ...doRows]
  }, [view, dna, model, modelOk, state?.articles, canUndo, canRedo])

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(row => `${row.label}${row.hint}${row.id}`.toLowerCase().includes(q))
  }, [commands, query])

  React.useEffect(() => { setCursor(0) }, [query])

  if (!open) return null

  const run = row => {
    if (!row || row.disabled) return
    onClose()
    row.run?.()
  }
  const onKeyDown = event => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor(value => Math.min(visible.length - 1, value + 1)); return }
    if (event.key === 'ArrowUp') { event.preventDefault(); setCursor(value => Math.max(0, value - 1)); return }
    if (event.key === 'Enter') { event.preventDefault(); run(visible[cursor]) }
  }

  return (
    <div className="gz-palette-wrap" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="gz-palette" role="dialog" aria-modal="true" aria-label="指令台" onKeyDown={onKeyDown}>
        <div className="gz-palette-head">
          <Icon name="spark" size={17} />
          <input ref={inputRef} value={query} onChange={event => setQuery(event.target.value)} placeholder="让 AI 干活，或者直接去哪一页" aria-label="搜索指令" />
          <span className="gz-palette-hint">Esc 关闭</span>
        </div>
        <div className="gz-palette-list">
          {visible.length ? CMD_GROUPS.map(group => {
            const rows = visible.filter(row => row.group === group.id)
            if (!rows.length) return null
            return (
              <div key={group.id}>
                <div className="gz-palette-group">{group.title}</div>
                {rows.map(row => {
                  const index = visible.indexOf(row)
                  return (
                    <button
                      key={row.id}
                      type="button"
                      className={`gz-palette-item ${row.ai ? 'is-ai' : ''}`}
                      data-on={index === cursor ? '' : undefined}
                      onMouseEnter={() => setCursor(index)}
                      onClick={() => run(row)}
                      disabled={row.disabled}
                    >
                      <Icon name={row.icon} size={15} />
                      <span>{row.label}</span>
                      {row.hint ? <small>{row.hint}</small> : null}
                    </button>
                  )
                })}
              </div>
            )
          }) : <p className="gz-palette-empty">没有这条指令。换个说法，或者直接去写作台。</p>}
        </div>
        <div className="gz-palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 执行</span>
          <span className={`gz-ai-readout ${status.tone === 'off' ? 'is-off' : ''}`}><i />{status.tone === 'off' ? '模型未连接' : (model || 'DSH 默认模型')}</span>
        </div>
      </div>
    </div>
  )
}

function Workbench() {
  const { ready, loading, error, view, canUndo, canRedo } = useDesk()
  const [palette, setPalette] = React.useState(false)
  const Active = VIEWS[view] ?? IdeasPage

  React.useEffect(() => { loadDesk() }, [])
  React.useEffect(() => {
    const onKey = event => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName) || event.target?.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPalette(value => !value)
        return
      }
      if (typing) return
      if (event.key === 'Escape' && palette) { setPalette(false); return }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) { if (canRedo) redo() } else if (canUndo) undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canUndo, canRedo, palette])

  return (
    <div className={`gz-root ${view === 'write' ? 'is-writing' : ''}`}>
      <style>{css}</style>
      <Rail onCommand={() => setPalette(true)} />
      <div className="gz-main">
        <Topbar />
        <main className={`gz-body ${view === 'write' ? 'is-flush' : ''}`} key={view}>
          {error ? (
            <div className="gz-page">
              <div className="gz-load-error">
                <Icon name="alert" size={22} />
                <h2>工作台没有加载起来</h2>
                <p>{error}</p>
                <button type="button" className="gz-btn is-primary" onClick={loadDesk}>重新连接</button>
              </div>
            </div>
          ) : ready ? <Active /> : (
            <div className="gz-loading">
              <span className="gz-loading-mark">稿</span>
              <p>{loading ? '正在铺开桌面…' : '准备中'}</p>
            </div>
          )}
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <Toast />
    </div>
  )
}

function PanelIcon({ size = 18 }) {
  return <Icon name="write" size={size} />
}

export const inject = ['slots']

export function apply(ctx) {
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Workbench))
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 5,
    label: () => '公众号工作台',
  }, PanelIcon)), 'dsh-gzh-desk: sidebar entry')
  mountBetterSidebar(ctx)
}

function mountBetterSidebar(ctx) {
  const register = inner => {
    const sidebar = inner.betterSidebar ?? inner.get?.('betterSidebar')
    if (typeof sidebar?.registerTab !== 'function') return
    inner.effect(() => sidebar.registerTab({
      id: `${PANEL_ID}:workbench`,
      title: () => '公众号工作台',
      description: () => '选题、写作、排期、复盘与写作 DNA',
      icon: size => <PanelIcon size={size} />,
      order: 60,
      single: true,
      component: Workbench,
    }), 'dsh-gzh-desk: better-sidebar tab')
  }
  try {
    if (typeof ctx.inject === 'function') ctx.inject(['betterSidebar'], register)
    else register(ctx)
  } catch (error) {
    console.warn('[dsh-gzh-desk] better-sidebar tab skipped:', error)
  }
}

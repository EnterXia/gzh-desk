import { styleText } from '../shared/style-text.js'
// 公众号工作台浏览器半片：办公室与工作页面。
import React from 'react'
import { ArticlesPage } from './articles.jsx'
import { DnaPage } from './dna.jsx'
import { IdeasPage } from './ideas.jsx'
import { SchedulePage } from './schedule.jsx'
import { SettingsPage } from './settings.jsx'
import { WritePage } from './write.jsx'
import { DNA_STAGES, OfficeHome } from './lobby.jsx'
import { createArticle, loadDesk, openArticle, openDna, redo, setDesk, setView, toast, undo, useDesk } from './desk.js'
import { Icon, IconButton, Toast } from './ui.jsx'
import css from './styles.css'

const PANEL_ID = 'gzh-desk'

const VIEWS = { office: OfficeHome, ideas: IdeasPage, articles: ArticlesPage, write: WritePage, dna: DnaPage, schedule: SchedulePage, settings: SettingsPage }
const TITLES = { office: '', ideas: '选题观察室', articles: '主编', write: '主编', dna: '蒸馏实验室', schedule: '主编', settings: '设置' }
// 主编这一间屋里的三个页签：写作团队（写作台）、全部文章、排期。
const ROOM_TABS = [['write', '写作团队'], ['articles', '全部文章'], ['schedule', '排期']]
const ROOM_VIEWS = new Set(ROOM_TABS.map(([id]) => id))

/** AI 此刻在做什么：只用真实状态推断，不编造进度。 */
function aiStatus({ state, model, modelOk, dnaJobs }) {
  const jobs = dnaJobs ?? {}
  const running = (state?.dnAs ?? []).find(row => jobs[row.id]?.status === 'running')
  if (running) {
    const job = jobs[running.id]
    const stage = DNA_STAGES[job.stage] ?? '蒸馏中'
    // 服务端只给 index / total（见 src/dna-run.js status()），没有 progress 字段
    const pct = job.total > 0 && Number.isFinite(job.index) ? Math.round(Math.min(1, job.index / job.total) * 100) : null
    return { tone: 'busy', label: `${stage}${pct != null ? ` ${pct}%` : ''}`, sub: '蒸馏实验室', title: styleText(running.name) }
  }
  if (modelOk === false) return { tone: 'off', label: '模型未连接', sub: '点这里去接模型', title: '' }
  return { tone: 'idle', label: '就位待命', sub: model || '跟随 DSH 模型', title: '' }
}

function RoomTabs({ view }) {
  return (
    <nav className="gz-room-tabs" aria-label="主编">
      {ROOM_TABS.map(([id, label]) => (
        <button key={id} type="button" className={id === view ? 'is-on' : ''} aria-current={id === view ? 'page' : undefined} onClick={() => setView(id)}>{label}</button>
      ))}
    </nav>
  )
}

function Topbar() {
  const { view, state, canUndo, canRedo } = useDesk()
  const today = new Date()
  const dateText = `${today.getMonth() + 1} 月 ${today.getDate()} 日 · 周${'日一二三四五六'[today.getDay()]}`
  return (
    <header className="gz-topbar" data-window-drag="">
      <button type="button" className="gz-home" onClick={()=>setView('office')}>
        <span className="gz-seal">稿</span>总办公室
      </button>
      {view !== 'office' && <span className="gz-crumb-sep" aria-hidden="true">›</span>}
      {view !== 'office' && <strong className="gz-crumb">{TITLES[view]}</strong>}
      {ROOM_VIEWS.has(view) && <RoomTabs view={view} />}
      <span className="gz-topbar-spacer" />
      <span className="gz-today">{dateText}</span>
      <span className="gz-top-divider" />
      <IconButton icon="undo" label="撤销（⌘Z）" onClick={undo} disabled={!canUndo} />
      <IconButton icon="redo" label="重做（⇧⌘Z）" onClick={redo} disabled={!canRedo} />
      <button type="button" className="gz-profile" onClick={()=>setView('settings')} title="账号、设置与模型">
        <span>{state?.profile?.name || '账号设置'}</span><Icon name="settings" size={16}/>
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
      { id: 'office', group: 'go', label: '总办公室', hint: '三间屋的入口', icon: 'write', run: () => setView('office') },
      { id: 'write', group: 'go', label: '主编', hint: '写作团队与写作记录', icon: 'write', run: () => setView('write') },
      { id: 'ideas', group: 'go', label: '选题观察室', hint: '今天写什么', icon: 'ideas', run: () => setView('ideas') },
      { id: 'dna', group: 'go', label: '蒸馏实验室', hint: `${state?.dnAs?.length ?? 0} 份 DNA`, icon: 'dna', run: () => setView('dna') },
      { id: 'articles', group: 'go', label: '全部文章', hint: '列表、状态、导出', icon: 'articles', run: () => setView('articles') },
      { id: 'schedule', group: 'go', label: '排期', hint: '这周发什么', icon: 'schedule', run: () => setView('schedule') },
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
        id: 'dna-run', group: 'do', ai: true, label: dna ? '重新蒸馏风格' : '进入蒸馏实验室', hint: dna ? '读完全部语料再提炼六层' : '先导入历史文章', icon: 'dna',
        run: () => { if (dna) openDna(dna.id); else setView('dna') },
      },
      { id: 'undo', group: 'do', label: '撤销上一步', hint: '⌘Z', icon: 'undo', run: () => undo(), disabled: !canUndo },
      { id: 'redo', group: 'do', label: '重做', hint: '⇧⌘Z', icon: 'redo', run: () => redo(), disabled: !canRedo },
    ]
    return [...go, ...doRows]
  }, [view, dna, model, modelOk, state?.articles, state?.dnAs, canUndo, canRedo])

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
          }) : <p className="gz-palette-empty">没有这条指令。换个说法试试。</p>}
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
  const Active = VIEWS[view] ?? OfficeHome

  React.useLayoutEffect(() => {
    setView('office')
    loadDesk()
  }, [])
  React.useEffect(() => {
    const onKey = event => {
      if (document.querySelector('dialog[open]')) return
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName) || event.target?.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPalette(value => !value)
        return
      }
      if (typing) return
      if (event.key === 'Escape' && palette) { setPalette(false); return }
      if (event.key === 'Escape') {
        if (view !== 'office' && !document.querySelector('dialog[open]')) setView('office')
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) { if (canRedo) redo() } else if (canUndo) undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canUndo, canRedo, palette, view])

  return (
    <div className={`gz-root ${view === 'write' ? 'is-writing' : ''}`}>
      <style>{css}</style>
      <div className="gz-main">
        <Topbar />
        <main className={`gz-body ${['write','ideas','dna'].includes(view) ? 'is-flush' : ''}`} key={view}>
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
      description: () => '选题、写作、排期与蒸馏实验室',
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

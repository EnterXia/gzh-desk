import { reconnectWriting } from './features/writing/jobs.js'
import { styleText } from '../shared/style-text.js'
// 公众号工作台浏览器半片：办公室与工作页面。
import React from 'react'
import { createRoot } from 'react-dom/client'
import { ArticlesPage } from './articles.jsx'
import { DnaPage } from './dna.jsx'
import { IdeasPage } from './ideas.jsx'
import { SettingsPage } from './settings.jsx'
import { WritePage } from './write.jsx'
import { DNA_STAGES, OfficeHome } from './lobby.jsx'
import { createArticle, loadDesk, openArticle, openDna, redo, setDesk, setView, toast, undo, useDesk } from './desk.js'
import { Icon, IconButton, Toast } from './ui.jsx'
import css from './styles.css'

const PANEL_ID = 'gzh-desk'

const VIEWS = { office: OfficeHome, ideas: IdeasPage, articles: ArticlesPage, write: WritePage, dna: DnaPage, settings: SettingsPage }
const TITLES = { office: '', ideas: '选题观察室', articles: '主编', write: '主编', dna: '蒸馏实验室', settings: '设置' }
// 主编这一间屋里的两个页签：写作团队（写作台）、全部文章。
const ROOM_TABS = [['write', '写作团队'], ['articles', '全部文章']]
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
        <span className="gz-seal" aria-hidden="true">
          <svg viewBox="0 0 384 310" fill="currentColor" focusable="false">
            <path fillRule="evenodd" d="M343.37 275.112c24.333-17.635 39.886-43.726 39.886-72.71 0-53.132-51.685-96.198-115.439-96.198-63.754 0-115.435 43.066-115.435 96.198 0 53.129 51.681 96.194 115.435 96.194 13.174 0 25.89-1.88 37.68-5.272a11.59 11.59 0 0 1 3.397-.505c2.212 0 4.23.673 6.126 1.774l25.272 14.587c.706.408 1.387.719 2.224.719a3.847 3.847 0 0 0 3.847-3.852c0-.946-.378-1.9-.618-2.808-.147-.543-3.263-12.157-5.201-19.406-.223-.811-.404-1.598-.404-2.451a7.687 7.687 0 0 1 3.23-6.27m-114.036-88.1c-8.493 0-15.385-6.89-15.385-15.393 0-8.502 6.892-15.394 15.385-15.394 8.507 0 15.394 6.892 15.394 15.394 0 8.502-6.887 15.394-15.394 15.394m76.961 0c-8.498 0-15.39-6.892-15.39-15.394 0-8.502 6.892-15.394 15.39-15.394 8.503 0 15.39 6.892 15.39 15.394 0 8.502-6.887 15.394-15.39 15.394zM138.524 0c69.11 0 126.385 42.174 136.817 97.32a153.735 153.735 0 0 0-7.523-.201c-69.775 0-126.338 47.14-126.338 105.28 0 9.806 1.644 19.292 4.655 28.295-2.523.113-5.055.18-7.611.18-15.806 0-31.065-2.262-45.215-6.328a13.889 13.889 0 0 0-4.074-.61c-2.658 0-5.071.812-7.354 2.128l-30.326 17.51c-.845.487-1.669.861-2.67.861a4.614 4.614 0 0 1-4.617-4.617c0-1.143.455-2.283.745-3.376l6.24-23.282c.265-.98.487-1.922.487-2.944a9.23 9.23 0 0 0-3.876-7.526C18.657 181.53 0 150.222 0 115.44 0 51.685 62.017 0 138.524 0zM92.346 96.968c10.206 0 18.472-8.267 18.472-18.472 0-10.201-8.266-18.468-18.472-18.468-10.196 0-18.467 8.267-18.467 18.468 0 10.205 8.27 18.472 18.467 18.472zm92.355 0c10.201 0 18.472-8.267 18.472-18.472 0-10.201-8.27-18.468-18.472-18.468-10.205 0-18.471 8.267-18.471 18.468 0 10.205 8.266 18.472 18.471 18.472z" />
          </svg>
        </span>{state?.profile?.name?.trim() || '总办公室'}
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

  const surface = React.useRef(null)
  React.useLayoutEffect(() => {
    loadDesk().then(reconnectWriting)
  }, [])
  React.useEffect(() => {
    const onKey = event => {
      if (!surface.current?.getClientRects().length) return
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
    <div ref={surface} className={`gz-root ${view === 'write' ? 'is-writing' : ''}`}>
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
                <button type="button" className="gz-btn is-primary" onClick={() => loadDesk().then(reconnectWriting)}>重新连接</button>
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

// DSH 切到对话时会卸载面板。让编辑器的生命周期跟随插件，
// 两种侧栏入口共用一个工作台，只在切换时移动它的 DOM。
function createPanel(ctx) {
  const container = document.createElement('div')
  container.style.display = 'contents'
  let root
  ctx.effect(() => () => {
    root?.unmount()
    container.remove()
  }, 'dsh-gzh-desk: workbench root')

  return function Panel() {
    const slot = React.useRef(null)
    React.useLayoutEffect(() => {
      const host = slot.current
      host.appendChild(container)
      if (!root) {
        root = createRoot(container)
        root.render(<Workbench />)
      } else {
        // 原生弹窗随 DOM 移除退出顶层，重新挂接时恢复模态。
        for (const dialog of container.querySelectorAll('dialog[open]')) {
          if (dialog.matches(':modal')) continue
          dialog.removeAttribute('open')
          dialog.showModal()
        }
      }
      return () => {
        if (container.parentNode === host) container.remove()
      }
    }, [])
    return <div ref={slot} style={{display:'contents'}} />
  }
}

export function apply(ctx) {
  const Panel = createPanel(ctx)
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel))
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 5,
    label: () => '公众号工作台',
  }, PanelIcon)), 'dsh-gzh-desk: sidebar entry')
  mountBetterSidebar(ctx, Panel)
}

function mountBetterSidebar(ctx, Panel) {
  const register = inner => {
    const sidebar = inner.betterSidebar ?? inner.get?.('betterSidebar')
    if (typeof sidebar?.registerTab !== 'function') return
    inner.effect(() => sidebar.registerTab({
      id: `${PANEL_ID}:workbench`,
      title: () => '公众号工作台',
      description: () => '选题、写作与蒸馏实验室',
      icon: size => <PanelIcon size={size} />,
      order: 60,
      single: true,
      component: Panel,
    }), 'dsh-gzh-desk: better-sidebar tab')
  }
  try {
    if (typeof ctx.inject === 'function') ctx.inject(['betterSidebar'], register)
    else register(ctx)
  } catch (error) {
    console.warn('[dsh-gzh-desk] better-sidebar tab skipped:', error)
  }
}

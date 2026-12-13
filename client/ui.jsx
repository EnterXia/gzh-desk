// 工作台的基础控件：图标、弹窗、表单、状态标签、空态和轻提示。
import React from 'react'
import { renderHtmlBody } from '../shared/markdown.js'
import { statusMeta } from './format.js'
import { useDesk } from './desk.js'

const P = {
  ideas: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.4 1 1 1.1 1.7l.1.5h4.8l.1-.5c.1-.7.5-1.3 1.1-1.7A6 6 0 0 0 12 3Z',
  articles: 'M6 3h8l4 4v14H6zM14 3v5h5M9 13h6M9 17h6M9 9h2',
  write: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  dna: 'M7 3c0 6 10 6 10 12M17 3c0 6-10 6-10 12M7 21c0-2 1-3 2-4M17 21c0-2-1-3-2-4M8 7h8M8 13h8M10 18h4',
  schedule: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 18h2M14 18h2',
  insights: 'M3 20h18M6 20V11M11 20V4M16 20v-7M21 20V8',
  settings: 'M4 7h10M18 7h2M4 12h2M10 12h10M4 17h8M16 17h4M14 5v4M8 10v4M14 15v4',
  plus: 'M12 5v14M5 12h14',
  search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM16 16l5 5',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M4 12.5 9.5 18 20 6',
  chevronLeft: 'M15 5l-7 7 7 7',
  chevronRight: 'M9 5l7 7-7 7',
  chevronDown: 'M6 9l6 6 6-6',
  arrowUpRight: 'M7 17 17 7M9 7h8v8',
  trash: 'M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6',
  copy: 'M8 8h11v12H8zM5 16H4V4h11v1',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  image: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  link: 'M10 14a4 4 0 0 0 6 .5l2-2a4 4 0 1 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-2 2a4 4 0 1 0 6 6l1-1',
  bold: 'M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z',
  italic: 'M10 4h8M6 20h8M14 4 10 20',
  quote: 'M4 5h6v6H5c0 3 1 4 3 5M14 5h6v6h-5c0 3 1 4 3 5',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  heading: 'M5 5v14M13 5v14M5 12h8M17 9l2-2v12',
  undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  folder: 'M3 6h7l2 2h9v11H3z',
  spark: 'M12 3l1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z',
  robot: 'M7 8h10a2 2 0 0 1 2 2v7H5v-7a2 2 0 0 1 2-2ZM12 4v4M9 3h6M8 13h.01M16 13h.01M8 17h8',
  book: 'M4 4h7a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4zM20 4h-4a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h4z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  play: 'M8 5l11 7-11 7z',
  stop: 'M6 6h12v12H6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  send: 'M4 12 20 4l-7 16-2-7z',
  layers: 'M12 3 21 8l-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  alert: 'M12 3 2 21h20zM12 9v5M12 18h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4 4-7 8-7s8 3 8 7',
  calendarPlus: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M12 13v6M9 16h6',
  sparkles: 'M12 3l1.4 4.6L18 9l-4.6 1.4L12 15l-1.4-4.6L6 9l4.6-1.4zM18 15l.7 2.3L21 18l-2.3.7L18 21l-.7-2.3L15 18l2.3-.7z',
}

export function Icon({ name, size = 18, className = '' }) {
  const d = P[name] ?? P.info
  return (
    <svg className={`gz-icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export function IconButton({ icon, label, onClick, disabled, active, className = '' }) {
  return (
    <button type="button" className={`gz-iconbtn ${active ? 'is-on' : ''} ${className}`} title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} />
    </button>
  )
}

export function Modal({ title, subtitle, onClose, children, footer, width = 520, className = '' }) {
  // 用原生 <dialog> 的 top layer：页面内任何容器（含 container-type 形成的层叠上下文）都裁不到它。
  const ref = React.useRef(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    if (!el.open) el.showModal()
    return () => {
      if (el.open) el.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="gz-modal-shell"
      aria-label={typeof title === 'string' ? title : undefined}
      style={{ width: `min(${width}px, calc(100vw - 48px))` }}
      onCancel={event => {
        event.preventDefault()
        onClose?.()
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div className={`gz-modal ${className}`}>
        <header className="gz-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <IconButton icon="close" label="关闭" onClick={onClose} />
        </header>
        <div className="gz-modal-body">{children}</div>
        {footer ? <footer className="gz-modal-foot">{footer}</footer> : null}
      </div>
    </dialog>
  )
}

export function Confirm({ title = '确认操作', text, confirmLabel = '确认', tone = 'danger', onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose} width={440} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="button" className={`gz-btn ${tone === 'danger' ? 'is-danger' : 'is-primary'}`} onClick={onConfirm}>{confirmLabel}</button>
      </>
    )}>
      <p className="gz-confirm-text">{text}</p>
    </Modal>
  )
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`gz-field ${className}`}>
      <span className="gz-field-label">{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  )
}

export function StatusPill({ status, small }) {
  const meta = statusMeta(status)
  return <span className={`gz-pill tone-${meta.tone} ${small ? 'is-small' : ''}`}><i />{meta.label}</span>
}

export function Heat({ value = 3, onChange, readOnly }) {
  return (
    <span className={`gz-heat ${readOnly ? 'is-readonly' : ''}`} title={`热度 ${value}/5`}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" disabled={readOnly} aria-label={`热度 ${n}`} aria-pressed={n === value} className={(readOnly ? n <= value : n === value) ? 'is-on' : ''} onClick={() => onChange?.(n)}>
          {readOnly ? null : <i>{n}</i>}
        </button>
      ))}
      {readOnly ? null : <em>{value}<span>/5</span></em>}
    </span>
  )
}

export function Empty({ icon = 'spark', title, text, action }) {
  return (
    <div className="gz-empty">
      <span className="gz-empty-icon"><Icon name={icon} size={24} /></span>
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  )
}

export function Prose({ markdown, className = '' }) {
  return <div className={`gz-prose ${className}`} dangerouslySetInnerHTML={{ __html: renderHtmlBody(markdown) }} />
}

export function Toast() {
  const { toasts } = useDesk()
  if (!toasts.length) return null
  return (
    <div className="gz-toasts" role="status" aria-live="polite">
      {toasts.map(row => <div key={row.id} className={`gz-toast is-${row.kind}`}>{row.kind === 'error' ? <Icon name="alert" size={15} /> : <Icon name="check" size={15} />}<span>{row.text}</span></div>)}
    </div>
  )
}

export function Spinner({ label }) {
  return <span className="gz-spinner" role="status"><i />{label ? <span>{label}</span> : null}</span>
}

export function ProgressBar({ value = 0, tone = 'accent' }) {
  return <span className={`gz-progress tone-${tone}`}><i style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></span>
}

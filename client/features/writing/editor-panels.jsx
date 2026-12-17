import React from 'react'
import { outlineOf } from '../../../shared/markdown.js'
import { copyArticle, exportArticle, toast } from '../../desk.js'
import { Icon, Modal, Spinner } from '../../ui.jsx'
import { relativeDate } from '../../format.js'

export function BodyOutline({ body, onJump }) {
  const rows = outlineOf(body)
  return <section className="gz-body-outline">
    <div className="gz-write-section-head"><span>当前正文结构</span><em>{rows.length} 节</em></div>
    {!rows.length ? <p className="gz-muted gz-outline-empty">正文里出现 <code>## 小标题</code> 后，这里会自动生成结构。</p> :
    <ol className="gz-outline">
      {rows.map((row, index) => (
        <li key={`${row.text}-${index}`} className={row.level === 3 ? 'is-sub' : ''}>
          <button type="button" onClick={event => {
            event.currentTarget.closest('dialog.gz-team-wide')?.close()
            onJump(row.text)
          }}>
            <em>{String(index + 1).padStart(2, '0')}</em>
            <span>{row.text}</span>
          </button>
        </li>
      ))}
    </ol>}
  </section>
}

// 四件事各留一份结果：打开文章就能看见上次生成的，想换一版再点「重新生成」。
const ASSIST_TABS = [
  { key: 'outline', label: '结构', icon: 'layers', hint: '先出方案：中心句、小标题顺序、还要补哪些材料' },
  { key: 'title', label: '标题', icon: 'heading', hint: '按五个方向各给一个标题' },
  { key: 'digest', label: '摘要', icon: 'quote', hint: '三版 120 字以内的分享文案' },
  { key: 'draft', label: '初稿', icon: 'write', hint: '按当前结构展开成一篇' },
]

const ASSIST_TITLES = { outline: '写作方案', title: '标题候选', digest: '摘要候选', draft: '初稿' }

export function AssistantCard({ article, task, onTask, suggestion, onApply, onClear, onAsk, words, onOpenEditor }) {
  const stored = article.assist ?? {}
  const live = suggestion && suggestion.task === task ? suggestion : null
  const entry = live ?? stored[task] ?? null
  const tab = ASSIST_TABS.find(row => row.key === task) ?? ASSIST_TABS[0]
  const pending = Boolean(entry?.busy)
  const again = <button type="button" className="gz-btn is-small" onClick={() => onAsk(task)} disabled={pending}>重新生成</button>
  const tabs = (
    <div className="gz-assist-switch" role="tablist">
      {ASSIST_TABS.map(row => (
        <button
          type="button"
          key={row.key}
          role="tab"
          aria-selected={row.key === task}
          className={row.key === task ? 'is-on' : ''}
          onClick={() => onTask(row.key)}
        >
          <Icon name={row.icon} size={14} />{row.label}
          {stored[row.key] ? <i className="gz-assist-dot" aria-hidden="true" /> : null}
        </button>
      ))}
    </div>
  )
  if (!entry && task === 'draft' && words > 0) {
    return (
      <div className="gz-assist-card">
        {tabs}
        <div className="gz-assist-intro">
          <span className="gz-assist-mark"><Icon name="spark" size={18} /></span>
          <h3>正文里已经有 {words} 字</h3>
          <p>这里的「初稿」是写作助手另写的一版候选稿，采用前不会覆盖正文。编辑部流程写完的内容已经在正文排版里了；想改现有正文，直接去那边。</p>
          <div className="gz-assist-quick">
            <button type="button" onClick={() => onAsk(task)}><Icon name={tab.icon} size={14} />生成候选初稿</button>
            {onOpenEditor && <button type="button" onClick={onOpenEditor}>去正文排版</button>}
          </div>
        </div>
      </div>
    )
  }
  if (!entry) {
    return (
      <div className="gz-assist-card">
        {tabs}
        <div className="gz-assist-intro">
          <span className="gz-assist-mark"><Icon name="spark" size={18} /></span>
          <h3>还没有生成过{tab.label}</h3>
          <p>{tab.hint}。生成一次就留在这里，下次打开直接看到，不会自动覆盖正文。</p>
          <div className="gz-assist-quick">
            <button type="button" onClick={() => onAsk(task)}><Icon name={tab.icon} size={14} />生成{tab.label}</button>
          </div>
        </div>
      </div>
    )
  }
  if (pending) {
    return (
      <div className="gz-assist-card">
        {tabs}
        <div className="gz-assist-loading"><Spinner label={entry.label || '正在想…'} /><p>这一步会读你的风格档案和正文，通常需要十几秒。</p></div>
      </div>
    )
  }
  const { data, text, engine, warning, model, at } = entry
  return (
    <div className="gz-assist-card">
      {tabs}
      <div className="gz-suggestion">
        <header>
          <span>
            {ASSIST_TITLES[task] ?? '建议'}
            {at ? <small className="gz-assist-stamp">{relativeDate(at)}生成</small> : null}
          </span>
          {engine === 'local' ? <em>本地兜底</em> : <em><i />{model || '模型'}</em>}
        </header>
      {warning ? <p className="gz-warning"><Icon name="alert" size={14} />{warning}</p> : null}
      {task === 'outline' && data ? (
        <div className="gz-outline-result">
          {data.direction && <p>写作方向 · {data.direction}</p>}
          {data.digest && <p>暂定摘要 · {data.digest}</p>}
          {data.thesis ? <p className="gz-thesis">{data.thesis}</p> : null}
          {data.titles?.length ? <div className="gz-title-options">{data.titles.slice(0, 5).map((title, index) => <span key={index}>{title}</span>)}</div> : null}
          {data.structure?.length ? (
            <ol className="gz-structure">
              {data.structure.map((row, index) => (
                <li key={index}><b>{row.heading}</b>{row.points?.length ? <small>{row.points.join(' · ')}</small> : null}</li>
              ))}
            </ol>
          ) : null}
          {data.materials?.length ? <div className="gz-material-note"><span>需要你补的材料</span>{data.materials.map((row, index) => <p key={index}>· {row}</p>)}</div> : null}
          <div className="gz-suggestion-actions">
            <button type="button" className="gz-btn is-primary is-small" onClick={() => onApply('use-outline', data)}>采用这个结构</button>
            {again}
          </div>
        </div>
      ) : task === 'title' && data?.titles ? (
        <div className="gz-option-list">
          {(data.titles ?? []).map((row, index) => (
            <button type="button" key={index} onClick={() => onApply('use-title', typeof row === 'string' ? row : row.title)}>
              <span>{typeof row === 'string' ? row : row.title}</span>
              {row.angle ? <small>{row.angle}{row.reason ? ` · ${row.reason}` : ''}</small> : null}
            </button>
          ))}
          <div className="gz-suggestion-actions">{again}</div>
        </div>
      ) : task === 'digest' && data?.options ? (
        <div className="gz-option-list">
          {(data.options ?? []).map((row, index) => (
            <button type="button" key={index} onClick={() => onApply('use-digest', row)}><span>{row}</span></button>
          ))}
          <div className="gz-suggestion-actions">{again}</div>
        </div>
      ) : (
        <div className="gz-draft-result">
          <pre>{text || '这一版没有留下内容，重新生成一次试试。'}</pre>
          <div className="gz-suggestion-actions">
            <button type="button" className="gz-btn is-primary is-small" onClick={() => onApply('replace-draft', text)}>替换正文</button>
            <button type="button" className="gz-btn is-small" onClick={() => onApply('append-draft', text)}>追加到末尾</button>
            {again}
            <button type="button" className="gz-linkbtn" onClick={onClear}>清除</button>
          </div>
        </div>
      )}
    </div>
    </div>
  )
}

export function PublishDialog({ article, body, words, onClose, onMark, onSave }) {
  const run = async action => {
    try {
      await onSave()
      await action()
    } catch (error) {
      toast(error.message, 'error')
    }
  }
  const checks = [
    { ok: Boolean(article.title.trim()), label: '有标题', value: article.title.length > 64 ? `${article.title.length} 字，超过 64 字` : `${article.title.length} 字` },
    { ok: Boolean(article.digest?.trim()), label: '有摘要', value: article.digest?.length ? `${article.digest.length} / 120 字` : '公众号分享卡片会缺一段话' },
    { ok: words >= 500, label: '正文完整', value: `${words} 字` },
    { ok: Boolean(article.cover), label: '有封面', value: article.cover ? '已上传' : '建议 2.35:1，900 × 383' },
  ]
  return (
    <Modal title="发布前检查" subtitle="工作台不会直接连接公众号后台；复制排版后，在公众号编辑器里完成最后一步。" onClose={onClose} width={560} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>稍后</button>
        <button type="button" className="gz-btn is-primary" onClick={onMark}>标记为已发布</button>
      </>
    )}>
      <div className="gz-publish-checks">
        {checks.map(row => (
          <div key={row.label} className={row.ok ? 'is-ok' : 'is-warn'}>
            <span><Icon name={row.ok ? 'check' : 'alert'} size={15} />{row.label}</span>
            <small>{row.value}</small>
          </div>
        ))}
      </div>
      <div className="gz-publish-actions">
        <button type="button" className="gz-btn" onClick={() => run(async () => { await copyArticle(article.id, body); toast('已复制排版；图片请从导出文件夹上传') })}><Icon name="copy" size={15} />复制到公众号</button>
        <button type="button" className="gz-btn" onClick={() => run(async () => { const result = await exportArticle(article.id, true); toast(`已导出到 ${result.dir}`) })}><Icon name="folder" size={15} />导出文章与图片</button>
      </div>
      <p className="gz-muted gz-publish-note">公众号正文支持内联样式。标题、段落、引用会保留；相对路径的图片不会被微信抓取，需要手动上传。</p>
    </Modal>
  )
}

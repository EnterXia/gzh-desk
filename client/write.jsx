import { styleText } from '../shared/style-text.js'
import { REWRITE_DIRECTION } from '../shared/attachments.js'
import { articleDna, hasStyle } from '../shared/writing-style.js'
// 视图切换只改变显示区域。协作、自动保存和正文选区都保留在同一篇稿件内。
import React from 'react'
import { participation } from './activity.js'
import { Editorial } from './editorial.jsx'
import { compose } from './compose.js'

import { adoptDraft, applyEvent, restartFinalization, awaitingRewrite } from './pipeline.js'
import { journal } from './journal.js'
const AUTO_KEY = 'media-desk.autoCompose'
import { outlineOf, renderWechatBody, wordCount } from '../shared/markdown.js'
import {
  chatTurn, copyArticle, createArticle, saveArticleOps, exportArticle, openArticle, openDna,
  patchArticle, setDesk, toast, uploadImage, useDesk,
} from './desk.js'
import { Confirm, Empty, Icon, IconButton, Modal, Spinner } from './ui.jsx'
import { formatDate, readingTime, relativeDate, statusMeta } from './format.js'

function NoArticle({ inspect, onBrief }) {
  const { state } = useDesk()
  const [busy, setBusy] = React.useState(false)
  const [allowSearch,setAllowSearch] = React.useState(false)
  const articles = state?.articles ?? []
  const create = async (title = '未命名文章', brief = '', dispatch = false, attachments = [], topic = null) => {
    setBusy(true)
    try {
      onBrief({text:brief,dispatch,allowSearch,attachments})
      await createArticle({ title, status: 'drafting', topic })
    } catch (error) {
      onBrief(null)
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return <div className="gz-write">
    <div className="gz-studio-team">
      <Editorial session={{steps:{}}} articles={articles} inspect={inspect} showHistory={true}
        disabled={busy} saved={true} allowSearch={allowSearch} setAllowSearch={setAllowSearch} start={()=>create()} startWithSource={create}/>
    </div>
  </div>
}

function BodyOutline({ body, onJump }) {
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

function AssistantCard({ article, task, onTask, suggestion, onApply, onClear, onAsk, words, onOpenEditor }) {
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

function PublishDialog({ article, body, words, onClose, onMark, onSave }) {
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

function Editor({ article, inspect, initialBrief, temporary }) {
  const { state } = useDesk()
  const dnAs = state?.dnAs ?? []
  const [title, setTitle] = React.useState(article.title)
  const [body, setBody] = React.useState(article.body)
  const [digest, setDigest] = React.useState(article.digest ?? '')
  const [column, setColumn] = React.useState(article.column ?? '')
  const [tags, setTags] = React.useState((article.tags ?? []).join('、'))
  const [dnaId, setDnaId] = React.useState(article.dnaId ?? '')
  const dna = articleDna(state, { dnaId })
  const [preview, setPreview] = React.useState(false)
  const [publishing, setPublishing] = React.useState(false)
  const [saveState, setSaveState] = React.useState('saved')
  const [savedAt, setSavedAt] = React.useState(new Date(article.updatedAt))
  const [suggestion, setSuggestion] = React.useState(null)
  // 打开文章时落在有结果的那一页：上次生成过的，先给人看。
  const [task, setTask] = React.useState(() => ['outline', 'title', 'digest', 'draft'].find(key => article.assist?.[key]) ?? 'outline')
  const [messages, setMessages] = React.useState([])
  const [input, setInput] = React.useState('')
  const [panel, setPanel] = React.useState('team')
  const [toolsOpen, setToolsOpen] = React.useState(false)
  const [info, setInfo] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [uploading, setUploading] = React.useState(false)
  const officeLocked = Boolean(busy || uploading || saveState !== 'saved')
  React.useLayoutEffect(()=>{
    if (!officeLocked) return
    setDesk({officeLocked:true})
    return ()=>setDesk({officeLocked:false})
  },[officeLocked])
  const [assistDirection, setAssistDirection] = React.useState('')
  const [direction, setDirection] = React.useState(initialBrief?.text ?? '')
  const [attachments,setAttachments] = React.useState(initialBrief?.attachments ?? [])
  const launchOnce = React.useRef(initialBrief?.dispatch)
  const [allowSearch,setAllowSearch] = React.useState(initialBrief?.allowSearch ?? false)
  const [session,setSession] = React.useState({steps:{}})
  const [pendingTopic,setPendingTopic] = React.useState(undefined)
  const [loaded,setLoaded] = React.useState(false)
  const [prefs,setPrefs] = React.useState(() => {
    try {
      const { mode = 'standard', manual = false } = JSON.parse(localStorage.getItem(AUTO_KEY+'.prefs')) ?? {}
      return { mode, manual }
    }
    catch { return {mode:'standard'} }
  })
  const configure = patch => {
    const next = {...prefs,...patch}
    setPrefs(next)
    try { localStorage.setItem(AUTO_KEY+'.prefs',JSON.stringify(next)) } catch {}
  }
  const revision = JSON.stringify([article.updatedAt, dna?.id, dna?.updatedAt])
  const [previousOpen,setPreviousOpen] = React.useState(false)
  const rewriting = awaitingRewrite(session, revision, body)
  const topicLocked = Boolean(body.trim())
  const resumableTopicChange = !temporary && revision === session.revision &&
    ['paused','error','stopped'].includes(session.phase)
  const applyTopic = async topic => {
    setBusy('topic')
    try {
      await patchArticle(article.id,{topic},topic ? '选择热点' : '移除热点')
      toast(topic ? '热点背景已更新，写作时会带入这组素材' : '已移除热点背景')
    }
    catch (error) { toast(error.message,'error') }
    finally { setBusy('') }
  }
  const changeTopic = async topic => {
    if (JSON.stringify(topic ?? null) === JSON.stringify(article.topic ?? null)) return
    if (topicLocked) { toast('正文已开始，热点已锁定；如需更换热点，请新建一篇文章', 'warn'); return }
    if (resumableTopicChange) { setPendingTopic({topic}); return }
    await applyTopic(topic)
  }
  React.useEffect(() => {
    let alive = true
    journal(article.id).then(data => {
      if (alive && data?.schema === 1) {
        setSession(data)
        setAttachments(data.attachments ?? [])
      }
    }).catch(()=>toast('本机无法读取协作记录','warn')).finally(()=>{ if (alive) setLoaded(true) })
    return () => { alive=false }
  },[article.id])
  const warned = React.useRef(false)
  React.useEffect(() => {
    if (!session.phase || temporary) return
    let snapshot = ['running','saving'].includes(session.phase) ? {...session,phase:'stopped'} : session
    if (snapshot.steps.fact?.advisory && !snapshot.steps.fact.ended && !snapshot.steps.fact.failure) {
      snapshot = {...snapshot,steps:{...snapshot.steps,fact:{...snapshot.steps.fact,failure:'事实提示尚未保存，成稿不受影响'}}}
    }
    journal(article.id,snapshot).catch(()=>{
      if (!warned.current) toast('本机无法保存协作记录，关闭前请保留成稿','warn')
      warned.current=true
    })
  },[article.id,session,temporary])
  const advisor = React.useRef(null)
  React.useEffect(()=>()=>advisor.current?.abort(),[article.id])
  const activeRun = React.useRef(null)
  React.useLayoutEffect(() => () => { activeRun.current?.abort() },
    [article.id, article.updatedAt, title, body, digest, column, tags, dnaId, dna?.id, dna?.updatedAt])

  const acceptCurrent = async () => {
    if (busy || !loaded || saveState !== 'saved') return
    setBusy('adopt')
    try {
      await saveArticleOps([adoptDraft(article, session, revision)], { label: '采用本轮正文' })
      setSession(prev => ({ ...prev, phase: 'done', checkpoint: null, error: null }))
      setSuggestion(null)
      toast('已写入正文，标题和摘要未变，可撤销')
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const generateArticle = async (resume = false, keepBody = false, finishOnly = false) => {
    if (busy || !loaded || saveState !== 'saved' || (resume && revision !== session.revision)) return
    const run = new AbortController()
    setPreviousOpen(false)
    setPreview(false)
    advisor.current?.abort()
    let advise
    const base = finishOnly ? restartFinalization(session, revision) : resume ? session : {
      schema:1, leader:true, allowSearch, activity:participation(session), steps:{}, revision, ...prefs, approved:[],
      direction:direction.trim() || (article.topic ? '围绕所选热点和切入点成文，结合提供的素材。' : attachments.some(row=>row.text) ? REWRITE_DIRECTION : ''), attachments,
    }
    const approved = base.checkpoint ? [...base.approved,base.checkpoint] : base.approved
    const keepRound = keepBody ? base.round ?? 0 : base.keepRound
    setSession({...base,planFirst:!!base.leader,approved,keepRound,phase:'running',checkpoint:null,error:null})
    activeRun.current = run
    setBusy('compose')
    setSuggestion(null)
    const setPhase = (phase,error,checkpoint) => setSession(prev => ({...prev,phase,error,checkpoint}))
    try {
      const ops = await compose(article,base.direction,payload=>chatTurn(payload,run.signal),event=>{
        run.signal.throwIfAborted()
        setSession(prev=>applyEvent(prev,event))
      },{ afterSave:fn=>{ advise=fn }, attachments:base.attachments, leader:base.leader, allowSearch:base.allowSearch, mode:base.mode, manual:base.manual, approved, keepRound, finishOnly:base.finishOnly, resume:base.steps, signal:run.signal })
      run.signal.throwIfAborted()
      activeRun.current = null
      setPhase('saving')
      await saveArticleOps(ops, { label: base.finishOnly ? '补跑定稿' : '一键成文' })
      setPhase('done')
      if (advise) {
        advisor.current = run
        void advise().catch(error=>{ if (!run.signal.aborted) toast(error.message,'warn') })
      }
      setTask('title')
      toast(base.finishOnly ? '标题和摘要已更新，正文未改动' : '标题、摘要和正文已写入，可撤销')
    } catch (error) {
      if (run.signal.aborted) {
        setPhase('stopped')
        toast('协作已停止，未写入成稿')
      } else {
        if (error.checkpoint) setPhase('paused',null,error.checkpoint)
        else setPhase('error', error.message)
      }
    } finally {
      activeRun.current = null
      setBusy('')
    }
  }
  React.useEffect(()=>{
    if (!loaded || !launchOnce.current || session.phase || busy || saveState!=='saved') return
    launchOnce.current=false
    generateArticle()
  },[loaded,busy,saveState,session.phase])
  const editor = React.useRef(null)
  const textarea = React.useRef(null)
  const fileInput = React.useRef(null)
  const coverInput = React.useRef(null)
  const lastSaved = React.useRef({
    title: article.title, body: article.body, digest: article.digest ?? '',
    column: article.column ?? '', tags: (article.tags ?? []).join('、'), dnaId: article.dnaId ?? '',
  })

  const words = rewriting ? 0 : wordCount(body)
  const statusOptions = ['draft', 'drafting', 'review', 'ready', 'published'].map(key => ({ key, label: statusMeta(key).label }))
  const titleStatus = title.length > 64 ? 'is-bad' : title.length > 48 ? 'is-warn' : ''
  const dnaLabel = styleText(dna?.name) || '未指定风格'

  React.useEffect(() => {
    setTitle(article.title)
    setBody(article.body)
    setDigest(article.digest ?? '')
    setColumn(article.column ?? '')
    setTags((article.tags ?? []).join('、'))
    setDnaId(article.dnaId ?? '')
    setSuggestion(null)
    setMessages([])
    setPreview(false)
    setSaveState('saved')
    lastSaved.current = {
      title: article.title, body: article.body, digest: article.digest ?? '',
      column: article.column ?? '', tags: (article.tags ?? []).join('、'), dnaId: article.dnaId ?? '',
    }
  }, [article.id])

  // 撤销、外部修改或另一处打开同一篇时，把变化同步回编辑器；本地有未保存输入时不覆盖。
  const draftPatch = () => ({
    title, body, digest, column,
    tags: tags.split(/[、,，\s]+/).map(word => word.trim()).filter(Boolean).slice(0, 6),
    dnaId: dnaId || null,
  })

  React.useEffect(() => {
    const last = lastSaved.current
    const localClean = title === last.title && body === last.body && digest === last.digest &&
      column === last.column && tags === last.tags && dnaId === last.dnaId
    const externalChanged = title !== article.title || body !== article.body || digest !== (article.digest ?? '') ||
      column !== (article.column ?? '') || tags !== (article.tags ?? []).join('、') || dnaId !== (article.dnaId ?? '')
    if (!localClean || !externalChanged) return
    setTitle(article.title)
    setBody(article.body)
    setDigest(article.digest ?? '')
    setColumn(article.column ?? '')
    setTags((article.tags ?? []).join('、'))
    setDnaId(article.dnaId ?? '')
    lastSaved.current = {
      title: article.title, body: article.body, digest: article.digest ?? '',
      column: article.column ?? '', tags: (article.tags ?? []).join('、'), dnaId: article.dnaId ?? '',
    }
  }, [article.updatedAt])

  React.useEffect(() => {
    const last = lastSaved.current
    if (title === last.title && body === last.body && digest === last.digest &&
      column === last.column && tags === last.tags && dnaId === last.dnaId) {
      setSaveState(value=>value==='dirty' ? 'saved' : value)
      return
    }
    setSaveState('dirty')
    const timer = setTimeout(async () => {
      setSaveState('saving')
      try {
        const payload = draftPatch()
        await patchArticle(article.id, payload)
        lastSaved.current = { ...payload, tags }
        setSaveState('saved')
        setSavedAt(new Date())
      } catch (error) {
        setSaveState('error')
        toast(`保存失败：${error.message}`, 'error')
      }
    }, 900)
    return () => clearTimeout(timer)
  }, [article.id, title, body, digest, column, tags, dnaId])

  const flush = () => {
    if (saveState === 'dirty') saveNow().catch(error => toast(`保存失败：${error.message}`, 'error'))
  }

  React.useEffect(() => {
    const onKey = event => {
      if (!editor.current?.getClientRects().length) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveNow().catch(error => toast(`保存失败：${error.message}`, 'error'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [article.id, title, body, digest, column, tags, dnaId])

  const saveNow = async (patch = {}) => {
    setSaveState('saving')
    const payload = { ...draftPatch(), ...patch }
    try { await patchArticle(article.id, payload) }
    catch (error) { setSaveState('error'); throw error }
    lastSaved.current = { ...payload, tags: payload.tags.join('、') }
    setSaveState('saved')
    setSavedAt(new Date())
  }

  // 等正文挂载、稿件信息弹窗关闭后再恢复光标，预览页也能直接跳转。
  const pendingJump = React.useRef(null)
  const jump = text => {
    pendingJump.current = text
    setInfo(false)
    setPanel('editor')
    setPreview(false)
  }
  React.useLayoutEffect(() => {
    if (info || preview || panel !== 'editor' || !pendingJump.current) return
    const text = pendingJump.current
    pendingJump.current = null
    const el = textarea.current
    const index = body.indexOf(text)
    if (!el || index < 0) return
    el.focus()
    el.setSelectionRange(index, index + text.length)
    el.scrollTop = index / Math.max(1, body.length) * el.scrollHeight
  }, [body, info, panel, preview])

  const wrap = (before, after, fallback) => {
    const el = textarea.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = body.slice(start, end) || fallback
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`
    setBody(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  const insertBlock = text => {
    const el = textarea.current
    const at = el?.selectionStart ?? body.length
    const before = body.slice(0, at)
    const need = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''
    const next = `${before}${need}${text}\n${body.slice(at)}`
    setBody(next)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + need.length + text.length + 1, at + need.length + text.length + 1) })
  }

  const uploadInline = async file => {
    if (!file?.type?.startsWith('image/')) return
    setUploading(true)
    try {
      const data = await uploadImage(file)
      insertBlock(`![${file.name.replace(/\.[^.]+$/, '')}](${data.src})`)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setUploading(false)
    }
  }

  const uploadCover = async file => {
    if (!file?.type?.startsWith('image/')) return
    setUploading(true)
    try {
      const data = await uploadImage(file)
      await saveArticleOps([{ type: 'article.cover', id: article.id, cover: data.src }], { label: '更换封面' })
      if (data.width && data.height) {
        const ratio = data.width / data.height
        if (Math.abs(ratio - 2.35) > 0.25) toast(`封面比例 ${ratio.toFixed(2)}:1，公众号头图建议 2.35:1（900 × 383）`, 'warn')
      }
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setUploading(false)
    }
  }

  const ask = async (task, overrides = {}) => {
    if (busy) return
    if (!dna) toast('当前没有风格档案，建议先建立或选择一份；助手仍会按通用写法工作。', 'warn')
    setBusy(task)
    setSuggestion({ busy: true, task, label: task === 'draft' ? '正在写初稿' : task === 'polish' ? '正在润色' : task === 'continue' ? '正在续写' : '正在想' })
    try {
      const data = await chatTurn({
        articleId: article.id,
        task,
        message: overrides.message ?? input,
        history: messages.map(row => ({ role: row.role, text: row.text })),
        direction: overrides.direction ?? assistDirection,
        outline: overrides.outline,
      })
      setSuggestion({ ...data, task })
      if (task === 'chat') {
        const reply = data.data?.reply || data.raw || '（没有返回内容）'
        setMessages(rows => [...rows, { role: 'user', text: overrides.message ?? input }, { role: 'assistant', text: reply }])
        setInput('')
      } else {
        // 存下来：下次打开这篇文章直接看到这一版，而不是又跑一次模型。
        try {
          await saveArticleOps([{
            type: 'article.assist',
            id: article.id,
            task,
            entry: { engine: data.engine, model: data.model, warning: data.warning, data: data.data, text: data.text },
          }], { label: '保存助手结果' })
        } catch (error) {
          toast(error.message, 'error')
        }
      }
    } catch (error) {
      toast(error.message, 'error')
      setSuggestion(null)
    } finally {
      setBusy('')
    }
  }

  const askTask = next => {
    setTask(next)
    return ask(next)
  }

  const clearAssist = async () => {
    try {
      await saveArticleOps([{ type: 'article.assist', id: article.id, task, entry: null }], { label: '清除助手结果' })
      setSuggestion(null)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const send = () => {
    const text = input.trim()
    if (!text || busy) return
    ask('chat', { message: text })
  }

  const applySuggestion = async (action, payload) => {
    // 初稿一旦进了正文，就把那一份存稿清掉：两份一模一样的正文只会让人分不清哪份是新的。
    const dropDraft = () => {
      saveArticleOps([{ type: 'article.assist', id: article.id, task: 'draft', entry: null }], { label: '清除助手结果' }).catch(() => {})
    }
    if (['use-outline', 'replace-draft', 'append-draft', 'use-draft'].includes(action)) {
      setPreview(false)
      setPanel('editor')
    }
    if (action === 'use-outline') {
      const headings = (payload.structure ?? []).map(row => `## ${row.heading}\n\n`).join('\n')
      if (!body.trim()) setBody(`${headings}\n`)
      else insertBlock(headings.trimEnd())
      if (!digest && payload.thesis) setDigest(payload.thesis.slice(0, 120))
      toast('结构已放进正文，按你的材料继续填。')
      return
    }
    if (action === 'use-title') {
      setTitle(String(payload).slice(0, 64))
      toast('标题已替换')
      return
    }
    if (action === 'use-digest') {
      setDigest(String(payload).slice(0, 120))
      toast('摘要已替换')
      return
    }
    if (action === 'replace-draft') {
      setBody(String(payload))
      setSuggestion(null)
      dropDraft()
      toast('正文已替换，可撤销找回')
      return
    }
    if (action === 'append-draft') {
      setBody(`${body.replace(/\s+$/, '')}\n\n${String(payload)}`)
      setSuggestion(null)
      dropDraft()
      toast('已追加到正文末尾')
      return
    }
    if (action === 'use-draft') {
      setBody(String(payload))
      setSuggestion(null)
      dropDraft()
      toast('正文已替换')
    }
  }

  const saveTags = async () => {
    const next = tags.split(/[、,，\s]+/).map(word => word.trim()).filter(Boolean).slice(0, 6)
    await saveNow({ column, tags: next, dnaId: dnaId || null })
  }

  const markPublished = async () => {
    try {
      await saveNow()
      await saveArticleOps([{ type: 'article.publish', id: article.id }], { label: '标记已发布' })
      setPublishing(false)
      toast('已标记为发布。记得录入数据。')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const copy = async () => {
    try {
      await saveNow()
      await copyArticle(article.id)
      toast('已复制排版；图片请从导出文件夹上传')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const assistantPanel = (
    <aside className="gz-assist">
      <div className="gz-assist-scroll">
        <AssistantCard
          article={article}
          task={task}
          onTask={setTask}
          suggestion={suggestion}
          onApply={applySuggestion}
          onAsk={askTask}
          onClear={clearAssist}
          words={words}
          onOpenEditor={() => setPanel('editor')}
        />
        {messages.length ? (
          <div className="gz-chat-log">
            {messages.map((row, index) => (
              <div key={index} className={`gz-chat-msg is-${row.role}`}>
                <span>{row.role === 'user' ? '你' : '助手'}</span>
                <p>{row.text}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="gz-assist-composer">
        <textarea
          rows={3}
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send() } }}
          placeholder="问一句，或让助手改一段…"
        />
        <div className="gz-composer-foot">
          <input value={assistDirection} onChange={event => setAssistDirection(event.target.value)} placeholder="这次的要求（可选）" aria-label="写作要求" />
          <IconButton icon="send" label="发送" onClick={send} disabled={!input.trim() || Boolean(busy)} />
        </div>
        <small>Enter 发送 · Shift + Enter 换行</small>
      </div>
    </aside>
  )

  return (
    <div ref={editor} className="gz-write" data-view={panel}>
      <div className="gz-studio-bar">
        <div className="gz-write-switcher">
          <Icon name="articles" size={16} />
          <select value="" title={article.title} onChange={event => openArticle(event.target.value)} aria-label="切换文章">
            <option value="" disabled hidden>{article.title || '切换文章'}</option>
            {state.articles.map(row => <option key={row.id} value={row.id}>{row.id === article.id ? '✓ ' : ''}{row.title || '未命名'}</option>)}
          </select>
          <IconButton icon="plus" label="新建文章" onClick={async () => { try { await createArticle({ title: '未命名文章', status: 'drafting' }) } catch (error) { toast(error.message, 'error') } }} />
        </div>

        <nav aria-label="写作视图">
          {[
            ['team', 'spark', '编辑部'],
            ['editor', 'write', body.trim() ? '正文排版' : '手动起草'],
          ].map(([key, icon, label]) => (
            <button key={key} type="button" aria-pressed={panel === key} onClick={() => {
              setPanel(key)
              if (key === 'team') {
                setToolsOpen(false)
              }
            }}>
              <Icon name={icon} size={15} />{label}
              {key === 'team' && busy === 'compose' && <i aria-label="协作中" />}
              {key === 'editor' && words > 0 && <small>{words} 字</small>}
            </button>
          ))}
        </nav>
        <button type="button" className="gz-btn is-small" disabled={rewriting} onClick={() => setInfo(true)}><Icon name="settings" size={14} />稿件信息</button>
      </div>
      {info && <Modal title="稿件信息" onClose={() => setInfo(false)} width={490}>
        <div className="gz-write-left">
          {body.trim() && <div className="gz-write-section">
            <BodyOutline body={body} onJump={jump} />
          </div>}

          <div className="gz-write-section">
            <div className="gz-write-section-head"><span>文章信息</span></div>
            <div className="gz-write-meta">
              <label><span>栏目</span><input value={column} onChange={event => setColumn(event.target.value)} onBlur={saveTags} placeholder="观察 / 工具与方法" maxLength={40} /></label>
              <label><span>标签</span><input value={tags} onChange={event => setTags(event.target.value)} onBlur={saveTags} placeholder="AI、工作流" /></label>
              <label><span>风格档案</span><select value={dnaId} onChange={event => { setDnaId(event.target.value); saveNow({ dnaId: event.target.value || null }) }}><option value="">跟随当前风格档案</option>{dnAs.map(row => <option key={row.id} value={row.id}>{styleText(row.name)}</option>)}</select></label>
              <label className="is-block"><span>摘要</span><textarea rows={3} value={digest} onChange={event => setDigest(event.target.value)} onBlur={flush} maxLength={120} placeholder="分享卡片上的那段话" /></label>
              <div className="gz-digest-count"><span className={digest.length > 120 ? 'is-bad' : ''}>{digest.length} / 120</span></div>
            </div>
          </div>

          <div className="gz-write-section">
            <div className="gz-write-section-head"><span>封面</span><em>2.35 : 1</em></div>
            <button type="button" className="gz-cover-upload" onClick={() => coverInput.current?.click()} disabled={uploading}>
              {article.cover ? <img src={article.cover} alt="封面" /> : <span><Icon name="image" size={20} /><b>上传头图</b><small>建议 900 × 383</small></span>}
              {uploading ? <i className="gz-cover-busy"><Spinner /></i> : null}
            </button>
            <input ref={coverInput} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={event => uploadCover(event.target.files?.[0])} />
            {article.cover ? <button type="button" className="gz-linkbtn" onClick={() => saveArticleOps([{ type: 'article.cover', id: article.id, cover: null }], { label: '移除封面' })}>移除封面</button> : null}
            <p className="gz-hint">头图不会自动生成；上传后随文章一起导出到 images/。</p>
          </div>

          <div className="gz-write-left-foot">
            <span>创建于 {formatDate(article.createdAt)}</span>
            <span>{temporary ? '空白稿尚未保存' : '最近保存 ' + formatDate(savedAt, true)}</span>
          </div>
        </div>
        <details><summary>查看风格档案详情</summary>
          <div className="gz-assist-dna">
            {dna ? (
              <>
                <div className="gz-dna-mini">
                  <span className="gz-dna-mini-mark"><Icon name="dna" size={18} /></span>
                  <div><b>{styleText(dna.name)}</b><small>{dna.sources.length} 篇语料 · {dna.quality?.passed ?? 0}/{dna.quality?.checks?.length ?? 5} 项通过</small></div>
                </div>
                <div className="gz-dna-mini-stats">
                  <div><span>平均句长</span><b>{dna.stats?.avgSentence ?? '—'}</b></div>
                  <div><span>短句占比</span><b>{dna.stats?.shortRatio != null ? `${Math.round(dna.stats.shortRatio)}%` : '—'}</b></div>
                  <div><span>常用词</span><b>{dna.stats?.topWords?.slice(0, 3).map(row => row.word).join(' / ') || '—'}</b></div>
                </div>
                <p className="gz-muted">写作时会把六层风格文档 和写作总纲 一起交给模型，只学写法，不搬事实。</p>
                <button type="button" className="gz-btn is-small" onClick={() => openDna(dna.id)}>进入蒸馏实验室</button>
              </>
            ) : (
              <Empty icon="dna" title="还没有可用的风格档案" text="先从历史文章里蒸馏一份，写作助手会明显更像你。" />
            )}
          </div>
        </details>
      </Modal>}
      <header hidden={rewriting || (panel === 'team' && !toolsOpen)} className="gz-editor-head">
        <textarea rows={1} className={`gz-title-input ${titleStatus}`} value={title} onChange={event => setTitle(event.target.value.replace(/\n/g, ' '))} onBlur={flush} placeholder="工作标题" maxLength={120} aria-label="文章标题" />
        <div className="gz-editor-meta">
          <select value={article.status} onChange={async event => { try { await saveArticleOps([{ type: 'article.update', id: article.id, patch: { status: event.target.value } }], { label: '修改文章状态' }) } catch (error) { toast(error.message, 'error') } }}>
            {statusOptions.map(row => <option key={row.key} value={row.key}>{row.label}</option>)}
          </select>
          {words > 0 && <span>约 {readingTime(words)} 分钟</span>}
          <span className={`gz-save-state is-${saveState}`}>{saveState === 'saving' ? '保存中…' : saveState === 'dirty' ? '未保存' : saveState === 'error' ? '保存失败' : temporary ? '空白稿不保存' : '已保存'}</span>
          <span className="gz-editor-spacer" />
          <button type="button" className="gz-dna-badge" onClick={() => setInfo(true)} title={styleText(dna?.name) || '选择风格档案'}><Icon name="dna" size={13} />{dnaLabel}</button>
          {panel === 'editor' && body.trim() && <>
            <button type="button" className="gz-btn is-small" onClick={copy}><Icon name="copy" size={14} />复制</button>
            <button type="button" className="gz-btn is-small" onClick={async () => { await saveNow().catch(error => toast(error.message, 'error')); setPublishing(true) }}><Icon name="external" size={14} />发布</button>
          </>}
        </div>
      </header>

      <div className="gz-studio-team" hidden={panel !== 'team'}>
        <Editorial articles={state.articles} current={article.id} inspect={inspect}
          bodyOutline={!rewriting && body.trim() ? <BodyOutline body={body} onJump={jump} /> : null}
          showHistory={false} styleName={hasStyle(dna) ? dnaLabel : null} session={session} acceptCurrent={acceptCurrent} start={generateArticle} prefs={prefs} configure={configure}
          dnaId={dnaId} dnAs={dnAs} onDnaChange={next => { setDnaId(next ?? ''); saveNow({ dnaId: next ?? null }).catch(error => toast(error.message, 'error')) }}
          topic={article.topic} onTopic={changeTopic} topicLocked={topicLocked}
          attachments={attachments} onAttachments={setAttachments}
          direction={direction} onDirection={setDirection} allowSearch={allowSearch} setAllowSearch={setAllowSearch}
          assistant={rewriting ? null : assistantPanel} toolsOpen={!rewriting && toolsOpen} onToolsOpen={setToolsOpen}
          canResume={revision===session.revision} disabled={!loaded || Boolean(busy)}
          stop={() => activeRun.current?.abort()} saved={saveState === 'saved'} />
      </div>
      <section className="gz-editor" hidden={panel !== 'editor'}>
        {rewriting ? (
          <div className="gz-rewrite-pending">
            <Icon name="write" size={26}/>
            <strong role="status">{session.phase==='running' ? '正在重新成文' : session.phase==='saving' ? '新稿保存中' :
              session.phase==='paused' ? '新稿等待确认' : '新稿尚未完成'}</strong>
            <p>成稿后会在这里显示。上一版已保留。</p>
            <button className="gz-btn is-primary" onClick={()=>{ setToolsOpen(false); setPanel('team') }}>返回编辑部</button>
            <button className="gz-linkbtn" onClick={()=>setPreviousOpen(true)}>查看上一版</button>
            {previousOpen && <Modal title="上一版 · 只读" onClose={()=>setPreviousOpen(false)} width={680}>
              <h3>{title}</h3>
              <div className="gz-previous-copy">{body}</div>
            </Modal>}
          </div>
        ) : preview ? (
          <div className="gz-preview-wrap">
            <div className="gz-preview-head"><span>公众号预览</span><button type="button" className="gz-linkbtn" onClick={() => setPreview(false)}>回到编辑</button></div>
            <div className="gz-phone">
              <div className="gz-phone-bar"><i /><span>{(state.profile?.name || '公众号')} · 预览</span><i /></div>
              <div className="gz-phone-body" dangerouslySetInnerHTML={{ __html: renderWechatBody(body) }} />
            </div>
          </div>
        ) : (
          <div className="gz-editor-body">
            <div className="gz-editor-toolbar" role="toolbar" aria-label="正文格式">
              <IconButton icon="heading" label="小标题" onClick={() => insertBlock('## 小标题')} />
              <IconButton icon="bold" label="加粗" onClick={() => wrap('**', '**', '重点')} />
              <IconButton icon="italic" label="斜体" onClick={() => wrap('*', '*', '强调')} />
              <span className="gz-toolbar-sep" />
              <IconButton icon="quote" label="引用" onClick={() => insertBlock('> 引用的那句话')} />
              <IconButton icon="list" label="列表" onClick={() => insertBlock('- 第一点\n- 第二点')} />
              <IconButton icon="link" label="链接" onClick={() => wrap('[', '](https://)', '链接文字')} />
              <IconButton icon="image" label="插入图片" onClick={() => fileInput.current?.click()} disabled={uploading} />
              <span className="gz-toolbar-sep" />
              <button type="button" className="gz-view-toggle" onClick={() => setPreview(true)}><Icon name="eye" size={15} />预览</button>
              <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { uploadInline(event.target.files?.[0]); event.target.value = '' }} />
            </div>
            <textarea
              ref={textarea}
              className="gz-textarea" aria-label="文章正文"
              value={body}
              onChange={event => setBody(event.target.value)}
              onBlur={flush}
              onPaste={event => {
                const file = [...(event.clipboardData?.items ?? [])].find(item => item.type.startsWith('image/'))?.getAsFile()
                if (file) {
                  event.preventDefault()
                  uploadInline(file)
                }
              }}
              onDrop={event => {
                const file = event.dataTransfer?.files?.[0]
                if (file?.type?.startsWith('image/')) {
                  event.preventDefault()
                  uploadInline(file)
                }
              }}
              placeholder={'从这里开始写。\n\n用 ## 分小节；用 > 写引用；图片可以直接粘贴或拖进来。'}
              spellCheck="false"
            />
            <footer className="gz-editor-foot">
              <span><kbd>⌘</kbd><kbd>S</kbd> 保存</span>
              <span>Markdown 写作 · 复制时自动转公众号内联样式</span>
              <span className="gz-editor-spacer" />
              <button type="button" className="gz-linkbtn" onClick={() => textarea.current?.focus()}>回到正文</button>
            </footer>
          </div>
        )}
      </section>

      {publishing ? <PublishDialog article={{ ...article, title, digest, cover: article.cover }} body={body} words={words} onClose={() => setPublishing(false)} onMark={markPublished} onSave={saveNow} /> : null}
      {pendingTopic !== undefined && <Confirm
        title={pendingTopic.topic ? '更换热点背景' : '移除热点背景'}
        text="这篇稿件还有可继续的写作流程。热点素材改变后需要重新开始写作流程；标题和摘要不会被改动。"
        confirmLabel={pendingTopic.topic ? '更换热点' : '移除热点'}
        tone="primary"
        onClose={() => setPendingTopic(undefined)}
        onConfirm={() => { const topic = pendingTopic.topic; setPendingTopic(undefined); applyTopic(topic) }} />}
    </div>
  )
}

export function WritePage() {
  const { state, activeArticleId, officeVisit, pendingArticle } = useDesk()
  const article = pendingArticle ?? state?.articles.find(row => row.id === activeArticleId) ?? null
  // 新建空白稿同步切换编辑器，要求和附件必须在切换前就可读取。
  const brief = React.useRef(null)
  React.useEffect(()=>{ if (article) brief.current = null }, [article?.id])
  const inspect = openArticle
  if (!article) return <NoArticle key={officeVisit} onBrief={value=>{brief.current=value}} inspect={inspect} />
  return <Editor temporary={!!pendingArticle} initialBrief={brief.current} key={article.id} article={article} inspect={inspect} />
}

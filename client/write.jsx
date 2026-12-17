import { useArticleDraft } from './features/writing/use-article-draft.js'
import { BodyOutline, AssistantCard, PublishDialog } from './features/writing/editor-panels.jsx'
import { styleText } from '../shared/style-text.js'
import { REWRITE_DIRECTION } from '../shared/attachments.js'
import { articleDna, hasStyle, writingRevision } from '../shared/writing-style.js'
// 视图切换只改变显示区域。协作、自动保存和正文选区都保留在同一篇稿件内。
import React from 'react'
import { participation } from './activity.js'
import { Editorial } from './editorial.jsx'
import { clearWritingWatch, loadWriting, startWriting, stopWriting } from './features/writing/jobs.js'

import { adoptDraft, restartFinalization, awaitingRewrite } from './pipeline.js'
import { journal } from './journal.js'
const AUTO_KEY = 'media-desk.autoCompose'
import { renderWechatBody, wordCount } from '../shared/markdown.js'
import {
  chatTurn, copyArticle, createArticle, saveArticleOps, openArticle, openDna,
  setDesk, toast, uploadImage, useDesk,
} from './desk.js'
import { Confirm, Empty, Icon, IconButton, Modal, Spinner } from './ui.jsx'
import { formatDate, readingTime, statusMeta } from './format.js'

function NoArticle({ inspect, onBrief }) {
  const { state, writingJobs } = useDesk()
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
      {Object.entries(writingJobs).map(([id, job]) => (
        <button key={id} className="gz-btn is-small" onClick={() => {
          if (job.pending) setDesk({ activeArticleId: id, pendingArticle: job.pending, view: 'write' })
          else inspect(id)
        }}>{job.active ? '查看后台协作' : '查看协作记录'} · {job.pending?.title || articles.find(row => row.id === id)?.title || '临时稿'}</button>
      ))}
      <Editorial session={{steps:{}}} articles={articles} inspect={inspect} showHistory={true}
        disabled={busy} saved={true} allowSearch={allowSearch} setAllowSearch={setAllowSearch} start={()=>create()} startWithSource={create}/>
    </div>
  </div>
}

function Editor({ article, inspect, initialBrief, temporary }) {
  const { state, writingJobs } = useDesk()
  const job = writingJobs[article.id]
  const dnAs = state?.dnAs ?? []
  const editor = React.useRef(null)
  const {
    title, setTitle, body, setBody, digest, setDigest, column, setColumn,
    tags, setTags, dnaId, setDnaId, saveState, savedAt, saveNow, flush, saveFields,
  } = useArticleDraft(article, editor)
  const dna = articleDna(state, { dnaId })
  const [preview, setPreview] = React.useState(false)
  const [publishing, setPublishing] = React.useState(false)
  const [suggestion, setSuggestion] = React.useState(null)
  // 打开文章时落在有结果的那一页：上次生成过的，先给人看。
  const [task, setTask] = React.useState(() => ['outline', 'title', 'digest', 'draft'].find(key => article.assist?.[key]) ?? 'outline')
  const [messages, setMessages] = React.useState([])
  const [input, setInput] = React.useState('')
  const [panel, setPanel] = React.useState('team')
  const [toolsOpen, setToolsOpen] = React.useState(false)
  const [info, setInfo] = React.useState(false)
  const [action, setBusy] = React.useState('')
  const busy = job?.active ? 'compose' : action
  const [uploading, setUploading] = React.useState(false)
  const officeLocked = Boolean(action || uploading || saveState !== 'saved')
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
  const revision = writingRevision(article, dna)
  const [previousOpen,setPreviousOpen] = React.useState(false)
  const rewriting = awaitingRewrite(session, revision, body)
  const topicLocked = Boolean(body.trim())
  const resumableTopicChange = !temporary && revision === session.revision &&
    ['paused','error','stopped'].includes(session.phase)
  const applyTopic = async topic => {
    setBusy('topic')
    try {
      await saveFields({topic},topic ? '选择热点' : '移除热点')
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
    loadWriting(article.id).then(data => {
      if (alive && data?.schema === 1) {
        setSession(data)
        setDirection(data.direction ?? '')
        setAttachments(data.attachments ?? [])
      }
    }).catch(() => toast('无法读取协作记录', 'warn')).finally(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [article.id])
  React.useEffect(() => {
    if (job?.session) {
      setSession(job.session)
      if (job.session.phase === 'done') setTask('title')
      if (!temporary && !job.active && job.pending) clearWritingWatch(article.id)
    }
  }, [job, temporary, article.id])

  const acceptCurrent = async () => {
    if (busy || !loaded || saveState !== 'saved') return
    setBusy('adopt')
    try {
      await saveArticleOps([adoptDraft(article, session, revision)], { label: '采用本轮正文' })
      const accepted = { ...session, adopted: true, phase: 'done', checkpoint: null, error: null }
      clearWritingWatch(article.id)
      setSession(accepted)
      await journal(article.id, accepted).catch(() => toast('无法缓存采用记录', 'warn'))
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
    setPreviousOpen(false)
    setPreview(false)
    const base = finishOnly ? restartFinalization(session, revision) : resume ? session : {
      schema:1, leader:true, allowSearch, activity:participation(session), steps:{}, revision, ...prefs, approved:[],
      direction:direction.trim() || (article.topic ? '围绕所选热点和切入点成文，结合提供的素材。' : attachments.some(row=>row.text) ? REWRITE_DIRECTION : ''), attachments,
    }
    setBusy('starting')
    setSuggestion(null)
    try {
      const next = await startWriting(article.id, temporary ? article : undefined, base, keepBody)
      setSession(next)
      toast('编辑部已开始协作，可以离开写作页')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }
  React.useEffect(()=>{
    if (!loaded || !launchOnce.current || session.phase || busy || saveState!=='saved') return
    launchOnce.current=false
    generateArticle()
  },[loaded,busy,saveState,session.phase])
  const textarea = React.useRef(null)
  const fileInput = React.useRef(null)
  const coverInput = React.useRef(null)
  const words = rewriting ? 0 : wordCount(body)
  const statusOptions = ['draft', 'drafting', 'review', 'ready', 'published'].map(key => ({ key, label: statusMeta(key).label }))
  const titleStatus = title.length > 64 ? 'is-bad' : title.length > 48 ? 'is-warn' : ''
  const dnaLabel = styleText(dna?.name) || '未指定风格'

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
      await saveFields({ cover: data.src }, '更换封面')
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
              <label><span>风格档案</span><select value={dnaId} onChange={event => { setDnaId(event.target.value); saveNow({ dnaId: event.target.value || null }).catch(error => toast(error.message, 'error')) }}><option value="">跟随当前风格档案</option>{dnAs.map(row => <option key={row.id} value={row.id}>{styleText(row.name)}</option>)}</select></label>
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
            {article.cover ? <button type="button" className="gz-linkbtn" onClick={() => saveFields({ cover: null }, '移除封面').catch(error => toast(error.message, 'error'))}>移除封面</button> : null}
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
          <select value={article.status} onChange={async event => { try { await saveFields({ status: event.target.value }, '修改文章状态') } catch (error) { toast(error.message, 'error') } }}>
            {statusOptions.map(row => <option key={row.key} value={row.key}>{row.label}</option>)}
          </select>
          {words > 0 && <span>约 {readingTime(words)} 分钟</span>}
          <span className={`gz-save-state is-${saveState}`}>{saveState === 'saving' ? '保存中…' : saveState === 'dirty' ? '未保存' : saveState === 'error' ? '保存失败' : temporary ? '空白稿不保存' : '已保存'}</span>
          <span className="gz-editor-spacer" />
          <button type="button" className="gz-dna-badge" onClick={() => setInfo(true)} title={styleText(dna?.name) || '选择风格档案'}><Icon name="dna" size={13} />{dnaLabel}</button>
          {panel === 'editor' && body.trim() && <>
            <button type="button" className="gz-btn is-small" onClick={copy}><Icon name="copy" size={14} />复制</button>
            <button type="button" className="gz-btn is-small" onClick={async () => { try { await saveNow(); setPublishing(true) } catch (error) { toast(error.message, 'error') } }}><Icon name="external" size={14} />发布</button>
          </>}
        </div>
      </header>

      <div className="gz-studio-team" hidden={panel !== 'team'}>
        <Editorial articles={state.articles} current={article.id} article={article} inspect={inspect}
          bodyOutline={!rewriting && body.trim() ? <BodyOutline body={body} onJump={jump} /> : null}
          showHistory={false} styleName={hasStyle(dna) ? dnaLabel : null} session={session} acceptCurrent={acceptCurrent} start={generateArticle} prefs={prefs} configure={configure}
          dnaId={dnaId} dnAs={dnAs} onDnaChange={next => { setDnaId(next ?? ''); saveNow({ dnaId: next ?? null }).catch(error => toast(error.message, 'error')) }}
          topic={article.topic} onTopic={changeTopic} topicLocked={topicLocked}
          attachments={attachments} onAttachments={setAttachments}
          direction={direction} onDirection={setDirection} allowSearch={allowSearch} setAllowSearch={setAllowSearch}
          assistant={rewriting ? null : assistantPanel} toolsOpen={!rewriting && toolsOpen} onToolsOpen={setToolsOpen}
          canResume={revision===session.revision} disabled={!loaded || Boolean(busy)}
          stop={() => stopWriting(article.id)} saved={saveState === 'saved'} />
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

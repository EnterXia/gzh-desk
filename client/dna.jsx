import { guideSections } from './guide.js'
import { renderHtmlBlocks } from '../shared/markdown.js'
import { styleText } from '../shared/style-text.js'
import { Workroom } from './workroom.jsx'
//  DNA 页：语料进、六层出。所有文档都留在本地，导出后可以带走。
import React from 'react'
import {
  addDnaSources, cancelDna, classifyDomain, createDna, deleteDna, dispatchOps, exportDna,
  openDna, pollDna, reanalyzeDna, removeDnaSource, runDna, toast, useDesk,
} from './desk.js'
import { Empty, Field, Icon, Modal, ProgressBar, Prose, Spinner } from './ui.jsx'
import { formatDate, formatNumber } from './format.js'
import { corpusKey, readCorpus, skipNote } from '../src/corpus.js'

const LAYERS = [
  { key: 'l1', no: '01', name: '语言风格', hint: '句长、节奏、标点、词的选择' },
  { key: 'l2', no: '02', name: '文章结构', hint: '开头、推进、转折、结尾' },
  { key: 'l3', no: '03', name: '选题逻辑', hint: '写什么、什么时候写、不写什么' },
  { key: 'l4', no: '04', name: '素材策略', hint: '证据、引用、图片与数据的用法' },
  { key: 'l5', no: '05', name: '认知框架', hint: '反复处理的问题与核心判断' },
  { key: 'l6', no: '06', name: '视觉风格', hint: '排版、配图、字号与留白' },
  { key: 'writing', no: '∑', name: '写作总纲', hint: '4000 字以内的写作总纲' },
]

const STAGE_LABEL = {
  prepare: '整理语料与本地统计',
  read: '读稿：逐篇通读全文',
  l1: '蒸馏：语言风格',
  l2: '蒸馏：文章结构',
  l3l5: '蒸馏：选题、素材与认知',
  profile: '归纳领域与读者',
  l6: '蒸馏：视觉风格',
  writing: '汇总写作总纲',
  done: '完成',
}
// 按钮上用的短名：横幅那一行放不下「蒸馏：视觉风格」这种全称。
const STAGE_SHORT = {
  read: '读稿',
  l1: '语言层',
  l2: '结构层',
  l3l5: '选题与认知',
  profile: '领域与读者',
  l6: '视觉层',
  writing: '写作总纲',
}
// 老记录没有 failedStages 字段，从 error 文本（如 `l6: 视觉层退回了本地统计`）里认。
function failedStageKeys(dna) {
  if (Array.isArray(dna?.failedStages)) return dna.failedStages
  return [...new Set(
    String(dna?.error ?? '')
      .split('；')
      .map(row => row.split(':')[0].trim())
      .filter(row => STAGE_LABEL[row] && row !== 'done'),
  )]
}

function CreateDnaDialog({ onClose }) {
  const [form, setForm] = React.useState({ name: '', account: '', language: 'zh', start: true })
  const [sources, setSources] = React.useState([])
  const [paste, setPaste] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const [stage, setStage] = React.useState('')
  const fileRef = React.useRef(null)
  const dirRef = React.useRef(null)
  const update = key => event => setForm(row => ({ ...row, [key]: event.target.value }))

  const readFiles = async files => {
    if (!files.length) return
    setReading(true)
    try {
      const { rows, skipped } = await readCorpus(files, new Set(sources.map(corpusKey)))
      if (rows.length) setSources(current => [...current, ...rows])
      const note = skipNote(skipped)
      if (!rows.length) toast(note ? `没找到能用的文章，跳过了 ${note}` : '没找到能用的文章（支持 .md / .txt / .html）', 'error')
      else if (note) toast(`加入 ${rows.length} 篇，跳过 ${note}`)
    } catch (error) {
      toast(`读取语料失败：${error?.message ?? error}`, 'error')
    } finally {
      setReading(false)
    }
  }

  const addPaste = () => {
    const chunks = paste.split(/\n\s*---\s*\n/).map(text => text.trim()).filter(Boolean)
    if (!chunks.length) return
    setSources(rows => [...rows, ...chunks.map((text, index) => ({
      name: `粘贴-${rows.length + index + 1}.md`,
      title: (text.match(/^#\s+(.+)$/m)?.[1] || text.split('\n').find(Boolean)?.slice(0, 40) || `未命名文章 ${index + 1}`).slice(0, 120),
      text,
      date: '',
    }))])
    setPaste('')
  }

  const submit = async event => {
    event.preventDefault()
    if (!form.name.trim()) return toast('先给这份 DNA 起个名字', 'error')
    if (!sources.length) return toast('至少导入一篇文章，建议 20 篇以上', 'error')
    setBusy(true)
    try {
      setStage('正在保存语料…')
      const dna = await createDna({
        ...form,
        name: form.name.trim(),
        account: form.account.trim(),
        sources: sources.map(row => ({ ...row, text: row.text, date: row.date || '' })),
      })
      if (form.start) {
        setStage('正在启动蒸馏…')
        try { await runDna(dna.id) } catch (error) {
          onClose()
          toast('DNA 已保存，启动蒸馏失败：'+error.message,'error')
          return
        }
        onClose()
        toast('已开始蒸馏。可以留在这个页面看进度。')
      } else {
        onClose()
        toast('DNA 已保存，可在详情里开始蒸馏。')
      }
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
      setStage('')
    }
  }

  return (
    <Modal title="新建 DNA" subtitle="导入作者的历史文章，按六层框架蒸馏写法。原文只留在本机。" onClose={onClose} width={720} footer={(
      <>
        <span className="gz-modal-foot-note">{sources.length} 篇 · {formatNumber(sources.reduce((sum, row) => sum + row.text.length, 0))} 字</span>
        <button type="button" className="gz-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="submit" form="dna-create" className="gz-btn is-primary" disabled={busy}>{busy ? stage || '处理中…' : '建立并开始蒸馏'}</button>
      </>
    )}>
      <form id="dna-create" className="gz-form" onSubmit={submit}>
        <div className="gz-form-grid">
          <Field label="DNA 名称">
            <input value={form.name} onChange={update('name')} placeholder="例如：山窗札记" maxLength={60} required />
          </Field>
          <Field label="公众号 / 作者">
            <input value={form.account} onChange={update('account')} placeholder="山窗札记" maxLength={40} />
          </Field>
        </div>
        <p className="gz-form-note">领域和读者不用填。蒸馏时 AI 会从这些文章里归纳出来，之后显示在 DNA 详情页顶部。</p>

        <div className="gz-corpus-box">
          <div className="gz-corpus-head">
            <div><b>历史文章语料</b><small>直接选整个文件夹，或者挑几篇；支持 .md / .txt / .html，建议 20 篇以上。</small></div>
            <div className="gz-corpus-acts">
              <button type="button" className="gz-btn is-small" onClick={() => dirRef.current?.click()} disabled={reading}><Icon name="folder" size={14} />{reading ? '读取中…' : '选择文件夹'}</button>
              <button type="button" className="gz-btn is-small" onClick={() => fileRef.current?.click()} disabled={reading}><Icon name="upload" size={14} />选择文件</button>
            </div>
            <input ref={dirRef} type="file" hidden multiple webkitdirectory="" directory="" onChange={event => { readFiles([...event.target.files]); event.target.value = '' }} />
            <input ref={fileRef} type="file" hidden multiple accept=".md,.markdown,.txt,.html,.htm,text/plain,text/markdown,text/html" onChange={event => { readFiles([...event.target.files]); event.target.value = '' }} />
          </div>
          {sources.length ? (
            <div className="gz-corpus-list">
              {sources.map((row, index) => (
                <div key={`${row.name}-${index}`}>
                  <span>{row.title}</span>
                  <small>{row.text.length} 字{row.date ? ` · ${row.date}` : ''}</small>
                  <button type="button" className="gz-linkbtn is-danger" onClick={() => setSources(rows => rows.filter((_, i) => i !== index))}>移除</button>
                </div>
              ))}
            </div>
          ) : <p className="gz-muted gz-corpus-empty">还没有语料。可以先选几篇最像「你」的文章。</p>}
          <div className="gz-paste-box">
            <textarea rows={4} value={paste} onChange={event => setPaste(event.target.value)} placeholder="也可以直接粘贴一篇或多篇文章。多篇之间用单独一行 --- 分隔。" />
            <button type="button" className="gz-btn is-small" onClick={addPaste} disabled={!paste.trim()}>加入语料</button>
          </div>
        </div>

        <label className="gz-check">
          <input type="checkbox" checked={form.start} onChange={event => setForm(row => ({ ...row, start: event.target.checked }))} />
          <span><b>保存后立即开始蒸馏</b><small>会调用当前写作模型：先逐篇通读全文，再分五层蒸馏；失败时保留本地统计层。</small></span>
        </label>
      </form>
    </Modal>
  )
}

function AddSourcesDialog({ dna, onClose }) {
  const [sources, setSources] = React.useState([])
  const [paste, setPaste] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const fileRef = React.useRef(null)
  const dirRef = React.useRef(null)
  const readFiles = async files => {
    if (!files.length) return
    setReading(true)
    try {
      const { rows, skipped } = await readCorpus(files, new Set(sources.map(corpusKey)))
      if (rows.length) setSources(current => [...current, ...rows])
      const note = skipNote(skipped)
      if (!rows.length) toast(note ? `没找到能用的文章，跳过了 ${note}` : '没找到能用的文章（支持 .md / .txt / .html）', 'error')
      else if (note) toast(`加入 ${rows.length} 篇，跳过 ${note}`)
    } catch (error) {
      toast(`读取语料失败：${error?.message ?? error}`, 'error')
    } finally {
      setReading(false)
    }
  }
  const addPaste = () => {
    const chunks = paste.split(/\n\s*---\s*\n/).map(text => text.trim()).filter(Boolean)
    setSources(rows => [...rows, ...chunks.map((text, index) => ({ name: `粘贴-${rows.length + index + 1}.md`, title: (text.match(/^#\s+(.+)$/m)?.[1] || text.slice(0, 40)).slice(0, 120), text, date: '' }))])
    setPaste('')
  }
  const submit = async () => {
    if (!sources.length) return toast('还没有选择文章', 'error')
    setBusy(true)
    try {
      await addDnaSources(dna.id, sources)
      await reanalyzeDna(dna.id)
      onClose()
      toast('语料已加入，并重算了本地统计。要更新六层文档，请再运行一次蒸馏。')
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="补充语料" subtitle={`加入《${styleText(dna.name)}》，建议每篇都带标题和日期。`} onClose={onClose} width={640} footer={(
      <>
        <span className="gz-modal-foot-note">{sources.length} 篇新语料</span>
        <button type="button" className="gz-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="gz-btn is-primary" onClick={submit} disabled={busy}>{busy ? '保存中…' : '加入语料'}</button>
      </>
    )}>
      <div className="gz-form">
        <div className="gz-corpus-head">
          <div><b>选择文章文件</b><small>.md / .txt / .html，可以整个文件夹一起加</small></div>
          <div className="gz-corpus-acts">
            <button type="button" className="gz-btn is-small" onClick={() => dirRef.current?.click()} disabled={reading}><Icon name="folder" size={14} />{reading ? '读取中…' : '选择文件夹'}</button>
            <button type="button" className="gz-btn is-small" onClick={() => fileRef.current?.click()} disabled={reading}><Icon name="upload" size={14} />选择文件</button>
          </div>
          <input ref={dirRef} type="file" hidden multiple webkitdirectory="" directory="" onChange={event => { readFiles([...event.target.files]); event.target.value = '' }} />
          <input ref={fileRef} type="file" hidden multiple accept=".md,.markdown,.txt,.html,.htm,text/plain,text/markdown,text/html" onChange={event => { readFiles([...event.target.files]); event.target.value = '' }} />
        </div>
        {sources.length ? <div className="gz-corpus-list">{sources.map((row, index) => <div key={index}><span>{row.title}</span><small>{row.text.length} 字</small><button type="button" className="gz-linkbtn is-danger" onClick={() => setSources(rows => rows.filter((_, i) => i !== index))}>移除</button></div>)}</div> : null}
        <div className="gz-paste-box">
          <textarea rows={5} value={paste} onChange={event => setPaste(event.target.value)} placeholder="或粘贴文章；多篇之间用单独一行 --- 分隔。" />
          <button type="button" className="gz-btn is-small" onClick={addPaste} disabled={!paste.trim()}>加入</button>
        </div>
      </div>
    </Modal>
  )
}

function LayerGuide({ markdown, tab }) {
  const sections = React.useMemo(()=>guideSections(markdown,tab),[markdown,tab])
  const [open,setOpen] = React.useState([])
  const id = React.useId()
  const all = open.length === sections.length
  return <div className="gz-guide">
    <div className="gz-guide-tools">
      <span>目录 · {sections.length} 节</span>
      <button type="button" onClick={()=>setOpen(all ? [] : sections.map((_,i)=>i))}>
        {all ? '全部收起' : '全部展开'}
      </button>
    </div>
    {sections.map(({title,blocks},i)=>{
      const expanded = open.includes(i)
      const target = id+'-'+i
      return <section key={target}>
        <h3><button type="button" aria-expanded={expanded} aria-controls={target}
          onClick={()=>setOpen(prev=>prev.includes(i) ? prev.filter(n=>n!==i) : [...prev,i])}>
          <small>{String(i+1).padStart(2,'0')}</small>{title}
          <Icon name="chevronDown" size={15}/>
        </button></h3>
        <div id={target} hidden={!expanded} className="gz-prose gz-dna-prose"
          dangerouslySetInnerHTML={{__html:renderHtmlBlocks(blocks)}} />
      </section>
    })}
  </div>
}

function LayerEditor({ id, current, layer, onClose }) {
  const initial = styleText(layer.markdown)
  const [draft,setDraft] = React.useState(initial)
  const [mode,setMode] = React.useState('edit')
  const [saving,setSaving] = React.useState(false)
  const [error,setError] = React.useState('')
  const [confirm,setConfirm] = React.useState('')
  const dirty = draft !== initial
  const restore = mode === 'generated'
  const text = restore ? styleText(layer.generated.markdown) : draft
  const chars = Array.from(text.replace(/\s/g,'')).length
  const close = () => {
    if (saving) return
    if (dirty) setConfirm('discard')
    else onClose()
  }
  const save = async () => {
    if (saving || !text.trim() || (!restore && !dirty)) return
    if (restore && confirm!=='restore') return setConfirm('restore')
    setSaving(true)
    setError('')
    try {
      await dispatchOps([{
        type:'style.edit', id, key:current.key, expectedUpdatedAt:layer.updatedAt,
        original:layer.markdown, markdown:draft, restore,
      }], {label:(restore ? '采用生成版 · ' : '编辑 · ')+current.name})
      toast(current.name+'已更新')
      onClose()
    } catch (err) {
      setError(err.message)
      setConfirm('')
      setSaving(false)
    }
  }
  return <Modal title={'编辑'+current.name} className="gz-layer-editor" width={740} onClose={close}
    subtitle="保存后用于写作和审稿。重新蒸馏时保留手动版，可在这里查看并采用生成版。"
    footer={confirm ? <>
      <span className="gz-modal-foot-note">{confirm==='discard' ? '放弃尚未保存的修改？' : '采用生成版会替换本层的手动修改。'}</span>
      <button type="button" className="gz-btn" disabled={saving} onClick={()=>setConfirm('')}>返回</button>
      <button type="button" className="gz-btn is-danger" disabled={saving} onClick={confirm==='discard' ? onClose : save}>{confirm==='discard'?'放弃修改':'确认采用'}</button>
    </> : <>
      <span className="gz-modal-foot-note">{chars} 字{current.key==='writing' && chars>4000 ? ' · 建议精简至 4000 字以内' : ''}</span>
      <button type="button" className="gz-btn" onClick={close} disabled={saving}>取消</button>
      <button type="button" className="gz-btn is-primary" onClick={save} disabled={saving || !text.trim() || (!restore && !dirty)}>
        {saving ? '保存中…' : restore ? '采用生成版' : '保存修改'}
      </button>
    </>}>
    <div className="gz-tabs">
      {[['edit','编辑'],['preview','预览'],['generated','生成版']].map(([key,label])=>
        (key!=='generated' || layer.generated) && <button key={key} type="button" className={mode===key?'is-on':''}
          aria-pressed={mode===key} disabled={saving} onClick={()=>{setConfirm('');setMode(key)}}>{label}</button>)}
    </div>
    <div hidden={mode!=='edit'}>
      <p className="gz-hint">用「## 小标题」划分可折叠章节，标题下方直接写内容。</p>
      <textarea aria-label={current.name+'内容'} value={draft} onChange={e=>{setConfirm('');setDraft(e.target.value)}}
        disabled={saving} onKeyDown={e=>{
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='s') { e.preventDefault(); save() }
        }}/>
    </div>
    {mode!=='edit' && <Prose className="gz-layer-preview" markdown={text}/>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}

function DnaDetail({ dna, tab, setTab, section }) {
  const { dnaJobs, state } = useDesk()
  const job = dnaJobs[dna.id]
  const running = job?.status === 'running' || dna.status === 'running'
  const progress = running ? (job ?? dna.progress ?? {}) : null
  const rawWarning = !running
    ? (job?.warnings?.length ? job.warnings.map(row => row.message).join('；') : dna.error || '')
    : ''
  const warning = /no API key/i.test(rawWarning)
    ? '未配置模型 API Key。请先在 DSH「设置 → 模型」填入 DEEPSEEK_API_KEY，或继续使用本地统计。'
    : rawWarning
  const readCheck = dna.quality?.checks?.find(row => row.id === 'read')
  const failedStages = failedStageKeys(dna)
  const failedLabel = failedStages.length === 1
    ? (STAGE_SHORT[failedStages[0]] ?? failedStages[0])
    : `${failedStages.length} 层`
  const [adding, setAdding] = React.useState(false)
  const [removing, setRemoving] = React.useState(null)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [editing,setEditing] = React.useState(null)
  const [exportInfo, setExportInfo] = React.useState(null)

  const layer = dna.layers?.[tab]
  const markdown = styleText(layer?.markdown).replace(/^#\s+.*\n+/, '')
  const current = LAYERS.find(row => row.key === tab)
  const quality = dna.quality ?? { checks: [], passed: 0 }
  const stats = dna.stats ?? {}

  const start = async () => {
    setBusy('run')
    try { await runDna(dna.id) } catch (error) { toast(error.message, 'error') } finally { setBusy('') }
  }
  // 只重跑失败的那几层：读稿按内容哈希走缓存，已经读过的文章不会再花一次模型。
  const refill = async () => {
    if (!failedStages.length) return
    setBusy('refill')
    try {
      await runDna(dna.id, failedStages)
      toast(`正在补蒸${failedStages.length === 1 ? failedLabel : `这 ${failedStages.length} 层`}，别的层不动`)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }
  const cancel = async () => {
    try { await cancelDna(dna.id) } catch (error) { toast(error.message, 'error') }
  }
  const exportAll = async () => {
    setBusy('export')
    try {
      const data = await exportDna(dna.id, false)
      setExportInfo(data)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }
  const activate = async () => {
    try { await dispatchOps([{ type: 'activeDna', id: dna.id }], { label: '切换 DNA' }); toast('之后的写作会使用这份 DNA') } catch (error) { toast(error.message, 'error') }
  }
  const removeSource = async () => {
    try {
      await removeDnaSource(dna.id, removing.id)
      await reanalyzeDna(dna.id)
      setRemoving(null)
      toast('语料已移除，本地统计已更新')
    } catch (error) {
      toast(error.message, 'error')
    }
  }
  const removeDna = async () => {
    try {
      await deleteDna(dna.id)
      setConfirmDelete(false)
      toast('DNA 已删除')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  return (
    <div className="gz-dna-detail">
      <header className="gz-dna-head">
        <div className="gz-dna-head-main">
          <span className="gz-eyebrow">蒸馏实验室 · {dna.sources.length} 篇语料</span>
          <h1>{styleText(dna.name)}</h1>
          <p>{[dna.domain, dna.niche, dna.audience ? `写给 ${dna.audience}` : ''].filter(Boolean).join(' · ') || '领域与读者待归纳'}</p>
          <div className="gz-dna-head-actions">
            <button type="button" className="gz-btn is-small" onClick={() => setAdding(true)}><Icon name="plus" size={14} />补充语料</button>
            <button type="button" className="gz-btn is-small" onClick={exportAll} disabled={busy === 'export'}><Icon name="download" size={14} />{busy === 'export' ? '导出中…' : '导出'}</button>
            <button type="button" className="gz-btn is-small" onClick={activate} disabled={state.activeDnaId===dna.id}><Icon name="target" size={14} />{state.activeDnaId===dna.id ? '当前使用' : '设为当前'}</button>
            <button type="button" className="gz-linkbtn is-danger" onClick={() => setConfirmDelete(true)}>删除</button>
          </div>
        </div>
        <div className="gz-dna-score">
          <span>成熟度</span>
          <b>{quality.passed ?? 0}<small> / {quality.checks?.length ?? 5}</small></b>
          <ProgressBar value={((quality.passed ?? 0) / Math.max(1, quality.checks?.length ?? 5)) * 100} />
          <em>{dna.engine === 'model' ? '模型蒸馏' : dna.engine === 'mixed' ? '模型 + 本地' : '本地统计'}</em>
        </div>
      </header>

      {warning ? (
        <div className="gz-dna-warning">
          <Icon name="alert" size={16} />
          <div>
            <b>{dna.warn || (readCheck && !readCheck.ok ? '有几篇语料没读出结构' : '这一轮有部分内容退回了本地统计')}</b>
            <span title={warning}>{warning}</span>
          </div>
          <div className="gz-dna-warning-foot">
            <small>
              {readCheck && !readCheck.ok
                ? `已读完 ${readCheck.value}；补蒸只重跑这一层，读过的文章走缓存不会重读。`
                : '补蒸只重跑失败的那层，其余五层的内容保持不动。'}
            </small>
            {failedStages.length ? (
              <button
                type="button"
                className="gz-btn is-small"
                disabled={Boolean(busy)}
                onClick={refill}
              >
                {failedStages.length === 1 ? `补蒸${failedLabel}` : `补蒸 ${failedLabel}`}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {running ? (
        <div className="gz-dna-progress">
          <div><Spinner label={progress.label || STAGE_LABEL[progress.stage] || '处理中'} /><span>{progress.message || progress.label || STAGE_LABEL[progress.stage] || '正在读语料…'}</span></div>
          <ProgressBar value={progress.total ? Math.round(((progress.index ?? 0) / progress.total) * 100) : (progress.percent ?? 10)} />
          <button type="button" className="gz-btn is-small" onClick={cancel}><Icon name="stop" size={13} />取消</button>
        </div>
      ) : null}

      {exportInfo ? (
        <div className="gz-export-banner">
          <Icon name="check" size={16} />
          <div><b>已导出 {exportInfo.files?.length ?? 0} 个文件</b><span>{exportInfo.dir}</span></div>
          <button type="button" className="gz-linkbtn" onClick={() => setExportInfo(null)}>收起</button>
        </div>
      ) : null}

      <div className="gz-dna-grid" data-section={section}>
        <div className="gz-dna-main">
          <div className="gz-dna-tabs">
            {LAYERS.map(row => (
              <button key={row.key} type="button" className={tab === row.key ? 'is-on' : ''} onClick={() => setTab(row.key)}>
                <em>{row.no}</em>{row.name}
              </button>
            ))}
          </div>
          <section className="gz-dna-doc">
            <header>
              <div><h2>{current?.name}</h2></div>
              <nav aria-label="分层操作">
                {layer && <button type="button" className="gz-btn is-small" onClick={()=>setEditing({layer,current})} disabled={running || Boolean(busy)}><Icon name="edit" size={14}/>编辑</button>}
                <button type="button" className="gz-btn is-small" onClick={start} disabled={running || Boolean(busy)}>{running ? '蒸馏中…' : dna.layers?.[current?.key] ? '重新蒸馏' : '开始蒸馏'}</button>
              </nav>
            </header>
            {layer ? (
              <>
                <div className="gz-doc-meta"><span>{layer.engine === 'manual' ? '手动修改' : layer.engine === 'model' ? '模型生成' : '本地统计'}</span><span>更新于 {formatDate(layer.updatedAt, true)}</span>{layer.chars ? <span>{layer.chars} 字</span> : null}</div>
                <LayerGuide key={tab+'-'+layer.updatedAt} tab={tab} markdown={markdown}/>
              </>
            ) : (
              <Empty icon="dna" title="这一层还没有内容" text={running ? '正在生成这一层…' : '点「开始蒸馏」，模型会结合语料和本地统计生成。'} />
            )}
          </section>
        </div>

        <aside className="gz-dna-side">
          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>本地统计</h2><span>不调用模型</span></div>
            <div className="gz-dna-figures">
              <div><span>篇数</span><b>{stats.articles ?? dna.sources.length}</b></div>
              <div><span>总字数</span><b>{formatNumber(stats.totalWords ?? 0)}</b></div>
              <div><span>平均句长</span><b>{stats.avgSentence ?? '—'}</b></div>
              <div><span>短句占比</span><b>{stats.shortRatio != null ? `${Math.round(stats.shortRatio)}%` : '—'}</b></div>
              <div><span>小标题/篇</span><b>{stats.headings ?? '—'}</b></div>
              <div><span>配图/篇</span><b>{stats.imagesPerArticle ?? '—'}</b></div>
              <div><span>已读全文</span><b>{quality.profileCount ?? 0}/{dna.sources.length}</b></div>
              <div><span>证据原句</span><b>{quality.quoteCount ?? 0} 句</b></div>
              <div><span>证据校验</span><b>{quality.quoteCount ? `${quality.quotePass ?? 0}%` : '—'}</b></div>
              <div><span>看过配图</span><b>{quality.imageArticles ? `${quality.imageArticles} 篇` : '—'}</b></div>
            </div>
            {stats.topWords?.length ? <div className="gz-word-cloud">{stats.topWords.slice(0, 12).map(row => <span key={row.word} style={{ fontSize: `${11 + Math.min(7, row.docs)}px` }}>{row.word}</span>)}</div> : null}
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>蒸馏检查</h2><span>{quality.passed}/{quality.checks?.length ?? 5}</span></div>
            <div className="gz-checks">
              {(quality.checks ?? []).map(row => (
                <div key={row.id} className={`gz-check ${row.ok ? 'is-ok' : 'is-warn'}`}>
                  <span><Icon name={row.ok ? 'check' : 'alert'} size={14} />{styleText(row.label)}</span>
                  <small>{row.value}</small>
                </div>
              ))}
            </div>
            <p className="gz-hint">未通过不等于失败，但会直接影响写作时 DNA 的有效性。语料少于 20 篇时，建议只把它当参考。</p>
          </div>

          <div className="gz-panel gz-side-panel">
            <div className="gz-panel-head"><h2>语料</h2><span>{dna.sources.length} 篇</span></div>
            <div className="gz-source-list">
              {dna.sources.length ? dna.sources.map(source => (
                <div key={source.id} className="gz-source-row">
                  <span className="gz-source-icon"><Icon name="articles" size={14} /></span>
                  <div><b>{source.title || source.name}</b><small>{source.date || '日期未填'} · {formatNumber(source.words || source.text?.length || 0)} 字{source.images ? ` · ${source.images} 图` : ''}{source.demo ? ' · 示例' : ''}</small>
                    {source.articleType || source.structurePattern ? <small className="gz-source-meta">{source.articleType || source.type}{source.hookType ? ` · ${source.hookType}` : ''}{source.structurePattern ? ` · ${source.structurePattern}` : ''}</small> : null}
                  </div>
                  <button type="button" className="gz-linkbtn is-danger" onClick={() => setRemoving(source)}>移除</button>
                </div>
              )) : <p className="gz-muted">还没有语料。</p>}
            </div>
          </div>
        </aside>
      </div>

      {editing && <LayerEditor id={dna.id} {...editing} onClose={()=>setEditing(null)}/>}
      {adding ? <AddSourcesDialog dna={dna} onClose={() => setAdding(false)} /> : null}
      {removing ? (
        <Modal title="移除这篇语料？" onClose={() => setRemoving(null)} width={440} footer={(
          <>
            <button type="button" className="gz-btn" onClick={() => setRemoving(null)}>取消</button>
            <button type="button" className="gz-btn is-danger" onClick={removeSource}>移除</button>
          </>
        )}>
          <p className="gz-confirm-text">《{removing.title || removing.name}》会从语料库移除。已生成的层不会自动重写，重新蒸馏后才会反映。</p>
        </Modal>
      ) : null}
      {confirmDelete ? (
        <Modal title="删除这份 DNA？" onClose={() => setConfirmDelete(false)} width={460} footer={(
          <>
            <button type="button" className="gz-btn" onClick={() => setConfirmDelete(false)}>取消</button>
            <button type="button" className="gz-btn is-danger" onClick={removeDna}>删除</button>
          </>
        )}>
          <p className="gz-confirm-text">六层文档、写作总纲 和语料副本都会被删除，无法从撤销里恢复。建议先导出。</p>
        </Modal>
      ) : null}
    </div>
  )
}

function dnaStatus(row,job) {
  if (job?.status==='running' || row.status==='running') return STAGE_LABEL[job?.stage ?? row.progress?.stage] || '蒸馏中'
  if (row.status==='error' || job?.status==='failed') return '蒸馏失败'
  if (row.stale) return '语料已变更'
  if (row.progress?.stage==='cancelled') return '已取消'
  if (row.warnings?.length) return '有待检查项'
  if (row.engine==='model' || row.completedAt) return '已蒸馏'
  return '本地统计'
}

function DnaLibrary({rows, query, setQuery, create, classifying, classify}) {
  const {state,dnaJobs} = useDesk()
  return <section className="gz-dna-library" aria-label="DNA 列表">
    <header><h2>我的 DNA</h2><small>{rows.length} 份</small></header>
    {state.dnAs.length > 1 && <label className="gz-search">
      <Icon name="search" size={15}/>
      <input value={query} onChange={event=>setQuery(event.target.value)} placeholder="搜索名称、作者或领域" />
    </label>}
    {rows.map(row=>{
      const manual = Object.values(row.layers ?? {}).some(layer=>layer.engine==='manual')
      const complete = LAYERS.slice(0,6).filter(layer=>row.layers?.[layer.key]?.markdown?.trim()).length
      return <div key={row.id} className="gz-library-entry">
        <span className="gz-library-mark"><Icon name="dna" size={22}/></span>
        <span className="gz-library-info">
          <span><button type="button" className="gz-library-open" onClick={()=>openDna(row.id)}><strong>{styleText(row.name)}</strong></button>{row.id===state.activeDnaId && <em>当前使用</em>}</span>
          {row.niche && <small className="gz-library-niche">{row.niche}</small>}
          <small className="gz-library-meta">
            {row.domain ? <b>{row.domain}</b> : <button type="button" className="gz-linkbtn"
              disabled={!!classifying || row.status==='running' || dnaJobs[row.id]?.status==='running'}
              onClick={()=>classify(row.id)}>{classifying===row.id?'归纳中…':'AI 归纳领域'}</button>}
            <span>{dnaStatus(row,dnaJobs[row.id])} · {complete}/6 层{manual?' · 手动修改':''} · {formatDate(row.updatedAt ?? row.createdAt)}</span>
          </small>
        </span>
        <Icon name="chevronRight" size={16}/>
      </div>
    })}
    {!rows.length && (state.dnAs.length ? <p className="gz-hint">没有匹配的 DNA，试试其他关键词。</p> :
      <Empty icon="dna" title="还没有 DNA" text="导入同一作者的历史文章，蒸馏出六层风格和一份写作总纲。"
        action={<button type="button" className="gz-btn is-primary" onClick={create}>新建 DNA</button>}/>)}
  </section>
}

export function DnaPage() {
  const {state,selectedDnaId,dnaJobs} = useDesk()
  const rows = state.dnAs
  const dna = rows.find(row=>row.id===selectedDnaId)
  const [creating,setCreating] = React.useState(false)
  const [query,setQuery] = React.useState('')
  const [classifying,setClassifying] = React.useState(null)
  const classify = async id=>{
    setClassifying(id)
    try { await classifyDomain(id) }
    catch (error) { toast(error.message,'error') }
    finally { setClassifying(null) }
  }
  const [section,setSection] = React.useState('layers')
  const [layer,setLayer] = React.useState(null)
  const current = layer ?? (dna?.layers?.writing ? 'writing' : 'l1')
  const activeJob = rows.find(row=>dnaJobs[row.id]?.status==='running' || row.status==='running')
  React.useEffect(()=>{
    if (activeJob) pollDna(activeJob.id)
  },[activeJob?.id])
  React.useEffect(()=>{
    setLayer(null)
    setSection('layers')
    if (rows.length<2) setQuery('')
  },[selectedDnaId,rows.length])
  const term = rows.length>1 ? query.trim().toLowerCase() : ''
  const visible = rows.filter(row=>[styleText(row.name),row.account,row.domain,row.niche].join(' ').toLowerCase().includes(term))
  const choose = id=>{setLayer(id); setSection('layers')}
  const create = ()=>setCreating(true)
  const icons = ['write','layers','ideas','book','eye','image']
  const nodes = dna ? LAYERS.slice(0,6).map((row,i)=>({id:row.key,name:row.name,icon:icons[i]}))
    : visible.map(row=>({id:row.id,name:styleText(row.name),icon:'dna'}))
  return <Workroom lab title="蒸馏实验室" note={dna?'点击分层查看写法':'选择一份 DNA 查看详情'}
    working={Boolean(activeJob || classifying)} status={classifying ? '归纳领域中' : activeJob ? dnaStatus(activeJob,dnaJobs[activeJob.id]) : rows.length+' 份 DNA'}
    action={<button type="button" className="gz-btn is-small" onClick={create}><Icon name="plus" size={14}/>新建 DNA</button>}
    nodes={nodes} active={dna && section==='layers' ? current : null} onSelect={dna ? choose : openDna}
    onAgent={()=>dna ? choose('writing') : create()} agentLabel={dna?'查看写作总纲':'新建 DNA'}
    tabs={dna ? [['layers','写作风格'],['sources','语料库'],['checks','蒸馏检查']] : null}
    tab={dna ? section : 'library'} onTab={setSection}>
    {dna ? <>
      <div className="gz-library-back">
        <button type="button" onClick={()=>openDna(null)}><Icon name="chevronLeft" size={15}/>DNA 列表</button>
        <strong>{styleText(dna.name)}</strong>
      </div>
      <DnaDetail key={dna.id} dna={dna} tab={current} setTab={choose} section={section}/>
    </> : <DnaLibrary rows={visible} query={query} setQuery={setQuery} create={create} classifying={classifying} classify={classify}/>}
    {creating && <CreateDnaDialog onClose={()=>setCreating(false)}/>}
  </Workroom>
}

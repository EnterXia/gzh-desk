// 写作 DNA 页：语料进、六层出。所有文档都留在本地，导出后可以带走。
import React from 'react'
import {
  addDnaSources, cancelDna, createDna, deleteDna, dispatchOps, exportDna,
  openDna, pollDna, reanalyzeDna, removeDnaSource, runDna, toast, useDesk,
} from './desk.js'
import { Empty, Field, Icon, Modal, ProgressBar, Prose, Spinner } from './ui.jsx'
import { formatDate, formatNumber } from './format.js'
import { corpusKey, readCorpus, skipNote } from '../src/corpus.js'

const LAYERS = [
  { key: 'l1', no: '01', name: '语言 DNA', file: '语言DNA.md', hint: '句长、节奏、标点、词的选择' },
  { key: 'l2', no: '02', name: '文章结构', file: '文章结构模板.md', hint: '开头、推进、转折、结尾' },
  { key: 'l3', no: '03', name: '选题逻辑', file: '选题逻辑.md', hint: '写什么、什么时候写、不写什么' },
  { key: 'l4', no: '04', name: '素材策略', file: '素材策略.md', hint: '证据、引用、图片与数据的用法' },
  { key: 'l5', no: '05', name: '认知框架', file: '写作视角与认知框架.md', hint: '反复处理的问题与核心判断' },
  { key: 'l6', no: '06', name: '视觉风格', file: '视觉风格指南.md', hint: '排版、配图、字号与留白' },
  { key: 'writing', no: '∑', name: 'Writing-DNA', file: 'Writing-DNA.md', hint: '4000 字以内的写作总纲' },
]

const STAGE_LABEL = {
  prepare: '整理语料与本地统计',
  read: '读稿：逐篇通读全文',
  l1: '蒸馏：语言 DNA',
  l2: '蒸馏：文章结构',
  l3l5: '蒸馏：选题、素材与认知',
  profile: '归纳领域与读者',
  l6: '蒸馏：视觉风格',
  writing: '汇总 Writing-DNA',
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
  writing: 'Writing-DNA',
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
        await runDna(dna.id)
        onClose()
        toast('已开始蒸馏。可以留在这个页面看进度。')
      } else {
        onClose()
        toast('DNA 已保存，开始蒸馏后才会生成六层文档。')
      }
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
      setStage('')
    }
  }

  return (
    <Modal title="建立写作 DNA" subtitle="导入作者的历史文章，按六层框架蒸馏写法。原文只留在本机。" onClose={onClose} width={720} footer={(
      <>
        <span className="gz-modal-foot-note">{sources.length} 篇 · {formatNumber(sources.reduce((sum, row) => sum + row.text.length, 0))} 字</span>
        <button type="button" className="gz-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="submit" form="dna-create" className="gz-btn is-primary" disabled={busy}>{busy ? stage || '处理中…' : '建立并开始蒸馏'}</button>
      </>
    )}>
      <form id="dna-create" className="gz-form" onSubmit={submit}>
        <div className="gz-form-grid">
          <Field label="DNA 名称">
            <input value={form.name} onChange={update('name')} placeholder="例如：山窗札记 · 写作 DNA" maxLength={60} required />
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
    <Modal title="补充语料" subtitle={`加入《${dna.name}》，建议每篇都带标题和日期。`} onClose={onClose} width={640} footer={(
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

function DnaDetail({ dna }) {
  const { dnaJobs } = useDesk()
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
  const [tab, setTab] = React.useState(dna.layers?.writing ? 'writing' : 'l1')
  const [adding, setAdding] = React.useState(false)
  const [removing, setRemoving] = React.useState(null)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [exportInfo, setExportInfo] = React.useState(null)

  React.useEffect(() => {
    if (running) pollDna(dna.id)
  }, [dna.id])

  React.useEffect(() => {
    if (!dna.layers?.[tab]) setTab('l1')
  }, [dna.id])

  const layer = dna.layers?.[tab]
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
    try { await dispatchOps([{ type: 'activeDna', id: dna.id }], { label: '切换写作 DNA' }); toast('之后的写作会使用这份 DNA') } catch (error) { toast(error.message, 'error') }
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
          <span className="gz-eyebrow">WRITING DNA · {dna.sources.length} 篇语料</span>
          <h1>{dna.name}</h1>
          <p>{[dna.niche || '领域与读者待归纳', dna.audience ? `写给 ${dna.audience}` : ''].filter(Boolean).join(' · ')}</p>
          <div className="gz-dna-head-actions">
            <button type="button" className="gz-btn is-small" onClick={() => setAdding(true)}><Icon name="plus" size={14} />补充语料</button>
            <button type="button" className="gz-btn is-small" onClick={exportAll} disabled={busy === 'export'}><Icon name="download" size={14} />{busy === 'export' ? '导出中…' : '导出'}</button>
            <button type="button" className="gz-btn is-small" onClick={activate}><Icon name="target" size={14} />设为当前</button>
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

      <div className="gz-dna-grid">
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
              <div><h2>{current?.name}</h2><p>{current?.hint} · <code>{current?.file}</code></p></div>
              <button type="button" className="gz-btn is-small" onClick={start} disabled={running || Boolean(busy)}>{running ? '蒸馏中…' : dna.layers?.[current?.key] ? '重新蒸馏' : '开始蒸馏'}</button>
            </header>
            {layer ? (
              <>
                <div className="gz-doc-meta"><span>{layer.engine === 'model' ? '模型生成' : '本地统计'}</span><span>更新于 {formatDate(layer.updatedAt, true)}</span>{layer.chars ? <span>{layer.chars} 字</span> : null}</div>
                <Prose markdown={String(layer.markdown ?? '').replace(/^#\s+.*\n+/, '')} className="gz-dna-prose" />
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
                  <span><Icon name={row.ok ? 'check' : 'alert'} size={14} />{row.label}</span>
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
        <Modal title="删除这份写作 DNA？" onClose={() => setConfirmDelete(false)} width={460} footer={(
          <>
            <button type="button" className="gz-btn" onClick={() => setConfirmDelete(false)}>取消</button>
            <button type="button" className="gz-btn is-danger" onClick={removeDna}>删除</button>
          </>
        )}>
          <p className="gz-confirm-text">六层文档、Writing-DNA 和语料副本都会被删除，无法从撤销里恢复。建议先导出。</p>
        </Modal>
      ) : null}
    </div>
  )
}

export function DnaPage() {
  const { state, activeDnaId } = useDesk()
  const dna = state?.dnAs.find(row => row.id === activeDnaId) ?? state?.dnAs[0] ?? null
  const [creating, setCreating] = React.useState(false)

  if (!state) return null

  if (!state.dnAs.length) {
    return (
      <div className="gz-page">
        <header className="gz-page-head">
          <div><span className="gz-eyebrow">写作 DNA</span><h1>先让工作台认识你</h1><p>从 20 篇以上的历史文章里，蒸馏出语言、结构、选题、素材、认知和视觉六层写法。</p></div>
          <button type="button" className="gz-btn is-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />建立写作 DNA</button>
        </header>
        <div className="gz-dna-empty">
          <div className="gz-dna-empty-copy">
            <span className="gz-seal">稿</span>
            <h2>不是让 AI 替你写，<br />是让它先读懂你怎么写。</h2>
            <p>写作 DNA 是一份可检查、可修改、可导出的写作说明书。它从你的历史文章里提取证据，再归纳成六层文档。写作时，模型拿到的是这份说明书，而不是一个泛泛的「专业口吻」。</p>
            <div className="gz-layer-cards">
              {LAYERS.slice(0, 6).map(row => <div key={row.key}><em>{row.no}</em><b>{row.name}</b><small>{row.hint}</small></div>)}
            </div>
          </div>
          <div className="gz-dna-empty-side">
            <div className="gz-panel">
              <h3>准备什么</h3>
              <ol>
                <li>20 篇以上历史文章，覆盖不同内容类型。</li>
                <li>尽量带标题、发布日期；有原始 HTML 排版更好。</li>
                <li>确认这些文章确实代表你想延续的写法。</li>
              </ol>
              <button type="button" className="gz-btn is-primary" onClick={() => setCreating(true)}><Icon name="upload" size={15} />导入语料</button>
              <p className="gz-hint">原文和产物只写在本机 <code>~/.dsh/gzh-desk/</code>，不会上传到第三方。</p>
            </div>
          </div>
        </div>
        {creating ? <CreateDnaDialog onClose={() => setCreating(false)} /> : null}
      </div>
    )
  }

  return (
    <div className="gz-page gz-dna-page">
      <header className="gz-page-head">
        <div><span className="gz-eyebrow">写作 DNA</span><h1>你的写作说明书</h1><p>六层写法 + 一份总纲。语料变了，重新蒸馏即可。</p></div>
        <button type="button" className="gz-btn is-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />新建 DNA</button>
      </header>

      <div className="gz-dna-layout">
        <aside className="gz-dna-list">
          {state.dnAs.map(row => (
            <button key={row.id} type="button" className={`gz-dna-card ${row.id === dna?.id ? 'is-on' : ''}`} onClick={() => openDna(row.id)}>
              <span className="gz-dna-card-top"><b>{row.name}</b>{row.status === 'running' ? <em><i />蒸馏中</em> : row.id === state.activeDnaId ? <em>当前</em> : null}</span>
              <small>{row.account || '未填作者'} · {row.sources.length} 篇</small>
              <span className="gz-dna-card-foot"><ProgressBar value={((row.quality?.passed ?? 0) / Math.max(1, row.quality?.checks?.length ?? 5)) * 100} /><i>{row.quality?.passed ?? 0}/{row.quality?.checks?.length ?? 5}</i></span>
            </button>
          ))}
          <div className="gz-dna-list-note">
            <Icon name="info" size={14} />
            <p>写作 DNA 的方法参考 Writing DNA Skill 的六层框架；商用前请确认方法论授权。</p>
          </div>
        </aside>
        {dna ? <DnaDetail key={dna.id} dna={dna} /> : <Empty icon="dna" title="选择一份 DNA" />}
      </div>

      {creating ? <CreateDnaDialog onClose={() => setCreating(false)} /> : null}
    </div>
  )
}

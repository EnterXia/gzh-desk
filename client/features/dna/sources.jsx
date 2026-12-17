import { styleText } from '../../../shared/style-text.js'
import React from 'react'
import { addDnaSources, createDna, reanalyzeDna, runDna, toast } from '../../desk.js'
import { Field, Icon, Modal } from '../../ui.jsx'
import { formatNumber } from '../../format.js'
import { corpusKey, readCorpus, skipNote } from '../../../src/corpus.js'

export function CreateDnaDialog({ onClose }) {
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

export function AddSourcesDialog({ dna, onClose }) {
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

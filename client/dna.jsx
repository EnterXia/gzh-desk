import { styleText } from '../shared/style-text.js'
import { Workroom } from './workroom.jsx'
import React from 'react'
import { cancelDna, classifyDomain, deleteDna, dispatchOps, exportDna, openDna, pollDna, reanalyzeDna, removeDnaSource, runDna, toast, useDesk } from './desk.js'
import { Empty, Icon, Modal, ProgressBar, Spinner } from './ui.jsx'
import { formatDate, formatNumber } from './format.js'

import { CreateDnaDialog, AddSourcesDialog } from './features/dna/sources.jsx'
import { LayerGuide, LayerEditor } from './features/dna/layers.jsx'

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

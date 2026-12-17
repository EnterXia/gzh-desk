import { roleCatalog } from '../shared/editorial/roles.js'
import { TopicPicker } from './topic-picker.jsx'
import { Attachments } from './attachments.jsx'
import { REWRITE_DIRECTION } from '../shared/attachments.js'
import { styleText } from '../shared/style-text.js'
import React from 'react'
import { Icon } from './ui.jsx'

import { setView, toast } from './desk.js'
import { SpecialistPanel, useSpecialists } from './specialists.jsx'
import { Activity } from './activity.jsx'
import { groupDesks } from './departments.js'
import { DepartmentScene, DepartmentProfile } from './department.jsx'
import { searchState } from './writing-flow.js'
import { WritingFlow } from './writing-flow.jsx'
import { Office, scarves } from './office.jsx'
import { authorDraft, needsFinalization, teamFor, modes } from './pipeline.js'

function Record({ label, value }) {
  if (value == null || value === '') return null
  return (
    <details className="gz-record">
      <summary>{label}</summary>
      <pre tabIndex={0}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
    </details>
  )
}

const ERROR_LIMIT = 72

/** 报错只露一行人话；原文（尤其是工具参数那一大坨）收进「完整报错」里，不铺成一片红字。 */
export function errorSummary(message) {
  const text = String(message ?? '').trim()
  const head = text.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
  const tool = /^Tool call "([^"]+)":\s*(.*)$/.exec(head)
  if (tool) return '模型交出的工具参数不是合法 JSON：' + (tool[2] || tool[1])
  return head.length > ERROR_LIMIT ? head.slice(0, ERROR_LIMIT) + '…' : head
}

function TraceError({ message, full }) {
  if (!message) return null
  const brief = errorSummary(message)
  return (
    <>
      <p className="gz-trace-error">{brief}</p>
      {(full ?? message) !== brief && <Record label="完整报错" value={full ?? message} />}
    </>
  )
}

function StyleEvidence({step,task,live}) {
  const trace = step.styleTrace
  if (!trace) {
    if (live) return <small>DNA · 等待本次调用记录</small>
    return <small>DNA · {styleText(step.dna) || '无记录'} · 未记录规则明细</small>
  }
  if (trace.kind==='independent') return <aside className="gz-style-proof">
    <strong>独立执行 · 未传入 DNA</strong>
    <p>{roleCatalog[task]?.independent}</p>
  </aside>
  if (trace.kind==='missing') return <aside className="gz-style-proof">
    <strong>未传入 DNA</strong><p>本次没有可用的风格内容，按通用要求执行。</p>
  </aside>
  return <aside className="gz-style-proof">
    <strong>DNA · {styleText(trace.name)}</strong>
    <p>本次指令包含 {trace.rules.length} 项规则{trace.sources.length ? '、'+trace.sources.length+' 篇参考原文' : ''}。展开可对照交稿。</p>
    <div className="gz-style-rules">
      {trace.rules.map(({name,manual,start,length})=>{
        const from = trace.offset + start
        return <Record key={name} label={name+(manual?' · 手动优先':'')} value={step.instructions.slice(from,from+length)}/>
      })}
      {trace.sources.length>0 && <Record label="参考原文" value={trace.sources.join('\n')}/>}
    </div>
  </aside>
}

function Exchange({ step, task, live, failure, foldPlan }) {
  if (!step) return <p className="gz-team-wait">尚未调用，按稿件需要调度。</p>
  const attempts = step.attempts ?? []
  return (
    <div className="gz-team-proof">
      <small>
        {[step.model ?? attempts.at(-1)?.model, new Date(step.started).toLocaleTimeString()]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {foldPlan && step.ended && <Record label="起草前的写作方案" value={step.text} />}
      {failure && <TraceError message={failure} />}
      {task==='web' && step.ended && !step.response?.sources?.length &&
        <>
          <p>{searchState(step.response)==='empty' ? '没有找到可用的网页资料' :
            searchState(step.response)==='unavailable' ? '联网检索未启用或未配置' : '联网检索请求失败'}，本轮继续使用已有材料。</p>
          {step.response?.warning?.includes('DeepSeek search request failed') &&
            <p>搜索服务与对话模型单独配置。请在 Harness 的「插件 → 内置插件设置 → 网页搜索与抓取」中检查 DeepSeek 搜索地址和网络连接。</p>}
          {step.response?.warning && <TraceError message={step.response.warning}/>}
        </>}
      <StyleEvidence step={step} task={task} live={live} />
      {live && <p>请求已发出，正在等待返回。</p>}
      {!live && !step.ended && !attempts.length && !step.response && <p>本步没有收到可展示的返回。</p>}
      {step.input?.作者要求 && <p>写作要求 · {step.input.作者要求}</p>}
      {step.input && (
        <div className="gz-handoff-input">
          {Object.entries(step.input)
            .filter(([key]) => key !== '作者要求')
            .map(([key, value]) => (
              <Record key={key} label={key} value={value} />
            ))}
        </div>
      )}
      {step.ended && !foldPlan && (
        <>
          <strong>{task === 'outline' ? '起草前的写作方案' : task === 'finalize' ? '选定的标题与摘要' : '交稿记录'}</strong>
          <p className="gz-delivery" tabIndex={0}>
            {step.text}
          </p>
        </>
      )}
      {task === 'finalize' && step.response?.titles?.length >= 5 && (
        <Record label="优选标题 · 前五" value={step.response.titles.slice(0, 5)} />
      )}
      {typeof step.response === 'object' && (
        <Record label={task === 'outline' ? '原始策划数据' : task === 'finalize' ? '全部候选和选中序号' : '完整结构化结果'} value={step.response} />
      )}
      {!step.ended && typeof step.response === 'string' && <Record label="返回内容" value={step.response} />}
      <Record label="证据原文与来源" value={step.materials} />
      <Record label="Go 验证报告" value={step.checks} />
      <Record label="角色指令与写作规范" value={step.instructions} />
      {attempts.map((attempt, i) => (
        <div key={i} className="gz-attempt">
          <strong>第 {i + 1} 次调用</strong>
          {attempt.error && attempt.error !== failure && <TraceError message={attempt.error} />}
          <Record label="实际发送的消息" value={attempt.input} />
          <Record label="模型原文" value={attempt.text} />
          <Record label="模型返回的工具参数" value={attempt.toolRaw} />
          {!attempt.text && !attempt.toolRaw && <small>未收到模型内容</small>}
        </div>
      ))}
    </div>
  )
}

function Clock({ start }) {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - start) / 1000))
  return (
    <time>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </time>
  )
}

export function Editorial({
  articles, current, article, inspect, showHistory, startWithSource, bodyOutline,
  session,
  styleName,
  dnaId,
  dnAs = [],
  onDnaChange,
  direction,
  onDirection, allowSearch, setAllowSearch,
  acceptCurrent,
  start,
  stop,
  disabled: unavailable, attachments, onAttachments, topic, onTopic, topicLocked,
  saved,
  prefs = { mode: 'standard' },
  configure,
  canResume,
  assistant,
  toolsOpen = false,
  onToolsOpen,
}) {
  const { steps, phase, error, round = 0 } = session
  const running = phase === 'running'
  const saving = phase === 'saving'
  const members = teamFor(session.mode ?? prefs.mode, steps)
  const team = [...members, ['chief','阿 Q · 派工','根据作者要求安排分工'], ['decision','阿 Q · 审稿决定','汇总审稿意见，决定是否修订']]
  const [brief,setBrief] = React.useState('')
  const [pending,setPending] = React.useState([])
  const [importing,setImporting] = React.useState(false)
  const disabled = unavailable || importing
  const [picked,setPicked] = React.useState(null)
  const topicPicker = <TopicPicker topic={current ? topic : picked} disabled={disabled || !saved} locked={topicLocked}
    change={row=>{ if (current) onTopic(row); else setPicked(row); choose(false) }}/>
  const attachmentPicker = <Attachments rows={attachments ?? pending} change={onAttachments ?? setPending}
    busy={importing} setBusy={setImporting} disabled={disabled}
    onRewrite={() => {
      // 改写入口：导入原文后把改写要求写进指令，仍由作者点按钮开始。
      const add = value => value?.includes('改写附件文章') ? value : [value?.trim(), REWRITE_DIRECTION].filter(Boolean).join('\n\n')
      if (onDirection) onDirection(add(direction))
      else setBrief(add(brief))
    }}/>
  const working = team.filter(([id]) => id !== 'hunter' && steps[id] && !steps[id].ended && !steps[id].failure)
  const [pinned, pin] = React.useState(null)
  const [version, setVersion] = React.useState(null)
  const [expanded, expand] = React.useState(false)
  const [history, setHistory] = React.useState(showHistory)
  React.useEffect(() => {
    if (running || saving || phase === 'paused' || phase === 'blocked') setHistory(false)
  }, [phase])
  const station = useSpecialists(members)
  const [overview, showLead] = React.useState(false)
  const [departmentId, enter] = React.useState(null)
  const departments = groupDesks(station.desks)
  const department = departments.find(row => row.id === departmentId)
  const locked = disabled || !saved
  const choose = value => { showLead(false); setHistory(value); station.select(null); onToolsOpen?.(false) }
  const dialog = React.useRef(null)
  const [fromFlow, markFlow] = React.useState(false)
  const focus = Math.max(0, team.findIndex(([id]) => id === pinned))
  const [id, name, duty] = team[focus]
  const latest = steps[id]
  const versions = latest ? [...(latest.versions ?? []), latest] : []
  const step = versions.find((row) => row.started === version) ?? latest
  const live = (running || step?.advisory) && step && !step.ended && !step.failure && step === latest
  const incomplete = needsFinalization(session)
  const status = !incomplete && phase==='done' && steps.fact?.advisory && !steps.fact.ended && !steps.fact.failure
    ? '已交稿 · 事实核对中' : saving
    ? '正在保存'
    : running
      ? working.map((r) => r[1]).join(' · ') || '交接中'
      : ({ done: incomplete ? '正文已写入，待定稿' : '成稿已写入', error: '协作中断', stopped: '已停止', paused: '等待确认', blocked: '待作者决定' }[
          phase
        ] ?? '准备就绪')
  const select = (i) => {
    markFlow(false)
    choose(false)
    pin(i === null ? null : team[i][0])
    setVersion(null)
  }
  const openTools = () => {
    showLead(false)
    setHistory(false)
    station.select(null)
    pin(null)
    setVersion(null)
    onToolsOpen?.(true)
  }
  const visit = (key, started) => {
    onToolsOpen?.(false)
    if (key === 'chief') return select(null)
    if (!department) {
      select(null)
      showLead(true)
      enter(key)
      return
    }
    if (['dna','articles'].includes(key)) {
      if (locked || station.busy) return toast('请等当前任务结束并保存后再切换页面')
      return setView(key)
    }
    showLead(false)
    if (key==='web' && !started && (!steps[key] || overview || history)) {
      setHistory(false)
      station.select(key)
      return
    }
    select(team.findIndex(([role])=>role===key))
    if (started) setVersion(started)
  }
  const launch = (resume, keepBody = false) => {
    select(null)
    start(resume, keepBody)
  }
  const openStep = (key, started) => {
    const index = team.findIndex(([id])=>id===key)
    if (index < 0) return
    select(index)
    setVersion(started)
    markFlow(true)
    enter(departments.find(d=>d.members.some(([task])=>task===key))?.id ?? null)
  }
  const backToFlow = () => { enter(null); select(null) }
  const currentDraft = authorDraft(session)
  const resumable = ['error', 'stopped', 'paused'].includes(phase)
  const agentDetail = Boolean(pinned && !station.selected)
  const showBody = id === 'outline' && bodyOutline && !live && session.checkpoint !== 'outline'
  const inspection = (pinned || step) && (
    <div className="gz-inspect" key={id}>
      <div className="gz-inspect-title">
        <strong>{id === 'outline' ? '写作方案' : name}</strong>
        <small>
          {!step
            ? '待调度'
            : live
              ? '工作中'
              : step.failure
                ? '失败'
                : id === 'web' && step.ended && !step.response?.sources?.length
                  ? '未取得资料'
                : step.response?.blockers?.length
                  ? '退回'
                  : step.ended
                    ? '已交稿'
                    : '已中断'}
        </small>
        {versions.length > 1 && (
          <select
            aria-label="调用版本"
            value={step.started}
            onChange={(e) => {
              pin(id)
              setVersion(Number(e.target.value))
            }}
          >
            {versions.map((r, i) => (
              <option key={i} value={r.started}>
                V{r.round + 1} · 第{i + 1}次
              </option>
            ))}
          </select>
        )}
        {pinned && (
          <button type="button" onClick={() => fromFlow ? backToFlow() : department ? showLead(true) : select(null)}>
            {fromFlow ? '返回写作流程' : '返回工作流程'}
          </button>
        )}
      </div>
      {showBody ? bodyOutline : <small>{duty}</small>}
      <Exchange foldPlan={Boolean(showBody)} key={step?.started} step={step} task={id} live={live} failure={step?.failure} />
    </div>
  )
  const view = (wide) => (
    <>
      <header>
        {department ? <>
          <button type="button" className="gz-office-back" onClick={()=>{enter(null); select(null); setHistory(showHistory && !phase)}}>
            <Icon name="chevronLeft" size={15}/>写作团队
          </button>
          <strong>{department.name}</strong>
        </> : <strong>写作团队</strong>}
        <small>{department ? '工作流程' : '点击角色查看工作流程'}</small>
        <span role="status">{station.busy ? '网络搜索中' : status}</span>
        {running && <button type="button" className="gz-btn is-small" onClick={stop}>停止协作</button>}
        {!current && !department && articles.length > 0 && (
          <select className="gz-btn is-small gz-pick-article" aria-label="选择文章" value="" disabled={locked || !!station.busy}
            onChange={event=>inspect(event.target.value)}>
            <option value="" disabled hidden>选择文章</option>
            {articles.map(article=><option key={article.id} value={article.id}>{article.title || '未命名文章'}</option>)}
          </select>
        )}
        {!current && <button type="button" className="gz-btn is-primary is-small" disabled={disabled} onClick={()=>startWithSource('未命名文章',brief.trim(),false,pending,picked)}>新建文章</button>}
        {running && working.length > 0 && <Clock key={working[0][0]} start={steps[working[0][0]].started} />}
        <button
          type="button"
          className="gz-zoom"
          aria-label={wide ? '关闭大图' : '放大办公室'}
          onClick={() => { if (wide) dialog.current.close(); else { expand(true); dialog.current.showModal() } }}
        >
          <Icon name={wide ? 'close' : 'external'} size={16} />
        </button>
      </header>
      <div className="gz-studio-floor">
        {department ? <DepartmentScene slot={departments.indexOf(department)+1} department={department} steps={steps} phase={phase}
          color={scarves[department.id]} overview={overview} openLead={()=>showLead(true)}
          busyRole={station.busy} select={visit} focus={station.selected ?? (history ? null : id)} />
          : <Office departments={departments} session={session} article={article}
              busyRole={station.busy} select={visit} />}
      </div>
      <div key={agentDetail ? id : "overview"} className="gz-studio-side" data-inspecting={Boolean(pinned || phase)} data-agent-detail={agentDetail} data-tools={Boolean(toolsOpen)}>
        {department && overview ? <DepartmentProfile department={department} steps={steps} phase={phase}
          busyRole={station.busy} color={scarves[department.id]} select={visit}/>
          : agentDetail ? inspection
          : <>
        {department && <button className="gz-lead-back" onClick={()=>showLead(true)}>‹ {department.name}工作流程</button>}
        <div className="gz-side-tabs">
          <button type="button" aria-pressed={!!history} onClick={()=>choose(true)}>写作记录</button>
          <button type="button" aria-pressed={!history && !station.selected && !toolsOpen} onClick={()=>select(null)}>阿 Q 总编</button>
          {assistant && current && <button type="button" aria-pressed={toolsOpen} onClick={openTools}>写作助手</button>}
        </div>
        {station.selected ? <SpecialistPanel startWithSource={startWithSource} station={station} locked={locked}
          handoff={current ? text=>{enter('writing'); onDirection([direction,text].filter(Boolean).join('\n\n')); select(team.findIndex(([key])=>key==='draft')); toast('已加入写作要求')} : null}/>
        : history ? <>
          {!running && !saving && topicPicker}
          <Activity articles={articles} current={current} session={session} locked={locked || !!station.busy}
          onOpen={key=>{ setHistory(false); if (key!==current) inspect(key) }} /></> : toolsOpen && assistant ? assistant : !current ? <>
          {topicPicker}
          <label className="gz-brief-input">交给阿 Q
            <textarea rows={4} placeholder={picked ? "已带入热点，可补充写作要求或直接成文。" : "告诉我这篇文章想写什么…"} value={brief} onChange={e=>setBrief(e.target.value)}/>
          </label>
          {attachmentPicker}
          <label className="gz-review-prefs"><input type="checkbox" checked={allowSearch} onChange={e=>setAllowSearch(e.target.checked)}/>允许关键词联网搜索</label>
          <button className="gz-btn is-primary" disabled={disabled || (!picked && !brief.trim() && !pending.some(row=>row.text))} onClick={()=>startWithSource('未命名文章',brief.trim(),true,pending,picked)}>新建稿件并交给阿 Q</button>
        </> : <>
        {phase && <WritingFlow session={session} status={status} departments={departments} open={openStep}/>}
        {!running && !saving && configure && (
          <details className="gz-next-run" open={!phase}>
            <summary>{phase ? '下一轮写作设置' : '写作要求与设置'}</summary>
          <div className="gz-pipeline-controls">
            {topicPicker}
            <label className="gz-brief-input">{phase ? '下一轮要求' : '交给阿 Q'}
              <textarea rows={3} value={direction} onChange={event => onDirection(event.target.value)}
                placeholder={topic ? "已带入热点，可补充写作要求或直接成文。" : "告诉我主题、想法和要保留的写法，我来安排团队。"} />
            </label>
            {attachmentPicker}
            <div className="gz-modes">
              {Object.entries(modes).map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={prefs.mode === key}
                  onClick={() => configure({ mode: key })}
                >
                  {label}
                </button>
              ))}
            </div>
            <small>
              {prefs.mode === 'deep'
                ? '深入研究证据与反例，先定方案再成文，定稿时比较 15 个标题'
                : prefs.mode === 'standard'
                  ? '按需研究，先定方案再成文，风格审校后定稿和盲审'
                  : '先定方案再成文，风格审校、定稿与盲审'}
            </small>
            <div className="gz-review-prefs">
              <label>
                <input
                  type="checkbox"
                  checked={!!prefs.manual}
                  onChange={(e) => configure({ manual: e.target.checked })}
                />
                分阶段确认
              </label>
              <label title="允许阿 Q 按需生成公开关键词，交给宿主搜索">
                <input type="checkbox" checked={allowSearch} onChange={e=>setAllowSearch(e.target.checked)}/>
                允许关键词联网搜索
              </label>
            </div>
            {onDnaChange && (
              <label className="gz-dna-pick">
                <span><Icon name="dna" size={14} />写作 DNA</span>
                <select value={dnaId ?? ''} onChange={event => onDnaChange(event.target.value || null)} disabled={running || saving} aria-label="写作 DNA">
                  <option value="">跟随当前 DNA</option>
                  {dnAs.map(row => <option key={row.id} value={row.id}>{styleText(row.name)}</option>)}
                </select>
              </label>
            )}
            <small>{styleName ? `按风格档案「${styleName}」校验写作风格` : '暂无可用风格档案，按通用标准审稿'}</small>
            {prefs.mode !== 'quick' && direction?.includes('https://') && <small>会尝试读取支持的公开文档链接。</small>}
            {phase && (
              <small>
                当前记录 · {modes[session.mode]} · {session.manual ? '分阶段确认' : '全自动'}。设置用于新一轮。
              </small>
            )}
          </div>
          </details>
        )}
        {(phase === 'done' || session.checkpoint === 'save') &&
          ['code', 'gate'].some(key => steps[key]?.round === round && steps[key]?.response?.blockers?.length > 0) && (
            <p className="gz-confirm-note">本轮仍有待核对项，可点相应角色查看，发布前请核对。</p>
          )}
        {phase === 'paused' && session.checkpoint==='outline' && (
          <div className="gz-author-choice gz-plan-confirm">
            <strong>待确认的写作方案</strong>
            <div className="gz-plan-preview">{steps.outline?.text}</div>
          </div>
        )}
        {phase === 'paused' && (
          <p className="gz-confirm-note">
            {session.checkpoint === 'save'
              ? session.finishOnly ? '请确认新标题和摘要，正文保持不变。' : '请确认选定标题与摘要，写入前可点主笔或修订查看全文。'
              : session.checkpoint === 'hypothesis'
                ? '继续按原稿要求研究。'
                : session.checkpoint === 'outline'
                  ? '确认写作方案后开始撰写。'
                  : '请查看本轮审核意见，确认后继续。'}
          </p>
        )}
        {currentDraft && (
          <div className="gz-author-choice">
            {phase === 'blocked' && <p>已修订 {round} 轮，可保留这版正文继续定稿。</p>}
            <details>
              <summary>查看本轮正文</summary>
              <div tabIndex={0}>{currentDraft}</div>
            </details>
            <small>{canResume ? '继续定稿会生成标题和摘要。仅写入正文会跳过后续步骤。' : '原稿或风格档案已变化，可复制上方正文，不能直接覆盖。'}</small>
          </div>
        )}
        {error && phase !== 'blocked' && !Object.values(steps).some(row=>row.failure===error) && (
          <div className="gz-alert" role="alert">
            <TraceError message={error} />
          </div>
        )}
        <footer>
          {!running && (
            <>
              {incomplete && (
                <>
                  <button type="button" className="gz-btn is-primary" disabled={disabled || !saved}
                    onClick={() => { select(null); start(false, false, true) }}>
                    补跑标题、质检和读者盲审
                  </button>
                  <small>使用当前已保存的正文，只更新标题和摘要。</small>
                </>
              )}
              {currentDraft && canResume && (
                <>
                  <button type="button" className="gz-btn is-primary" disabled={disabled || !saved} onClick={() => launch(true, true)}>
                    保留正文，继续定稿
                  </button>
                  <button type="button" className="gz-btn" disabled={disabled || !saved} onClick={acceptCurrent}>
                    仅写入正文
                  </button>
                </>
              )}
              {resumable && canResume && (
                <button
                  type="button"
                  className={currentDraft ? 'gz-btn' : 'gz-btn is-primary'}
                  disabled={disabled || !saved}
                  onClick={() => launch(true)}
                >
                  {phase === 'paused'
                    ? session.checkpoint === 'save'
                      ? '确认写入成稿'
                      : currentDraft ? '按审稿流程继续' : '确认并继续'
                    : '从中断处继续'}
                </button>
              )}
              {resumable && !canResume && <small>原稿或风格档案已变化，请重新成文。</small>}
              <button
                type="button"
                className={'gz-btn ' + (incomplete || ((currentDraft || resumable) && canResume) ? '' : 'is-primary')}
                disabled={disabled || !saved}
                onClick={() => launch(false)}
              >
                <Icon name="spark" size={15} />
                {saving ? '正在保存…' : !saved ? '等待文章保存' : phase ? '交给阿 Q 重新成文' : '交给阿 Q 成文'}
              </button>
            </>
          )}
          {!phase && <small>成稿将替换原文，可撤销。</small>}
        </footer>
        </>}
        </>}
      </div>
    </>
  )
  return (
    <section className="gz-team" aria-label="编辑部协作流程">
      <div className="gz-studio-layout" data-department={department?.id}>{view(false)}</div>
      <dialog ref={dialog} className="gz-team-wide" onClose={()=>expand(false)} aria-label="编辑部办公室大图">
        <div className="gz-studio-layout" data-department={department?.id}>{expanded && view(true)}</div>
      </dialog>
    </section>
  )
}

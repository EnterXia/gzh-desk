import { styleText } from '../shared/style-text.js'
import React from 'react'
import { Icon } from './ui.jsx'

import { setView, toast } from './desk.js'
import { SpecialistPanel, useSpecialists } from './specialists.jsx'
import { Activity } from './activity.jsx'
import { groupDesks } from './departments.js'
import { DepartmentScene, DepartmentProfile } from './department.jsx'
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

function Exchange({ step, task, live, failure }) {
  if (!step) return <p className="gz-team-wait">尚未调用，按稿件需要调度。</p>
  const attempts = step.attempts ?? []
  return (
    <div className="gz-team-proof">
      <small>
        {[step.model ?? attempts.at(-1)?.model, styleText(step.dna), new Date(step.started).toLocaleTimeString()]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {failure && <TraceError message={failure} />}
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
      {step.ended && (
        <>
          <strong>{task === 'finalize' ? '选定的标题与摘要' : '交稿记录'}</strong>
          <p className="gz-delivery" tabIndex={0}>
            {step.text}
          </p>
        </>
      )}
      {task === 'finalize' && step.response?.titles?.length >= 5 && (
        <Record label="优选标题 · 前五" value={step.response.titles.slice(0, 5)} />
      )}
      {typeof step.response === 'object' && (
        <Record label={task === 'finalize' ? '全部候选和选中序号' : '完整结构化结果'} value={step.response} />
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
  articles, current, inspect, showHistory, startWithSource,
  session,
  styleName,
  direction,
  onDirection, allowSearch, setAllowSearch,
  acceptCurrent,
  start,
  stop,
  disabled,
  saved,
  prefs = { mode: 'standard' },
  configure,
  canResume,
}) {
  const { steps, phase, error, round = 0 } = session
  const running = phase === 'running'
  const saving = phase === 'saving'
  const members = teamFor(session.mode ?? prefs.mode, steps)
  const team = [...members, ['chief','阿 Q · 派工','根据作者要求安排分工'], ['decision','阿 Q · 审稿决定','汇总审稿意见，决定是否修订']]
  const [brief,setBrief] = React.useState('')
  const working = team.filter(([id]) => steps[id] && !steps[id].ended && !steps[id].failure)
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
  const choose = value => { showLead(false); setHistory(value); station.select(null) }
  const dialog = React.useRef(null)
  const follow =
    (session.checkpoint === 'save' ? 'finalize' : null) ??
    working[0]?.[0] ??
    team.find(([id]) => steps[id]?.failure)?.[0] ??
    (phase === 'blocked' ? team.find(([id]) => steps[id]?.response?.blockers?.length)?.[0] : null) ??
    Object.keys(steps).sort((a, b) => steps[b].ended - steps[a].ended)[0]
  const focus = Math.max(
    0,
    team.findIndex(([id]) => id === (pinned ?? follow)),
  )
  const [id, name, duty] = team[focus]
  const latest = steps[id]
  const versions = latest ? [...(latest.versions ?? []), latest] : []
  const step = versions.find((row) => row.started === version) ?? latest
  const live = running && step && !step.ended && !step.failure && step === latest
  const incomplete = needsFinalization(session)
  const status = saving
    ? '正在保存'
    : running
      ? working.map((r) => r[1]).join(' · ') || '交接中'
      : ({ done: incomplete ? '正文已写入，待定稿' : '成稿已写入', error: '协作中断', stopped: '已停止', paused: '等待确认', blocked: '待作者决定' }[
          phase
        ] ?? '准备就绪')
  const select = (i) => {
    choose(false)
    pin(i === null ? null : team[i][0])
    setVersion(null)
  }
  const visit = (key, started) => {
    if (key === 'chief') return select(null)
    if (!department) {
      showLead(true)
      enter(key)
      return
    }
    if (['dna','articles','schedule'].includes(key)) {
      if (locked || station.busy) return toast('请等当前任务结束并保存后再切换页面')
      return setView(key)
    }
    showLead(false)
    if (['web','hunter'].includes(key) && !started && (!steps[key] || overview || history)) {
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
  const dispatch = steps.chief?.ended ? steps.chief.response : null
  const route = dispatch && [
    dispatch.hunt && '热点选题',
    dispatch.query && '网络搜索',
    dispatch.research && '研究',
    '策划与起草', session.mode==='quick' ? '审稿' : '核实与风格并审', '标题', '质检', '读者盲审',
  ].filter(Boolean)
  const currentDraft = authorDraft(session)
  const resumable = ['error', 'stopped', 'paused'].includes(phase)
  const view = (wide) => (
    <>
      <header>
        {department ? <>
          <button type="button" className="gz-office-back" onClick={()=>{enter(null); showLead(false); station.select(null)}}>
            <Icon name="chevronLeft" size={15}/>写作团队
          </button>
          <strong>{department.name}办公室</strong>
        </> : <strong>写作团队</strong>}
        <small>{department ? department.members.length + ' 位成员' : '点击负责人进入部门'}</small>
        <span role="status">{station.busy ? (station.busy==='web'?'网络搜索中':'选题中') : status}</span>
        {running && <button type="button" className="gz-btn is-small" onClick={stop}>停止协作</button>}
        {!current && !department && articles.length > 0 && (
          <select className="gz-btn is-small gz-pick-article" aria-label="选择文章" value="" disabled={locked || !!station.busy}
            onChange={event=>inspect(event.target.value)}>
            <option value="" disabled hidden>选择文章</option>
            {articles.map(article=><option key={article.id} value={article.id}>{article.title || '未命名文章'}</option>)}
          </select>
        )}
        {!current && <button type="button" className="gz-btn is-primary is-small" disabled={disabled} onClick={start}>新建文章</button>}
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
        {department ? <DepartmentScene department={department} steps={steps} phase={phase}
          color={scarves[department.id]} overview={overview} openLead={()=>showLead(true)}
          busyRole={station.busy} select={visit} focus={station.selected ?? (history ? null : id)} />
          : <Office departments={departments} steps={steps} phase={phase} round={current ? round : null}
              busyRole={station.busy} select={visit} />}
      </div>
      <div className="gz-studio-side" data-inspecting={Boolean(pinned || phase)}>
        {department && overview ? <DepartmentProfile department={department} steps={steps} phase={phase}
          busyRole={station.busy} color={scarves[department.id]} select={visit} current={current} start={start} disabled={disabled}/>
          : <>
        {department && <button className="gz-lead-back" onClick={()=>showLead(true)}>‹ {department.name}负责人</button>}
        <div className="gz-side-tabs">
          <button type="button" aria-pressed={!!history} onClick={()=>choose(true)}>写作记录</button>
          <button type="button" aria-pressed={!history && !station.selected} onClick={()=>select(null)}>阿 Q 总编</button>
        </div>
        {station.selected ? <SpecialistPanel startWithSource={startWithSource} station={station} locked={locked}
          handoff={current ? text=>{enter('writing'); onDirection([direction,text].filter(Boolean).join('\n\n')); select(team.findIndex(([key])=>key==='draft')); toast('已加入写作要求')} : null}/>
        : history ? <Activity articles={articles} current={current} session={session} locked={locked || !!station.busy}
          onOpen={key=>{ setHistory(false); if (key!==current) inspect(key) }} /> : !current ? <>
          <label className="gz-brief-input">交给阿 Q
            <textarea rows={4} placeholder="告诉我这篇文章想写什么…" value={brief} onChange={e=>setBrief(e.target.value)}/>
          </label>
          <label className="gz-review-prefs"><input type="checkbox" checked={allowSearch} onChange={e=>setAllowSearch(e.target.checked)}/>允许关键词联网搜索</label>
          <button className="gz-btn is-primary" disabled={disabled || !brief.trim()} onClick={()=>startWithSource('未命名文章',brief.trim(),true)}>新建稿件并交给阿 Q</button>
        </> : <>
        {!pinned && (phase || dispatch) && <div className="gz-chief-note" aria-live="polite">
          <strong>阿 Q · {status}</strong>
          {session.direction && <details><summary>本轮要求</summary><p>{session.direction}</p></details>}
          {dispatch && <>
            <p>{dispatch.reason}</p>
            <small>{route.join(' → ')}</small>
            <details><summary>查看派工和交稿记录</summary>
              {Object.entries(steps).sort((a,b)=>a[1].started-b[1].started).map(([key,row])=>{
                const i = team.findIndex(([task])=>task===key)
                return i<0 ? null : <button type="button" key={key} onClick={()=>select(i)}>
                  {team[i][1]} · {row.failure?'中断':row.ended?'完成':running?'进行中':'暂停'}
                </button>
              })}
            </details>
          </>}
          {steps.web?.ended && !steps.web.response?.sources?.length && <p>{steps.web.response?.warning || '搜索未取得材料'}。本轮不引用搜索结果。</p>}
          {steps.decision?.ended && <p>第 {steps.decision.round+1} 版 · {steps.decision.response.reason}</p>}
          {phase==='done' && !incomplete && <p>已交稿《{articles.find(a=>a.id===current)?.title}》，可在正文排版中查看。</p>}
        </div>}
        {!running && !saving && configure && (
          <div className="gz-pipeline-controls">
            <label className="gz-brief-input">{phase ? '下一轮要求' : '交给阿 Q'}
              <textarea rows={3} value={direction} onChange={event => onDirection(event.target.value)}
                placeholder="告诉我主题、想法和要保留的写法，我来安排团队。" />
            </label>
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
                ? '热点选题、证据矩阵、并行双审，最多修订 5 轮'
                : prefs.mode === 'standard'
                  ? '事实与风格并审，读者盲审，最多修订 2 轮'
                  : '审稿后按需修订，再定标题、质检和盲审'}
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
            <small>{styleName ? `按风格档案「${styleName}」校验写作风格` : '暂无可用风格档案，按通用标准审稿'}</small>
            {prefs.mode !== 'quick' && direction?.includes('https://') && <small>会尝试读取支持的公开文档链接。</small>}
            {phase && (
              <small>
                当前记录 · {modes[session.mode]} · {session.manual ? '分阶段确认' : '全自动'}。设置用于新一轮。
              </small>
            )}
          </div>
        )}
        {(pinned || step) && <div className="gz-inspect" key={id}>
          <div className="gz-inspect-title">
            <strong>{name}</strong>
            <small>
              {!step
                ? '待调度'
                : live
                  ? '工作中'
                  : step.failure
                    ? '失败'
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
              <button type="button" onClick={() => select(null)}>
                跟随进度
              </button>
            )}
          </div>
          <small>{duty}</small>
          {id==='hunter' && <button className="gz-action" onClick={()=>station.select('hunter')}>搜集新选题</button>}
          <Exchange key={step?.started} step={step} task={id} live={live} failure={step?.failure} />
        </div>}
        {(phase === 'done' || session.checkpoint === 'save') &&
          ['fact', 'code', 'gate'].some(key => steps[key]?.round === round && steps[key]?.response?.blockers?.length > 0) && (
            <p className="gz-confirm-note">本轮仍有待核对项，可点相应角色查看，发布前请核对。</p>
          )}
        {phase === 'paused' && (
          <p className="gz-confirm-note">
            {session.checkpoint === 'save'
              ? session.finishOnly ? '请确认新标题和摘要，正文保持不变。' : '请确认选定标题与摘要，写入前可点主笔或修订查看全文。'
              : session.checkpoint === 'hypothesis'
                ? '确认选题假设后继续派工。'
                : session.checkpoint === 'outline'
                  ? '确认结构后开始撰写。'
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
        {error && phase !== 'blocked' && (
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
          <small>点角色看交稿，点阿 Q 查看调度。{!phase && '成稿将替换原文，可撤销。'}</small>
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

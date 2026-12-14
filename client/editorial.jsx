import React from 'react'
import { Icon } from './ui.jsx'

import { Office } from './office.jsx'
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
        {[step.model ?? attempts.at(-1)?.model, step.dna, new Date(step.started).toLocaleTimeString()]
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

// 圆心代表共享稿件。路径按同一坐标系绘制，缩放时始终连接角色中心。
const hub = [160, 178]
function route([x, y], back) {
  const mid = [(x + 160) / 2 + (178 - y) * 0.14, (y + 178) / 2 + (x - 160) * 0.14]
  return 'M' + (back ? [x, y] : hub) + ' Q' + mid + ' ' + (back ? hub : [x, y])
}

function Signal({ path, back, delay }) {
  return (
    <g
      className="gz-signal"
      opacity="0"
      style={{
        offsetPath: 'path("' + path + '")',
        animationDelay: delay + 's',
        animationDuration: back ? '.68s' : '1.85s',
        animationIterationCount: back ? 1 : 'infinite',
      }}
    >
      <ellipse cx="-6" rx="10" ry="2.2" fill="currentColor" opacity=".36" />
      <circle r="10" fill="currentColor" opacity=".16" />
      <circle r="6" fill="currentColor" opacity=".42" />
      <circle r="3.5" fill="white" stroke="currentColor" strokeWidth="1.5" />
    </g>
  )
}

function Network({ team, steps, phase, focus, select, round }) {
  const points = team.map((_, i) => {
    const angle = (i * 2 * Math.PI) / team.length
    return [160 + 119 * Math.sin(angle), 178 - 139 * Math.cos(angle)]
  })
  const state = (id) =>
    steps[id]?.failure
      ? 'halt'
      : steps[id]?.ended
        ? steps[id].response?.blockers?.length
          ? 'return'
          : 'done'
        : !steps[id]
          ? 'wait'
          : phase === 'running'
            ? 'live'
            : 'halt'
  return (
    <div className="gz-network" role="group" aria-label="稿件流转，选择角色查看详情">
      <svg className="gz-routes" viewBox="0 0 320 372" aria-hidden="true">
        <ellipse cx="160" cy="178" rx="119" ry="139" fill="none" stroke="#b3c9e5" strokeDasharray="1 5" />
        {team.map(([id], i) => {
          const mode = state(id)
          const path = route(points[i], false)
          const returning =
            ['return', 'done'].includes(mode) &&
            Date.now() - steps[id].ended < 850 &&
            ['running', 'saving', 'done'].includes(phase)
          return (
            <g key={id} data-mode={mode}>
              <path d={path} stroke="currentColor" fill="none" strokeWidth={mode === 'live' ? 2 : 1.3} />
              {mode === 'live' && (
                <svg key={steps[id].started} width="320" height="372">
                  <Signal path={path} delay={i ? 0.54 : 0} />
                  <Signal path={path} delay={i ? 1.46 : 0.92} />
                </svg>
              )}
              {returning && (
                <svg key={'back' + steps[id].ended} width="320" height="372">
                  <Signal path={route(points[i], true)} back delay={0} />
                </svg>
              )}
            </g>
          )
        })}
      </svg>
      <button
        type="button"
        className="gz-orb gz-hub"
        onClick={() => select(null)}
        aria-label="跟随当前进度"
        title="跟随当前进度"
      >
        <span className="gz-sphere">
          <Icon name="articles" size={24} />
        </span>
        <span className="gz-orb-label">
          阿 Q <b>V{round + 1}</b>
        </span>
      </button>
      {team.map(([id, name, icon], i) => {
        const mode = state(id)
        const [x, y] = points[i]
        return (
          <button
            type="button"
            key={id}
            data-mode={mode}
            className="gz-orb"
            aria-label={
              name +
              '，' +
              { return: '退回', live: '工作中', done: '已交稿', halt: '已中断', wait: '等待中' }[mode]
            }
            aria-pressed={focus === i}
            onClick={() => select(i)}
            style={{ left: x / 3.2 + '%', top: y / 3.72 + '%' }}
          >
            <span className="gz-sphere">
              <Icon name={icon} size={19} />
            </span>
            <span className="gz-orb-label">
              {name}
              <i>{mode === 'done' ? '✓' : mode === 'return' ? '↩' : mode === 'halt' ? '!' : ''}</i>
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function Editorial({
  session,
  styleName,
  direction,
  onDirection,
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
  const team = teamFor(session.mode ?? prefs.mode, steps)
  const working = team.filter(([id]) => steps[id] && !steps[id].ended && !steps[id].failure)
  const [pinned, pin] = React.useState(null)
  const [version, setVersion] = React.useState(null)
  const [office, setOffice] = React.useState(() => {
    try {
      return localStorage.getItem('media-desk.view') !== 'graph'
    } catch {
      return true
    }
  })
  const Scene = office ? Office : Network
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
  const [id, name, , duty] = team[focus]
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
    pin(i === null ? null : team[i][0])
    setVersion(null)
  }
  const launch = (resume, keepBody = false) => {
    select(null)
    start(resume, keepBody)
  }
  const currentDraft = authorDraft(session)
  const resumable = ['error', 'stopped', 'paused'].includes(phase)
  const view = (wide) => (
    <>
      <header>
        <strong>协作进度</strong>
        <span role="status">{status}</span>
        {running && working.length > 0 && <Clock key={working[0][0]} start={steps[working[0][0]].started} />}
        <button
          type="button"
          className="gz-zoom"
          aria-label={wide ? '关闭大图' : '放大协作图'}
          onClick={() => (wide ? dialog.current.close() : dialog.current.showModal())}
        >
          <Icon name={wide ? 'close' : 'external'} size={16} />
        </button>
      </header>
      <div className="gz-studio-floor">
        <div className="gz-floor-tools">
          <div className="gz-floor-toggle">
            {['办公室', '流转图'].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={office === (i === 0)}
                onClick={() => {
                  setOffice(!i)
                  try {
                    localStorage.setItem('media-desk.view', i ? 'graph' : 'office')
                  } catch {}
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {running ? (
            <button type="button" className="gz-btn is-small" onClick={stop}>
              停止协作
            </button>
          ) : (
            <small>
              {team.length} 个角色 · V{round + 1}
            </small>
          )}
        </div>
        <Scene team={team} steps={steps} phase={phase} focus={focus} round={round} select={select} />
      </div>
      <div className="gz-studio-side" data-inspecting={Boolean(pinned || phase)}>
        {!running && !saving && configure && (
          <div className="gz-pipeline-controls">
            <label className="gz-brief-input">写作要求
              <textarea rows={3} value={direction} onChange={event => onDirection(event.target.value)}
                placeholder="想写什么？可以补充观点、素材或链接…" />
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
                  : '起草与修订后定标题、质检和盲审'}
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
            </div>
            <small>{styleName ? `按 DNA「${styleName}」校验写作风格` : '暂无可用 DNA，按通用标准审稿'}</small>
            {prefs.mode !== 'quick' && direction?.includes('https://') && <small>会尝试读取支持的公开文档链接。</small>}
            {phase && (
              <small>
                当前记录 · {modes[session.mode]} · {session.manual ? '分阶段确认' : '全自动'}。设置用于新一轮。
              </small>
            )}
          </div>
        )}
        <div className="gz-inspect" key={id}>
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
          <Exchange key={step?.started} step={step} task={id} live={live} failure={step?.failure} />
        </div>
        {(phase === 'done' || session.checkpoint === 'save') &&
          ['fact', 'code', 'gate'].some(key => steps[key]?.round === round && steps[key]?.response?.blockers?.length > 0) && (
            <p className="gz-confirm-note">本轮仍有待核对项，可点相应角色查看，发布前请核对。</p>
          )}
        {phase === 'paused' && (
          <p className="gz-confirm-note">
            {session.checkpoint === 'save'
              ? session.finishOnly ? '请确认新标题和摘要，正文保持不变。' : '请确认选定标题与摘要，写入前可点主笔或修订查看全文。'
              : session.checkpoint === 'hypothesis'
                ? '确认选题假设后开始研究。'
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
            <small>{canResume ? '继续定稿会生成标题和摘要。仅写入正文会跳过后续步骤。' : '原稿或 DNA 已变化，可复制上方正文，不能直接覆盖。'}</small>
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
              {resumable && !canResume && <small>原稿或 DNA 已变化，请重新成文。</small>}
              <button
                type="button"
                className={'gz-btn ' + (incomplete || ((currentDraft || resumable) && canResume) ? '' : 'is-primary')}
                disabled={disabled || !saved}
                onClick={() => launch(false)}
              >
                <Icon name="spark" size={15} />
                {saving ? '正在保存…' : !saved ? '等待文章保存' : phase ? '重新成文' : '一键成文'}
              </button>
            </>
          )}
          <small>点角色看交稿，点阿 Q 跟随进度。{!phase && '成稿将替换原文，可撤销。'}</small>
        </footer>
      </div>
    </>
  )
  return (
    <section className="gz-team" aria-label="编辑部协作流程">
      <div className="gz-studio-layout">{view(false)}</div>
      <dialog ref={dialog} className="gz-team-wide" aria-label="编辑部协作大图">
        <div className="gz-studio-layout">{view(true)}</div>
      </dialog>
    </section>
  )
}

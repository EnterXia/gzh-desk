import { EditorialScore, FeedbackButtons, RatingDetails, Signals } from './preference.jsx'
import { intelligenceRoles } from '../../../src/intelligence-roles.js'
import { Publication } from '../../publication.jsx'
import { recommendation } from '../../../shared/writing-topic.js'
import React from 'react'
import { Heat, Icon, Modal } from '../../ui.jsx'

const clockOf = iso => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** 一圈一圈的雷达：外环、中环、扫描扇面、两个忽明忽暗的亮点，中间是真实的秒数。 */
export function Dial({ state = 'idle', seconds = 0, core = null }) {
  return (
    <div className={`gz-dial is-${state}`} aria-hidden="true">
      <span className="gz-dial-face" />
      <span className="gz-dial-ring" />
      <span className="gz-dial-sweep" />
      <span className="gz-dial-blip" style={{ '--gz-angle': '38deg' }} />
      <span className="gz-dial-blip is-second" style={{ '--gz-angle': '196deg' }} />
      <b className="gz-dial-core">{core ?? (seconds ? `${seconds}s` : '—')}</b>
    </div>
  )
}

/**
 * 一边扫一边读。三个阶段各自是真实的：先抓榜（每个榜给一行，抓到了写条数），
 * 再联网检索，最后模型挑角度。不画假进度条，秒数是真的。
 */
export function ScanStage({ scan }) {
  const activeRole=intelligenceRoles.find(([id])=>id===scan.phase)
  const phase = scan.phase === 'sources' ? 'sources' : scan.phase === 'thinking' ? 'thinking' : 'searching'
  const banks = scan.banks ?? []
  const label = phase === 'sources'
    ? '正在抓今天的热榜'
    : phase === 'thinking'
      ? '读到了材料，正在挑角度'
      : '在看热榜上今天在聊什么'
  const note = phase === 'sources'
    ? `逐个榜去抓，先到先用。抓到 ${banks.filter(row => row.ok).length} / ${banks.length || '—'} 个。`
    : phase === 'thinking'
      ? (scan.sourceCount ? `读了 ${scan.sourceCount} 条材料。` : '这一轮没检索到材料。') + '扫完给你几条候选，收不收由你点。'
      : scan.phase==='searching' ? '正在通过宿主补充检索。' : '下方是本轮选题的关注词。'
  const rows = phase === 'sources' && banks.length
    ? banks.map(row => ({ key: row.id, text: row.name, done: row.ok, count: row.count }))
    : (scan.queries ?? []).map(query => ({ key: query, text: query, done: phase !== 'searching' }))
  return (
    <div className="gz-scan">
      <Dial state={phase === 'thinking' ? 'thinking' : 'searching'} seconds={scan.seconds} />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">{activeRole ? activeRole[1]+'正在处理' : label}</p>
        <ul className="gz-scan-queries">
          {rows.map(row => (
            <li key={row.key} className={row.done ? 'is-done' : ''}>
              <i />
              {row.text}
              {typeof row.count === 'number' && row.count ? <em className="gz-scan-tally">{row.count} 条</em> : null}
            </li>
          ))}
          {!rows.length ? <li><i />正在准备检索词</li> : null}
        </ul>
        <p className="gz-scan-note">{note}</p>
      </div>
    </div>
  )
}

export function ReadyStage({ feedback, beginLabel, result, direction, taken, busy, onOpen, onBegin, onScan, onTakeAll }) {
  const rows = result.topics ?? []
  const left = rows.filter(row => !taken.has(row.title) && !row.duplicate).length
  const banks = (result.hotlist?.reports ?? []).filter(row => row.count)
  const stale = banks.filter(row => row.stale).length
  const supplement = result.web?.supplement
  const meta = [
    clockOf(result.generatedAt) ? `扫于 ${clockOf(result.generatedAt)}` : '',
    banks.length ? `直连 ${banks.length} 个来源 · ${result.hotlist.count} 条` : '',
    stale ? `${stale} 个来源使用过期缓存` : '',
    supplement?.enabled ? (result.web.error ? '宿主补充检索失败' : `宿主检索返回 ${supplement.count} 条`)
      : supplement ? '未调用宿主搜索' : '',
    result.dropped ? `去重 ${result.dropped} 条` : '',
    result.partial ? '输出被截断，只留了完整的几条' : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="gz-brief">
      <div className="gz-brief-head">
        <div className="gz-brief-meta">
          <b>本轮推荐 {rows.length} 条</b>
          <span>{direction.label} · {meta}</span>
        </div>
        <div className="gz-brief-actions">
          <button type="button" className="gz-btn is-small" onClick={onScan}><Icon name="refresh" size={14} />重新生成</button>
          {left && onTakeAll ? <button type="button" className="gz-btn is-small" onClick={onTakeAll}>收录新题 · {left}</button> : null}
        </div>
      </div>
      <div className="gz-picks">
        {rows.map(row => {
          const takenNow = taken.has(row.title)
          const busyNow = busy === row.title
          return (
            <article className={`gz-pick${takenNow ? ' is-taken' : ''}`} key={row.title}>
              {/* 整块可点：点题就是看完整判断，不让人为了看理由先点进一个按钮 */}
              <div
                className="gz-pick-body"
                role="button"
                tabIndex={0}
                aria-label={`看「${row.title}」的完整判断`}
                onClick={() => onOpen(row)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpen(row)
                  }
                }}
              >
                <div className="gz-pick-top">
                  {row.hot ? <span className="gz-pick-hot">{row.hot}</span> : <span className="gz-pick-hot is-quiet">{direction.label}</span>}
                  <Heat value={row.heat} readOnly />
                </div>
                <h3>{row.title}</h3>
                <Publication topic={recommendation(row,result)}/>
                <Signals row={row}/>
                <EditorialScore assessment={row.assessment}/>
              </div>
              {feedback && <FeedbackButtons row={row} feedback={feedback}/>}
              <div className="gz-pick-foot">
                <span className="gz-pick-who">{row.audience || `写给 ${direction.label} 的读者`}</span>
                {takenNow ? (
                  <span className="gz-take is-done"><Icon name="check" size={13} />已在池里</span>
                ) : (
                  <button type="button" className="gz-take is-go" onClick={() => onBegin(row)} disabled={busyNow}>
                    {busyNow ? '建稿中…' : <>{beginLabel}<Icon name="write" size={12} /></>}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

/**
 * 卡片的详情：把一条候选的全部判断摊开——为什么现在写、准备怎么写、写给谁。
 * 点「开始创作」就直接进稿纸，不再绕回话题库。
 */
export function PickDetail({ beginLabel, topic, row, direction, busy, onClose, onBegin, onCollect }) {
  const fields = [
    { key: 'why', label: '为什么现在值得写', value: row.why },
    { key: 'angle', label: '准备怎么写', value: row.angle },
    { key: 'audience', label: '写给谁', value: row.audience || `写给 ${direction.label} 的读者` },
  ].filter(item => item.value)
  return (
    <Modal
      title={row.hot ? `#${row.hot}` : direction.label}
      subtitle={`${direction.label} · 热度 ${row.heat}/5${row.source ? ` · 来自 ${row.source}` : ''}`}
      onClose={onClose}
      width={580}
      footer={(
        <>
          {onCollect && <button type="button" className="gz-linkbtn" onClick={() => onCollect(row)} disabled={busy}>先收进话题库</button>}
          <button type="button" className="gz-btn is-primary" onClick={() => onBegin(row)} disabled={busy}>
            <Icon name="write" size={14} />{busy ? '建稿中…' : beginLabel}
          </button>
        </>
      )}
    >
      <div className="gz-detail">
        <h3 className="gz-detail-title">{row.title}</h3>
        <Publication topic={topic}/>
        <Signals row={row}/>
        {topic.assessment && <div className="gz-topic-assessment">
          <EditorialScore assessment={topic.assessment} detailed/>
          <RatingDetails assessment={row.assessment}/>
          {topic.assessment.experiment && <p>实操建议 {topic.assessment.experiment}</p>}
          {topic.assessment.risk && <p>待核实 {topic.assessment.risk}</p>}
        </div>}
        {topic.link && <a href={topic.link} target="_blank" rel="noreferrer">查看榜单原文 ↗</a>}
        {topic.references.length>0 && <div className="gz-detail-field">
          <span>参考资料与发布时间</span>
          {topic.references.map((ref,i)=><div key={i}>
            <a href={ref.url} target="_blank" rel="noreferrer">{ref.title || ref.url} ↗</a>
            <Publication topic={ref}/>
          </div>)}
        </div>}
        {fields.map(item => (
          <div className="gz-detail-field" key={item.key}>
            <span>{item.label}</span>
            <p>{item.value}</p>
          </div>
        ))}
        {row.keywords?.length ? (
          <div className="gz-detail-tags">
            {row.keywords.map(word => <em key={word}>{word}</em>)}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

/** 还没扫 / 扫空了 / 正在问今天扫过没有，三种都走这一屏，文案不撒谎。 */
export function IdleStage({ direction, onScan, scanning, tried }) {
  const title = scanning ? '看看今天扫过没有' : tried ? '这一轮没挑出题' : '今天还没扫'
  const note = scanning
    ? '读到上一次的结果就接着用，不会重复花钱。'
    : tried
      ? '热榜里没有你能写的角度也算正常。换个方向，或者自己记一条。'
      : `${direction.hint}。先看一圈今天的三个热榜，再挑出你能写的题。`
  return (
    <div className="gz-scan is-idle">
      <Dial />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">{title}</p>
        <p className="gz-scan-note">{note}</p>
        <button type="button" className="gz-btn is-primary" onClick={onScan} disabled={scanning}>
          <Icon name="target" size={15} />{scanning ? '稍等一下……' : tried ? '再扫一轮' : '扫一轮今日热搜'}
        </button>
      </div>
    </div>
  )
}

export function ErrorStage({ message, onScan, onBoard }) {
  return (
    <div className="gz-scan is-error">
      <Dial state="idle" />
      <div className="gz-scan-body">
        <p className="gz-scan-phase">本轮暂无推荐</p>
        <p className="gz-scan-error"><Icon name="alert" size={14} />{message}</p>
        <button type="button" className="gz-btn is-primary" onClick={onBoard}>直接从热门榜单选题</button>
        <button type="button" className="gz-btn" onClick={onScan}><Icon name="refresh" size={14} />再试一次</button>
      </div>
    </div>
  )
}

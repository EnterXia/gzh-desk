import React from 'react'
import { Icon } from './ui.jsx'
import { writingFlow } from './writing-flow.js'

const names = {
  confirm:'作者确认', chief:'总编派工', hunter:'选题', web:'联网检索', research:'整理证据', outline:'写作方案',
  draft:'撰写初稿', review:'通读审稿', fact:'事实核验', voice:'风格校验', code:'技术审读',
  decision:'审稿决定', revise:'修改正文', finalize:'标题与摘要', gate:'发布质检', reader:'读者盲审',
}
const labels = { paused:'等你确认', waiting:'待执行', failed:'失败', live:'进行中', stopped:'已中断', empty:'无结果', searchError:'检索失败', unavailable:'未启用', check:'待核对', done:'完成' }

export function WritingFlow({session, status, departments, open}) {
  const lanes = writingFlow(session)
  const fact = session.steps.fact
  const owner = key => key==='confirm' ? '' : departments.find(d => d.members.some(([id]) => id === key))?.name ?? '阿 Q'
  const renderNodes = ({nodes}) => <ol>
    {nodes.map(({key,row,state,parallel}) =>
      <li key={key} data-state={state}>
        <button type="button" disabled={!row} onClick={()=>open(key,row.started)}
          aria-current={['live','paused'].includes(state) ? 'step' : undefined}>
          <span aria-hidden="true">{state==='done' ? '✓' : ['failed','empty','check','searchError','unavailable'].includes(state) ? '!' : ''}</span>
          <b>{names[key]}</b>
          <small>{owner(key)}{parallel && ' · 并行'}</small>
          <em>{labels[state]}</em>
          {row && <Icon name="chevronRight" size={13}/>}
        </button>
      </li>)}
  </ol>
  return <section className="gz-writing-flow" aria-label="写作流程">
    <div><strong>写作流程</strong><small role="status">{status}</small></div>
    {lanes.map(lane=>lane===lanes.at(-1)
      ? <React.Fragment key={lane.round}>
          {lane.round>0 && <small>第 {lane.round+1} 版</small>}
          {renderNodes(lane)}
        </React.Fragment>
      : <details key={lane.round}><summary>第 {lane.round+1} 版 · {lane.nodes.length} 步</summary>{renderNodes(lane)}</details>)}
    {fact?.advisory && <button type="button" className="gz-advice-link" onClick={()=>open('fact',fact.started)}>
      <Icon name="search" size={15}/>事实顾问
      <small>{fact.failure ? '未完成 · 不影响成稿' : !fact.ended ? '独立检查中' :
        fact.response?.edits?.length ? fact.response.edits.length+' 条提示 · 自行采纳' : '暂无风险提示'}</small>
      <Icon name="chevronRight" size={13}/>
    </button>}
    {session.direction && <details><summary>本轮要求</summary><p>{session.direction}</p></details>}
  </section>
}

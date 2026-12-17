import React from 'react'

const choices=[['like','感兴趣'],['dismiss','不感兴趣'],['less','减少类似']]
const labels=Object.fromEntries(choices)

export function FeedbackButtons({row,feedback}) {
  const selected=feedback.entries.find(item=>item.title===row.title)?.action
  return <div className="gz-topic-votes" role="group" aria-label={row.title+' 的推荐反馈'}>
    {choices.map(([action,label])=><button key={action} type="button" disabled={feedback.pending}
      aria-pressed={selected===action} onClick={()=>feedback.save(row,selected===action?'clear':action)}>
      {label}
    </button>)}
  </div>
}

export function FeedbackHistory({feedback}) {
  if(!feedback.entries.length) return null
  return <details className="gz-vote-history">
    <summary>我的反馈 · {feedback.entries.length}</summary>
    <p>偏好在下次推荐时生效。「不感兴趣」会立即隐藏该题。</p>
    {feedback.entries.map(row=><div key={row.title}>
      <b>{labels[row.action]}</b><span>{row.title}</span>
      <button className="gz-linkbtn" type="button" disabled={feedback.pending}
        onClick={()=>feedback.save(row,'clear')}>撤销</button>
    </div>)}
  </details>
}

export function Signals({row}) {
  const trend=row.trend
  const changes=[]
  if (trend?.sourceCount>1) changes.push(trend.sourceCount+' 个来源')
  if (trend?.rise) changes.push(trend.platform+' 上升 '+trend.rise+' 位')
  if (trend?.day!=null) changes.push('GitHub 24 小时 '+(trend.day>0?'+':'')+trend.day+' Star')
  if (trend?.week!=null) changes.push('7 天 '+(trend.week>0?'+':'')+trend.week+' Star')
  return <>
    {!!changes.length && <p className="gz-topic-signals">{changes.join(' · ')}</p>}
    {row.duplicate && <p className="gz-topic-duplicate">{row.duplicate.reason}，已有文章《{row.duplicate.title}》</p>}
  </>
}

export function EditorialScore({assessment, detailed=false}) {
  const {score,reason}=assessment ?? {}
  const rated=Number.isFinite(score)
  if (!rated && !reason && !detailed) return null
  return <div className="gz-editorial-score">
    {rated && <span className="gz-score-ring" role="img" aria-label={`编辑评分 ${score} 分，满分 100 分`}>
      <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" strokeWidth="2.5">
        <circle cx="20" cy="20" r="18" stroke="var(--gz-line)"/>
        {score>0 && <circle cx="20" cy="20" r="18" stroke="currentColor" strokeLinecap="round"
          pathLength="100" strokeDasharray={`${score} 100`} transform="rotate(-90 20 20)"/>}
      </svg>
      {score}
    </span>}
    <div>
      {rated ? <strong>编辑推荐{detailed && <small>满分 100 分</small>}</strong> : detailed && <strong>编辑未评分</strong>}
      {reason && <p className={detailed ? undefined : 'gz-recommend-reason'}>{reason}</p>}
    </div>
  </div>
}

const dimensions=[['freshness','时效性'],['fit','账号匹配'],['reach','传播潜力'],['evidence','材料完整度']]
export function RatingDetails({assessment}) {
  if (!assessment?.dimensions) return null
  return <div className="gz-rating-details">
    {dimensions.map(([id,label])=>{
      const value=assessment.dimensions[id]
      return <div key={id}><span>{label}</span>
        {value!=null && <meter min="0" max="100" value={value} aria-label={label}/>}
        <b>{value??'未知'}</b>
      </div>
    })}
    <small>时效性取最新引用的发布时间，材料分依据原文数量、摘要和日期。匹配度与传播潜力由模型判断，分数不代表实际阅读量。</small>
  </div>
}

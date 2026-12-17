import { finalSteps } from '../shared/editorial/roles.js'

export function searchState(response) {
  if (response?.sources?.length) return 'done'
  const warning = response?.warning
  if (!warning) return 'empty'
  if (/未开启|没有提供联网检索|缺少检索服务商|未配置/.test(warning)) return 'unavailable'
  return 'searchError'
}

// 同一轮重试只显示最后一次，详情仍可切换历史调用。
export function writingFlow(session) {
  const { steps, round = 0, phase, mode, keepRound } = session
  const plan = steps.chief?.response
  const quick = mode === 'quick' && !session.planFirst
  const finish = finalSteps
  const lanes = []
  for (let n = 0; n <= round; n++) {
    const rows = {}
    for (const [key, latest] of Object.entries(steps)) {
      const row = [...(latest.versions ?? []), latest].reverse().find(s => (s.round ?? 0) === n)
      if (row) rows[key] = row
    }
    const pending = n === round && phase !== 'done'
    const writing = pending && !session.finishOnly && keepRound == null
    const review = session.planFirst ? ['voice','code'] : quick ? ['review'] : ['fact','voice','code']
    const order = [
      ...(!n ? ['chief','hunter','web','research','outline','draft'] : []),
      ...(!quick ? ['revise'] : []), ...review, 'decision', ...(quick ? ['revise'] : []), ...finish,
    ]
    if (session.planFirst && rows.fact && !rows.fact.advisory) order.push('fact')
    const expected = new Set()
    if (writing) {
      if (!n) {
        if (session.leader) expected.add('chief')
        if (plan?.research && session.allowSearch && plan.query) expected.add('web')
        if (plan?.research) expected.add('research')
        expected.add('outline').add('draft')
      }
      for (const key of review) if (key !== 'code') expected.add(key)
    }
    if (pending) finish.forEach(key => expected.add(key))
    const nodes = order.filter(key => rows[key] || expected.has(key)).map(key => {
      const row = rows[key]
      const state = !row ? 'waiting' : row.failure ? 'failed'
        : !row.ended ? (phase === 'running' && n === round ? 'live' : 'stopped')
        : key === 'web' ? searchState(row.response)
        : row.response?.blockers?.length ? 'check' : 'done'
      return { key, row, state, parallel: !quick && review.includes(key) && (!session.planFirst || !!rows.code) }
    })
    if (n === round && phase === 'paused') {
      const at = session.checkpoint === 'save' ? nodes.length : nodes.findIndex(node => !node.row)
      nodes.splice(at < 0 ? nodes.length : at, 0, {key:'confirm',state:'paused'})
    }
    if (nodes.length) lanes.push({ round:n, nodes })
  }
  return lanes
}

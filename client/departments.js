import { finalSteps } from '../shared/editorial/roles.js'

const workflows = [
  ['study', '研究员', ['web', 'research']],
  ['writing', '写手', ['outline', 'draft', 'revise']],
  ['editing', '风格编辑', ['review', 'voice', 'code']],
  ['publishing', '定稿编辑', finalSteps],
  ['advisor', '事实顾问', ['fact']],
]

export function groupDesks(desks) {
  const byId = new Map(desks.map(desk => [desk[0], desk]))
  return workflows.map(([id, name, keys]) => ({
    id, name, members: keys.map(key => byId.get(key)).filter(Boolean),
  }))
}

// 首页只汇总实际调用。并行核验中只要还有步骤在运行，工位就保持亮屏。
export function officeMode(step, phase, busy) {
  if (busy) return 'live'
  if (!step) return 'wait'
  if (step.advisory) return step.failure ? 'wait' : step.ended ? 'done' : 'live'
  if (step.failure) return 'halt'
  if (step.ended) return step.response?.blockers?.length ? 'return' : 'done'
  return phase === 'running' ? 'live' : 'halt'
}

export function departmentMode(members, steps, phase, busyRole) {
  const modes = members.map(([key]) => officeMode(steps[key], phase, busyRole === key))
  return ['live','halt','return','done','wait'].find(mode => modes.includes(mode)) ?? 'wait'
}

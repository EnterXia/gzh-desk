const departments = [
  ['topics', '选题部', ['hunter', 'web', 'research']],
  ['writing', '创作部', ['outline', 'draft', 'revise', 'finalize']],
  ['editing', '审校部', ['review', 'fact', 'voice', 'code', 'gate', 'reader']],
  ['publishing', '出版部', ['dna', 'articles', 'schedule']],
]

export function groupDesks(desks) {
  const byId = new Map(desks.map(desk => [desk[0], desk]))
  return departments.map(([id, name, keys]) => ({
    id, name, members: keys.map(key => byId.get(key)).filter(Boolean),
  }))
}

// 首页只汇总实际调用。并行任务优先显示工作中，不能因一人交稿就让部门休眠。
export function officeMode(step, phase, busy) {
  if (busy) return 'live'
  if (!step) return 'wait'
  if (step.failure) return 'halt'
  if (step.ended) return step.response?.blockers?.length ? 'return' : 'done'
  return phase === 'running' ? 'live' : 'halt'
}

export function departmentMode(members, steps, phase, busyRole) {
  const modes = members.map(([key]) => officeMode(steps[key], phase, busyRole === key))
  return ['live','halt','return','done','wait'].find(mode => modes.includes(mode)) ?? 'wait'
}

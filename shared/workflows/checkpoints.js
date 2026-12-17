// 一个成功调用对应一个可复用的检查点。失败、停止和重试均保留当轮记录。
/**
 * @typedef {import('../contracts/writing').Session} Session
 * @param {Session} session
 * @param {import('../contracts/writing').WorkflowEvent} event
 * @returns {Session}
 */
export function applyEvent(session, event) {
  const { task, ...delta } = event
  const prev = session.steps[task]
  const versions = prev?.versions ?? []
  const row = delta.started
    ? { ...delta, versions: prev ? [...versions, { ...prev, versions: undefined }] : [] }
    : { ...prev, ...delta }
  return { ...session, steps: { ...session.steps, [task]: row }, round: delta.round ?? session.round }
}

/**
 * @param {string} draft
 * @param {string} title
 * @param {string} digest
 */
export function releaseCheck(draft, title, digest) {
  const blockers = []
  if (!draft.trim() || !title.trim() || !digest.trim()) blockers.push('成稿内容不完整')
  if (/Core_Thesis|Key_Claims|Working_Hypothesis|Scope_Out|Evidence_Map|待补充|\[待填/.test(draft))
    blockers.push('清除内部流程词或待填标记')
  const prose = draft.replace(/^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}/gm, '')
  if (/[（(]\s*(?:S\d+|推断)\s*[）)]/.test(prose)) blockers.push('删除正文里的资料编号或推断标注')
  if (/^#\s/m.test(prose)) blockers.push('删除正文中的一级标题')
  if (/^##\s*(开头|主体|结尾|总结|一、|二、|三、)/m.test(draft)) blockers.push('把大纲式小标题改成具体判断')
  if ((draft.match(/^\s*\x60{3}/gm) ?? []).length % 2) blockers.push('闭合 Markdown 代码块')
  return {
    summary: blockers.length ? '发布检查未通过' : '发布格式检查通过',
    blockers,
    edits: [],
  }
}

/**
 * @param {Session} base
 * @param {boolean} keepBody
 * @returns {Session}
 */
export function beginSession(base, keepBody) {
  const approved = base.checkpoint ? [...base.approved, base.checkpoint] : base.approved
  const keepRound = keepBody ? base.round ?? 0 : base.keepRound
  return { ...base, planFirst: !!base.leader, approved, keepRound, phase: 'running', checkpoint: null, error: null }
}

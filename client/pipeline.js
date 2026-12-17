import { participation } from './activity.js'
export const modes = { quick: '快速', standard: '标准', deep: '深度' }
export const roles = {
  web: ['网络搜索','按总编给出的公开关键词检索资料'],
  hunter: ['选题（历史记录）', '旧版选题交稿'],
  research: ['研究员', '整理证据、反例和资料缺口'],
  outline: ['写作方案', '确定方向、核心判断、暂定标题、摘要和章节结构'],
  draft: ['主笔', '根据风格档案完成初稿'],
  review: ['审稿', '检查论据、行文和材料缺口'],
  fact: ['事实顾问', '独立提示成稿中的事实风险，由作者决定是否采纳'],
  voice: ['风格', '校验语气、节奏和结构，优先对照所选风格档案'],
  code: ['技术', '静态审读 Go 示例与文中结论'],
  revise: ['修订', '依据退回意见修改，交回复审'],
  finalize: ['标题', '选择标题和摘要组合'],
  gate: ['质检', '检查格式、内部用语及发布要求'],
  reader: ['读者', '只读标题和正文，提供独立阅读意见'],
}

export function teamFor(mode, steps = {}) {
  const list =
    mode === 'quick' && steps.review && !steps.voice
      ? ['outline', 'draft', 'review', 'revise', 'finalize', 'gate', 'reader','fact']
      : [
          'outline',
          'draft',
          ...(steps.code || /\x60{3}go\s/i.test(steps.draft?.text || '') ? ['code'] : []),
          'fact',
          'voice',
          'revise',
          'finalize',
          'gate',
          'reader',
        ]
  list.unshift('research')
  // 保留旧稿中的选题交稿，新的任务不再调度该角色。
  for (const key of ['web','hunter']) {
    if (steps[key] && !list.includes(key)) list.unshift(key)
  }
  return list.map((key) => [key, ...roles[key]])
}

// 一个成功调用对应一个可复用的检查点。失败、停止和重试均保留当轮记录。
export function applyEvent(session, event) {
  const { task, ...delta } = event
  const prev = session.steps[task]
  const versions = prev?.versions ?? []
  const row = delta.started
    ? { ...delta, versions: prev ? [...versions, { ...prev, versions: undefined }] : [] }
    : { ...prev, ...delta }
  return { ...session, steps: { ...session.steps, [task]: row }, round: delta.round ?? session.round }
}

export function releaseCheck(draft, title, digest) {
  const blockers = [],
    edits = []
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
    edits,
  }
}

// 只允许采用本轮已经完成的正文。旧版 blocked 记录也可直接读，不重跑模型。
export function authorDraft(session) {
  const { phase, checkpoint, round = 0, steps } = session
  if (phase !== 'blocked' && !(phase === 'paused' && (checkpoint === 'review' || checkpoint === 'audit' + round))) return null
  const row = round ? steps.revise : steps.draft
  if (!row?.ended || row.failure || row.round !== round || !row.text?.trim()) return null
  return row.text
}

export function adoptDraft(article, session, revision) {
  const body = authorDraft(session)
  if (!body || session.revision !== revision) throw Error('稿件或风格档案已变化，请先核对正文')
  return { type: 'article.update', id: article.id, expectedUpdatedAt: article.updatedAt, patch: { body } }
}

export function needsFinalization({ phase, round = 0, steps }) {
  return phase === 'done' && ['finalize', 'gate', 'reader'].some(key => {
    const row = steps[key]
    return !row?.ended || row.failure || row.round !== round
  })
}

// 旧版「只写正文」也标为 done。按当前稿件补跑，保留前序审稿记录。
export function restartFinalization(session, revision) {
  const steps = { ...session.steps }
  for (const key of ['finalize', 'gate', 'reader']) delete steps[key]
  return { ...session, activity:participation(session), steps, revision, finishOnly: true, keepRound: session.round ?? 0,
    approved: [], checkpoint: null, error: null }
}

// 排版暂时留空，保留原文供写手参考，避免把空字符串自动保存到文章库。
export function awaitingRewrite(session, revision, body) {
  if (!body.trim() || !session.planFirst || session.finishOnly) return false
  if (session.phase === 'running' || session.phase === 'saving') return true
  return session.revision === revision && ['error','stopped','paused','blocked'].includes(session.phase)
}

import { roles, finalSteps } from '../shared/editorial/roles.js'
export { roles }
import { participation } from './activity.js'
export const modes = { quick: '快速', standard: '标准', deep: '深度' }
export function teamFor(mode, steps = {}) {
  const list =
    mode === 'quick' && steps.review && !steps.voice
      ? ['outline', 'draft', 'review', 'revise', ...finalSteps, 'fact']
      : [
          'outline',
          'draft',
          ...(steps.code || /\x60{3}go\s/i.test(steps.draft?.text || '') ? ['code'] : []),
          'fact',
          'voice',
          'revise',
          ...finalSteps,
        ]
  list.unshift('research')
  // 保留旧稿中的选题交稿，新的任务不再调度该角色。
  for (const key of ['web','hunter']) {
    if (steps[key] && !list.includes(key)) list.unshift(key)
  }
  return list.map((key) => [key, ...roles[key]])
}

export { applyEvent, releaseCheck } from '../shared/workflows/checkpoints.js'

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
  return phase === 'done' && finalSteps.some(key => {
    const row = steps[key]
    return !row?.ended || row.failure || row.round !== round
  })
}

// 旧版「只写正文」也标为 done。按当前稿件补跑，保留前序审稿记录。
export function restartFinalization(session, revision) {
  const steps = { ...session.steps }
  for (const key of finalSteps) delete steps[key]
  return { ...session, activity:participation(session), steps, revision, finishOnly: true, keepRound: session.round ?? 0,
    approved: [], checkpoint: null, error: null }
}

// 排版暂时留空，保留原文供写手参考，避免把空字符串自动保存到文章库。
export function awaitingRewrite(session, revision, body) {
  if (!body.trim() || !session.planFirst || session.finishOnly) return false
  if (session.phase === 'running' || session.phase === 'saving') return true
  return session.revision === revision && ['error','stopped','paused','blocked'].includes(session.phase)
}

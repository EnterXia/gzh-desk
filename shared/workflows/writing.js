import { createExecution, pick } from './execution.js'
import { releaseCheck } from './checkpoints.js'

const valid = value => typeof value === 'string' && value.trim()

export async function compose(article, direction, request, progress, config = {}) {
  const { mode = 'quick', resume = {}, signal } = config
  const id = article.id
  const execution = createExecution(article, direction, request, progress, config)
  const { run, pause } = execution
  let context, plan, draft
  const keep = config.finishOnly || config.keepRound != null
  if (config.finishOnly) {
    if (!valid(article.body)) throw Error('当前正文为空，无法定稿')
    draft = article.body
    execution.round = config.keepRound ?? 0
  } else if (keep) {
    // 作者已选定正文，直接恢复该版本，不能按新版审核规则重演旧轮次。
    execution.round = config.keepRound
    const row = execution.round ? resume.revise : resume.draft
    if (!row?.ended || row.failure || row.round !== execution.round || !valid(row.text) || !resume.outline?.ended)
      throw Error('本轮记录不完整，请重新成文')
    draft = row.text
    plan = { data: resume.outline.response, model: resume.outline.model }
  } else {
    const chief = config.leader ? (await run('chief',{allowSearch:!!config.allowSearch})).data : null
    const query = config.allowSearch && chief?.query
    // 选题带着参考原文节选时，即使快速/标准模式也先做研究：有了能引用的事实，
    // 方案和正文才不至于只能把「我只看到标题」反复说一遍。没有节选则不多跑这一步。
    const hasExcerpt = (article.topic?.references ?? []).some(row => row?.snippet)
    const investigate = chief ? chief.research || hasExcerpt : mode === 'deep' || hasExcerpt ||
      (mode === 'standard' && /https:\/\//i.test(article.body + ' ' + direction))
    if (chief) context = { 总编派工:chief.brief }
    if (investigate) {
      const web = query ? (await run('web',{query,allowSearch:true})).data : null
      const study = await run('research', {
        brief:direction || article.title,
        ...(web ? {sources:web.sources,searchWarning:web.warning || (!web.sources.length ? '没有检索到资料' : undefined)} : {}),
      })
      context = {...context, 证据矩阵:study.data, 资料:study.materials}
    }
    plan = await run('outline', { context, planFirst:!!config.leader })
    pause('outline')
    draft = (await run('draft', { outline: plan.data, context })).text
  }
  const outline = plan?.data ?? resume.outline?.response
  const decide = async review => {
    const result = await run('decision',{draft,brief:context?.总编派工,review})
    return {summary:result.data.reason, edits:result.data.edits}
  }
  let final
  // 所有定稿入口共用同一顺序，质检在本地完成，也要留下可查看的记录。
  const finish = async (allowRevision = false) => {
    final = await run('finalize', { draft, outline })
    const { titles, options, titleIndex, digestIndex } = final.data
    const title = pick(titles, titleIndex, 64)
    const digest = pick(options, digestIndex, 120)
    const gate = await run('gate', { title, digest, draft }, () => releaseCheck(draft, title, digest))
    if (allowRevision && gate.data.blockers.length) return gate.data
    try {
      await run('reader', { title, draft })
    } catch (error) {
      // 盲读是建议性检查，失败只留在该节点，不挡住保存。
      if (signal?.aborted) throw error
    }
    return null
  }
  if (keep || (mode === 'quick' && !config.leader)) {
    if (!keep) {
      const review = await run('review', { outline, draft })
      const instructions = review.data
      pause('review')
      draft = (await run('revise', { outline, draft, review: instructions, context })).text
    }
    await finish()
  } else {
    // 从已有修订稿恢复，避免旧版多轮审稿记录回退到初稿。
    if (resume.revise?.ended && resume.revise.round > 0) {
      draft = resume.revise.text
      execution.round = resume.revise.round
    }
    for (;;) {
      const reviewers = ['voice']
      if (/^`{3}go\s/im.test(draft)) reviewers.push('code')
      const results = await Promise.allSettled(reviewers.map(task=>run(task,{draft})))
      signal?.throwIfAborted()
      const code = results[1]
      if (code?.status === 'rejected') throw code.reason
      const technical = code?.value.data
      // 只有明确的技术错误或本地格式检查能自动派修，最多一次。
      const decision = !execution.round && technical?.blockers.length && config.leader
        ? await decide({code:technical}) : null
      pause(mode==='quick' ? 'review' : 'audit'+execution.round)
      /** @type {{ gate: object } | { summary: string, edits: string[] } | null} */
      let review = decision?.edits.length ? decision : null
      if (!review) {
        const gate = await finish(execution.round === 0)
        if (!gate) break
        review = { gate }
      }
      execution.round++
      draft = (await run('revise', { outline, draft, review, context })).text
    }
  }
  if (!final) throw Error('缺少定稿结果')
  const { titles, options, titleIndex, digestIndex } = final.data
  pause('save')
  const patch = { title: pick(titles, titleIndex, 64), digest: pick(options, digestIndex, 120), ...(config.finishOnly ? {} : { body: draft }) }
  if (config.leader) {
    const study = resume.research
    const evidence = context?.证据矩阵 ? {证据矩阵:context.证据矩阵, 资料:context.资料}
      : study?.ended ? {证据矩阵:study.response, 资料:study.materials} : undefined
    // 工作台在保存成功后才启动独立顾问。失败只留在该节点，不影响成稿。
    const advise = async () => {
      try {
        await run('fact', { title:patch.title, digest:patch.digest, draft, originalBody:article.body, evidence })
      } catch (error) {
        if (signal?.aborted) throw error
      }
    }
    if (config.afterSave) config.afterSave(advise)
    else await advise()
  }
  const assist = (task, data, model = final.model) => ({
    type: 'article.assist',
    id,
    task,
    entry: data ? { engine: 'model', model, data } : null,
  })
  return [
    { type: 'article.update', id, expectedUpdatedAt: article.updatedAt, patch },
    ...(config.finishOnly ? [] : [assist('outline', outline, plan.model)]),
    assist('title', { titles }),
    assist('digest', { options }),
    ...(config.finishOnly ? [] : [assist('draft', null)]),
  ]
}

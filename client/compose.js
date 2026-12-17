import { writingAttachments } from '../shared/attachments.js'
import { releaseCheck } from './pipeline.js'

const valid = (value) => typeof value === 'string' && value.trim()
const strings = (rows) => Array.isArray(rows) && rows.every(valid)
// 包括旧版本检查点，事实、风格和盲读只能建议，不单独触发改稿。
function reviewData(task, data) {
  if (!['fact', 'voice', 'reader'].includes(task) || !strings(data?.blockers) || !strings(data?.edits)) return data
  return { ...data, edits: [...data.blockers, ...data.edits], blockers: [] }
}

function pick(rows, index, limit) {
  if (!strings(rows) || !rows.length || !rows.some(row => row.trim())) {
    throw new Error('AI 未选出有效的标题或摘要')
  }
  const at = Number.isInteger(index) && index >= 0 && index < rows.length && rows[index]?.trim() ? index : 0
  return rows[at].trim().slice(0, limit)
}

function describe(task, result) {
  const row = result.data
  if (task === 'chief') return [row.reason,row.brief].join('\n')
  if (task === 'decision') return [row.reason,...row.edits].join('\n')
  if (task === 'web') return row.sources.map(s=>s.title+' '+s.url).join('\n') || row.warning || '没有检索到资料'
  if (task === 'outline') {
    if (
      !Array.isArray(row?.structure) ||
      !row.structure.length ||
      !row.structure.every((section) => valid(section?.heading) && strings(section.points ?? []))
    )
      throw Error('策划缺少可用章节')
    return [
      row.direction && '写作方向 · ' + row.direction,
      row.thesis && '核心判断 · ' + row.thesis,
      row.titles?.[0] && '暂定标题 · ' + row.titles[0],
      row.digest && '暂定摘要 · ' + row.digest,
      row.opening,
      ...row.structure.map((r) => [r.heading, ...(r.points ?? [])].join('\n')),
      row.ending,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (task === 'research')
    return [
      row.thesis,
      ...row.matrix.map(
        (r) => r.claim + ' · ' + r.verdict + ' [' + r.sources.join(',') + ']\n反例或限制：' + r.counter,
      ),
      ...(row.gaps ?? []),
    ].join('\n')
  if (task === 'finalize')
    return pick(row?.titles, row?.titleIndex, 64) + '\n' + pick(row?.options, row?.digestIndex, 120)
  if (['draft', 'revise'].includes(task)) {
    if (!valid(result.text)) throw Error('AI 未返回正文')
    return result.text
  }
  if (!valid(row?.summary) || !strings(row.edits) || (task !== 'review' && !strings(row.blockers)))
    throw Error('审稿意见格式不完整')
  return [row.summary, ...(row.blockers ?? []).map((x) => 'P0 · ' + x), ...row.edits.map((x) => 'P1 · ' + x)].join(
    '\n',
  )
}

export async function compose(article, direction, request, progress, config = {}) {
  const { mode = 'quick', resume = {}, signal } = config
  const id = article.id
  const source = {
    标题: article.title,
    摘要: article.digest,
    正文: article.body,
    栏目: article.column,
    标签: article.tags,
  }
  let round = 0
  async function run(task, extra = {}, local) {
    signal?.throwIfAborted()
    const prev = resume[task]
    const cached = task !== 'fact' && [...(prev?.versions ?? []), prev].find((s) => s?.ended && s.round === round)
    if (cached)
      return { data: reviewData(task, cached.response), text: cached.text, model: cached.model, materials: cached.materials }
    const input =
      task === 'reader'
        ? { 标题: extra.title, 正文: extra.draft }
        : task === 'fact'
          ? { 最终标题:extra.title, 最终摘要:extra.digest, 待核稿:extra.draft, 原稿:extra.originalBody, 证据:extra.evidence }
        : task === 'gate'
          ? { 待检稿件: extra }
          : {
              作者要求: direction,
              原稿: ['finalize', 'voice', 'code'].includes(task) ? undefined : source,
              研究方向: extra.brief,
              搜索词: extra.query,
              证据: extra.evidence,
              补充材料: extra.context,
              写作方案: extra.outline,
              待审稿: extra.draft,
              审稿意见: extra.review,
              上轮意见: extra.previous,
            }
    progress({ task, started: Date.now(), input, round, ...(task==='fact' && {advisory:true}) })
    let result
    try {
      result = local
        ? { data: local(), model: '本地检查', engine: 'model' }
        : await request({
            articleId: id,
            task,
            automatic: true,
            ...writingAttachments(task, config.attachments),
            ...(task === 'reader' ? {} : { direction, mode }),
            ...extra,
          })
      signal?.throwIfAborted()
      result = { ...result, data: reviewData(task, result.data) }
      if (task === 'chief' && result.engine === 'model') {
        const order = result.data
        const query = config.allowSearch ? order.query : ''
        result.data = {
          ...order, query,
          research:Boolean(mode==='deep' || order.research || query ||
            (mode==='standard' && /https:\/\//i.test(article.body+' '+direction))),
        }
      }
      const { attempts, instructions, dna, model, data, raw, text, materials } = result
      const styleTrace = local || task === 'web' ? {kind:'independent'} : result.styleTrace
      progress({ task, attempts, instructions, dna, styleTrace, model, materials, response: data ?? text ?? raw })
      if (result.engine !== 'model' && !(task==='web' && result.engine==='search') && !(task==='outline' && result.fallback)) throw Error(result.warning || '未获得 AI 结果')
      if (task==='outline' && extra.planFirst &&
          (!valid(data?.direction) || !valid(data?.thesis) || !valid(data?.titles?.[0]) || !valid(data?.digest)))
        throw Error(data?.structure && !Object.hasOwn(data,'direction') && !Object.hasOwn(data,'digest')
          ? '写作服务返回了旧版方案格式。请完全退出并重新打开 DeepSeek Harness，再从中断处继续。'
          : '写作方案缺少方向、主旨、暂定标题或摘要，请重新生成方案')
      const delivery = describe(task, result)
      progress({ task, text: delivery, ended: Date.now(), response: result.data ?? text, ...(result.warning ? { warning: result.warning } : {}) })
      return result
    } catch (err) {
      if (!signal?.aborted) progress({ task, failure: err.message, attempts: result?.attempts })
      throw err
    }
  }

  const pause = (checkpoint) => {
    if (config.manual && !config.approved?.includes(checkpoint)) {
      throw Object.assign(Error('等待确认'), { checkpoint })
    }
  }
  let context, plan, draft
  const keep = config.finishOnly || config.keepRound != null
  if (config.finishOnly) {
    if (!valid(article.body)) throw Error('当前正文为空，无法定稿')
    draft = article.body
    round = config.keepRound ?? 0
  } else if (keep) {
    // 作者已选定正文，直接恢复该版本，不能按新版审核规则重演旧轮次。
    round = config.keepRound
    const row = round ? resume.revise : resume.draft
    if (!row?.ended || row.failure || row.round !== round || !valid(row.text) || !resume.outline?.ended)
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
      round = resume.revise.round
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
      const decision = !round && technical?.blockers.length && config.leader
        ? await decide({code:technical}) : null
      pause(mode==='quick' ? 'review' : 'audit'+round)
      let review = decision?.edits.length ? decision : null
      if (!review) {
        const gate = await finish(round === 0)
        if (!gate) break
        review = { gate }
      }
      round++
      draft = (await run('revise', { outline, draft, review, context })).text
    }
  }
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

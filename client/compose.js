import { releaseCheck } from './pipeline.js'

const valid = (value) => typeof value === 'string' && value.trim()
const strings = (rows) => Array.isArray(rows) && rows.every(valid)
// 包括旧版本检查点，风格和盲读只能建议，不单独触发改稿。
function reviewData(task, data) {
  if (!['voice', 'reader'].includes(task) || !strings(data?.blockers) || !strings(data?.edits)) return data
  return { ...data, edits: [...data.blockers, ...data.edits], blockers: [] }
}

function pick(rows, index, limit) {
  if (
    !strings(rows) ||
    rows.length < 2 ||
    !Number.isInteger(index) ||
    !rows[index] ||
    rows[index].trim().length > limit
  ) {
    throw new Error('AI 未选出有效的标题或摘要')
  }
  return rows[index].trim()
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
      row.thesis,
      row.opening,
      ...row.structure.map((r) => [r.heading, ...(r.points ?? [])].join('\n')),
      row.ending,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (task === 'hunter') return [row.topic, row.hypothesis, row.difference, ...row.questions].join('\n')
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
    const cached = [...(prev?.versions ?? []), prev].find((s) => s?.ended && s.round === round)
    if (cached)
      return { data: reviewData(task, cached.response), text: cached.text, model: cached.model, materials: cached.materials }
    const input =
      task === 'reader'
        ? { 标题: extra.title, 正文: extra.draft }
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
    progress({ task, started: Date.now(), input, round })
    let result
    try {
      result = local
        ? { data: local(), model: '本地检查', engine: 'model' }
        : await request({
            articleId: id,
            task,
            automatic: true,
            ...(task === 'reader' ? {} : { direction, mode }),
            ...extra,
          })
      signal?.throwIfAborted()
      result = { ...result, data: reviewData(task, result.data) }
      if (task === 'chief' && result.engine === 'model') {
        const order = result.data
        const query = config.allowSearch ? order.query : ''
        result.data = {
          ...order, query, hunt:mode==='deep' || order.hunt,
          research:Boolean(mode==='deep' || order.research || query ||
            (mode==='standard' && /https:\/\//i.test(article.body+' '+direction))),
        }
      }
      const { attempts, instructions, dna, model, data, raw, text, materials } = result
      progress({ task, attempts, instructions, dna, model, materials, response: data ?? text ?? raw })
      if (result.engine !== 'model' && !(task==='web' && result.engine==='search')) throw Error(result.warning || '未获得 AI 结果')
      const delivery = describe(task, result)
      progress({ task, text: delivery, ended: Date.now(), response: result.data ?? text })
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
    const hunt = chief ? chief.hunt : mode === 'deep'
    const query = config.allowSearch && chief?.query
    const investigate = chief ? chief.research : mode === 'deep' ||
      (mode === 'standard' && /https:\/\//i.test(article.body + ' ' + direction))
    if (chief) context = { 总编派工:chief.brief }
    if (hunt) {
      const hunter = await run('hunter')
      context = {...context, 方向假设:hunter.data}
      pause('hypothesis')
    }
    if (investigate) {
      const web = query ? (await run('web',{query,allowSearch:true})).data : null
      const study = await run('research', {
        brief:context?.方向假设 ?? chief?.brief ?? article.title,
        ...(web ? {sources:web.sources,searchWarning:web.warning || (!web.sources.length ? '没有检索到资料' : undefined)} : {}),
      })
      context = {...context, 证据矩阵:study.data, 资料:study.materials}
    }
    plan = await run('outline', { context })
    pause('outline')
    draft = (await run('draft', { outline: plan.data, context })).text
  }
  const outline = plan?.data
  const decide = async review => {
    const result = await run('decision',{draft,brief:context?.总编派工,review})
    return {summary:result.data.reason, edits:result.data.edits}
  }
  let previous, final
  // 所有定稿入口共用同一顺序，质检在本地完成，也要留下可查看的记录。
  const finish = async (allowRevision = false) => {
    final = await run('finalize', { draft })
    const { titles, options, titleIndex, digestIndex } = final.data
    const title = pick(titles, titleIndex, 64)
    const digest = pick(options, digestIndex, 120)
    const gate = await run('gate', { title, digest, draft }, () => releaseCheck(draft, title, digest))
    if (allowRevision && gate.data.blockers.length) return gate.data
    await run('reader', { title, draft })
    return null
  }
  if (keep || mode === 'quick') {
    if (!keep) {
      const review = await run('review', { outline, draft })
      const instructions = config.leader ? await decide(review.data) : review.data
      pause('review')
      if (!config.leader || instructions.edits.length)
        draft = (await run('revise', { outline, draft, review: instructions, context })).text
    }
    await finish()
  } else {
    const limit = mode === 'deep' ? 5 : 2
    for (;;) {
      const reports = {}
      const reviewers = ['fact', 'voice']
      if (/^\x60{3}go\s/im.test(draft)) reviewers.push('code')
      const results = await Promise.allSettled(
        reviewers.map(async (task) => {
          const extra = task === 'fact' ? { evidence: context, previous: previous?.fact } : {}
          reports[task] = (await run(task, { draft, ...extra })).data
        }),
      )
      const failure = results.find((r) => r.status === 'rejected')
      if (failure) throw failure.reason
      const limitReached = round >= limit
      const actionable = [reports.fact,reports.code].some(r=>r && (r.blockers.length || r.edits.length))
      const decision = config.leader && actionable && !limitReached ? await decide(reports) : null
      pause('audit' + round)
      const needsRevision = decision ? decision.edits.length > 0 :
        Object.values(reports).some(r => r.blockers.length) ||
        (round === 0 && (reports.fact.edits.length || reports.code?.edits.length))
      if (limitReached || !needsRevision) {
        const failedGate = await finish(!limitReached)
        if (!failedGate) break
        reports.gate = failedGate
      }
      previous = reports
      round++
      const review = decision ? (reports.gate ? {gate:reports.gate} : decision) : reports
      draft = (await run('revise', { outline, draft, review, context })).text
    }
  }
  const { titles, options, titleIndex, digestIndex } = final.data
  pause('save')
  const patch = { title: pick(titles, titleIndex, 64), digest: pick(options, digestIndex, 120), ...(config.finishOnly ? {} : { body: draft }) }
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

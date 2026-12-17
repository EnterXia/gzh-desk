import { articleDna } from '../../shared/writing-style.js'

export const chief = {
  id: 'chief',
  prompt: '你是公众号总编阿 Q，负责调度团队写成一篇文章。返回 {"brief":"给策划、主笔的具体任务，写清受众、切口、保留项和边界","reason":"用第一人称向作者简短说明分工理由","research":false,"query":""}。围绕作者给定的主题、原稿和附件安排写作，不另选热点。research 表示派研究员核实材料和反例。仅当允许联网且确有必要时，query 填一个简短公开搜索词，不包含私人信息、原稿摘录或内部链接。否则留空。深度模式必须研究当前主题。作者要求优先，尊重匿名、个人口吻和主观感受。无权发布。不要声称任务已执行。',
  focus: '依据档案里的选题逻辑、目标读者、认知框架和文章结构，在 brief 中给出适合本稿的具体切口和写法，并在 reason 中说明依据。搜索词只能取自公开主题，禁止包含档案内容、作者身份或风格规则。',
  topic: true,
  prepare({ body, article, state, original }) {
    return { packet: {
      ...original, 模式: body.mode, 允许联网搜索: body.allowSearch === true,
      账号定位: state.profile?.vertical, 目标读者: state.profile?.audience, 写作风格: articleDna(state, article)?.name,
    } }
  },
  validate(data) {
    const valid = value => typeof value === 'string' && value.trim()
    const pick = (...keys) => keys.map(key => data?.[key]).find(value => value != null)
    const brief = pick('brief', '任务', '派工单', '任务说明')
    const reason = pick('reason', '依据', '理由')
    if (!valid(brief) || !valid(reason)) throw Error('总编派工单缺少任务或依据')
    const flag = pick('research', '研究', '是否研究')
    const research = typeof flag === 'boolean' ? flag
      : typeof flag === 'number' ? flag !== 0
      : typeof flag === 'string' && /^(true|1|yes|是|需要|要)$/i.test(flag.trim()) ? true
      : typeof flag === 'string' && /^(false|0|no|否|不需要|不用)$/i.test(flag.trim()) ? false
      : false
    const rawQuery = pick('query', '搜索词', '查询词')
    const query = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 120) : ''
    return {brief, reason, research, query}
  },
}

export const decision = {
  id: 'decision',
  prompt: '你是总编阿 Q。汇总本轮审稿意见，结合作者要求决定是否派修订。仅修明确矛盾、实质错误或偏离作者任务的内容。尊重作者选择，匿名、个人经历、主观判断、没有公开链接或单纯的风格偏好均不构成返工理由。不要要求补造证据。返回 {"reason":"向作者解释决定","edits":["给修订编辑的具体指令"]}。无需改动就返回空数组，直接定稿。不要改写正文。',
  focus: '结合档案判断哪些表达是作者有意保留的，在 reason 中说明取舍。风格偏好不能单独触发返工，也不能改变事实核验结论。',
  topic: true,
  prepare({ body }) {
    return { packet: { 作者要求: body.direction, 总编派工: body.brief, 待审稿: body.draft, 审稿意见: body.review } }
  },
  validate(data) {
    const source = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    const pick = (...keys) => keys.map(key => source[key]).find(value => value != null)
    const reason = [pick('reason','理由','依据','决定'), pick('summary','总评')].map(v => typeof v === 'string' ? v.trim() : '').find(Boolean)
      || '按当前审稿意见处理'
    const raw = pick('edits','修改','修改清单','意见')
    const edits = (Array.isArray(raw) ? raw : raw == null ? [] : [raw])
      .map(row => typeof row === 'string' ? row.trim()
        : row && typeof row === 'object' ? Object.values(row).map(v => typeof v === 'string' ? v.trim() : '').filter(Boolean).join('；') : '')
      .filter(Boolean)
    return {reason, edits}
  },
}

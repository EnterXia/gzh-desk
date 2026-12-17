// 仅包含前后端共同使用的元数据。附件权限默认关闭，提示词和执行代码留在服务端。
export const roleCatalog = {
  web: {
    name: '网络搜索', description: '按总编给出的公开关键词检索资料',
    skill: ['search', '联网检索'],
    independent: '按公开关键词检索资料。',
  },
  hunter: {
    name: '选题（历史记录）', description: '旧版选题交稿',
  },
  research: {
    name: '研究员', description: '整理证据、反例和资料缺口',
    skill: ['book', '整理证据'],
    independent: '只按原题和材料查找证据、反例和资料缺口。',
    attachments: true,
  },
  outline: {
    name: '写作方案', description: '确定方向、核心判断、暂定标题、摘要和章节结构',
    skill: ['layers', '写作方案'],
    attachments: true,
  },
  draft: {
    name: '主笔', description: '根据风格档案完成初稿',
    skill: ['write', '撰写初稿'],
    attachments: true,
  },
  review: {
    name: '审稿', description: '检查论据、行文和材料缺口',
    skill: ['book', '通读审稿'],
    attachments: true,
  },
  fact: {
    name: '事实顾问', description: '独立提示成稿中的事实风险，由作者决定是否采纳',
    skill: ['search', '事实提示'],
    independent: '依据原稿和证据核对事实。',
    attachments: true, advisory: true,
  },
  voice: {
    name: '风格', description: '校验语气、节奏和结构，优先对照所选风格档案',
    skill: ['dna', '校验风格'],
    attachments: true, advisory: true,
  },
  code: {
    name: '技术', description: '静态审读 Go 示例与文中结论',
    skill: ['settings', '静态审读'],
    independent: '独立核对代码与正文结论。',
  },
  revise: {
    name: '修订', description: '依据退回意见修改，交回复审',
    skill: ['edit', '修改正文'],
    attachments: true,
  },
  finalize: {
    name: '标题', description: '选择标题和摘要组合',
    skill: ['heading', '标题与摘要'],
  },
  gate: {
    name: '质检', description: '检查格式、内部用语及发布要求',
    skill: ['check', '格式检查'],
    independent: '本地检查标题、摘要和正文格式。',
  },
  reader: {
    name: '读者', description: '只读标题和正文，提供独立阅读意见',
    skill: ['eye', '独立盲审'],
    independent: '只看标题和正文，模拟普通读者。',
    advisory: true,
  },
  chief: {
    name: '总编', description: '安排写作任务',
    attachments: true,
  },
  decision: {
    name: '总编决策', description: '汇总审稿意见',
    attachments: true,
  },
}

const entries = Object.entries(roleCatalog)
export const roles = Object.fromEntries(entries.map(([id, role]) => [id, [role.name, role.description]]))
export const skills = Object.fromEntries(entries.filter(([, role]) => role.skill).map(([id, role]) => [id, role.skill]))
export const finalSteps = ['finalize', 'gate', 'reader']

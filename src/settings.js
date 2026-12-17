// 设置与业务状态分开存：清空工作台数据不应该把模型选择一起清掉。
import { feedbackEntry } from './modules/topics/personalize.js'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pluginHome, writeFileAtomic, stamp } from './store.js'
import { normalizeDirection, DEFAULT_DIRECTION } from './directions.js'
import { SOURCES_DEFAULTS, normalizeSources } from './sources.js'

/**
 * 一处功能、一个模型：写作、风格蒸馏、热点选题、配图分析各自独立选模型。
 * provider/model 留空表示跟随 DSH 当前的默认模型，行为和以前一致。
 */
export const MODEL_ROLES = [
  { id: 'writing', label: '写作与改写', hint: '大纲、正文、续写、润色、标题、摘要，以及写作台的对话' },
  { id: 'dna', label: '蒸馏实验室', hint: '读稿、六层提炼，把历史文章压成一份风格档案' },
  { id: 'topics', label: '热点与选题', hint: '联网检索热点，归纳成能写的选题候选' },
  { id: 'images', label: '配图分析', hint: '看图判断配图风格和封面尺寸（需要支持图片的模型）' },
]

export const MODEL_ROLE_IDS = MODEL_ROLES.map(role => role.id)

export const DISCOVERY_DEFAULTS = {
  /** 后台自动跑一轮的节奏：daily 每天一轮（跨天就跑），interval 按 hours 小时。 */
  mode: 'daily',
  /** 工作台开着的时候要不要在后台自动跑。关掉也不影响打开选题页时扫一轮。 */
  auto: false,
  hours: 6,
  /** 每轮要几条候选。 */
  count: 6,
  /** 热点方向：综合 / AI / 生活 / 养生…… 决定检索词，也决定选题页默认停在哪个标签。 */
  direction: DEFAULT_DIRECTION,
  /** 允许调用宿主提供的联网检索；关闭后仍读取已启用的直连源。 */
  useWeb: true,
  supplementWeb: false,
  sampleHourly: false,
  /** 自定义方向（direction = custom）用的关注词，逗号或换行分隔。 */
  keywords: '',
  /** 热点源：勾哪些内置榜、自己加了哪些，以及一轮最多交给模型多少条。 */
  sources: SOURCES_DEFAULTS,
}

export const DISCOVERY_MODES = ['daily', 'interval']

const emptyModel = () => ({ provider: '', model: '', reasoningEffort: '' })

export const SETTINGS_DEFAULTS = {
  models: {
    writing: emptyModel(),
    dna: emptyModel(),
    topics: emptyModel(),
    images: { ...emptyModel(), size: '1536x864' },
  },
  discovery: { ...DISCOVERY_DEFAULTS },
  exportDir: '',
  updatedAt: '',
}

function modelBase(role) {
  return role === 'images' ? { ...emptyModel(), size: '1536x864' } : emptyModel()
}

function cleanModel(role, raw, fallback) {
  const base = { ...modelBase(role), ...(fallback && typeof fallback === 'object' ? fallback : {}) }
  const next = { ...base }
  if (typeof raw?.provider === 'string') next.provider = raw.provider
  if (typeof raw?.model === 'string') next.model = raw.model
  if (typeof raw?.reasoningEffort === 'string') next.reasoningEffort = raw.reasoningEffort
  if (role === 'images' && typeof raw?.size === 'string' && raw.size) next.size = raw.size
  return next
}

/** 只认已知用途；未知键丢掉，缺的补默认。 */
export function normalizeModels(input, current) {
  const source = input && typeof input === 'object' ? input : {}
  const prev = current && typeof current === 'object' ? current : {}
  const models = {}
  for (const role of MODEL_ROLE_IDS) {
    models[role] = cleanModel(role, source[role], prev[role])
  }
  return models
}

/** 老版本只有 assistant / images 两个位置：迁移成写作 + 风格档案 + 热点，配图沿用原设置。 */
export function migrateLegacy(loaded) {
  const assistant = loaded?.assistant && typeof loaded.assistant === 'object' ? loaded.assistant : null
  const images = loaded?.images && typeof loaded.images === 'object' ? loaded.images : null
  const models = {}
  if (assistant?.provider && assistant?.model) {
    models.writing = { ...assistant }
    models.dna = { ...assistant }
    models.topics = { ...assistant }
  }
  if (images) models.images = { ...images }
  return models
}

function clampHours(value) {
  const hours = Number(value)
  if (!Number.isFinite(hours)) return DISCOVERY_DEFAULTS.hours
  return Math.min(168, Math.max(1, Math.round(hours)))
}

function clampCount(value) {
  const count = Number(value)
  if (!Number.isFinite(count)) return DISCOVERY_DEFAULTS.count
  return Math.min(10, Math.max(3, Math.round(count)))
}

export function normalizeDiscovery(input, current) {
  const source = input && typeof input === 'object' ? input : {}
  const prev = current && typeof current === 'object' ? current : {}
  /* 方向只认表里的 id；填了不认识的值就退回综合，不让旧配置把页面卡在一个不存在的位置。 */
  const direction = source.direction === undefined
    ? normalizeDirection(prev.direction)
    : normalizeDirection(source.direction)
  return {
    mode: DISCOVERY_MODES.includes(source.mode)
      ? source.mode
      : (DISCOVERY_MODES.includes(prev.mode) ? prev.mode : DISCOVERY_DEFAULTS.mode),
    auto: typeof source.auto === 'boolean' ? source.auto : prev.auto ?? DISCOVERY_DEFAULTS.auto,
    hours: source.hours === undefined ? clampHours(prev.hours ?? DISCOVERY_DEFAULTS.hours) : clampHours(source.hours),
    count: source.count === undefined ? clampCount(prev.count ?? DISCOVERY_DEFAULTS.count) : clampCount(source.count),
    direction,
    sampleHourly: typeof source.sampleHourly === 'boolean' ? source.sampleHourly : prev.sampleHourly ?? false,
    supplementWeb: typeof source.supplementWeb === 'boolean' ? source.supplementWeb : prev.supplementWeb ?? false,
    useWeb: typeof source.useWeb === 'boolean' ? source.useWeb : prev.useWeb ?? DISCOVERY_DEFAULTS.useWeb,
    keywords: typeof source.keywords === 'string' ? source.keywords.slice(0, 400) : prev.keywords ?? DISCOVERY_DEFAULTS.keywords,
    sources: normalizeSources(source.sources ?? prev.sources, prev.sources),
  }
}

function merge(base, patch) {
  const legacy = migrateLegacy(patch)
  const incomingModels = { ...legacy, ...(patch?.models ?? {}) }
  return {
    feedback: base.feedback ?? [],
    models: normalizeModels(incomingModels, base.models),
    discovery: normalizeDiscovery(patch?.discovery, base.discovery),
    exportDir: typeof patch?.exportDir === 'string' ? patch.exportDir : base.exportDir,
    updatedAt: stamp(),
  }
}

export class Settings {
  constructor(file = join(pluginHome(), 'settings.json')) {
    this.file = file
    this.value = null
    this.chain = Promise.resolve()
  }

  async get() {
    if (this.value) return this.value
    let loaded = null
    try {
      loaded = JSON.parse(await readFile(this.file, 'utf8'))
    } catch {}
    this.value = merge(SETTINGS_DEFAULTS, loaded ?? {})
    if (Array.isArray(loaded?.feedback)) this.value.feedback = loaded.feedback.map(feedbackEntry).filter(Boolean).slice(0,100)
    return this.value
  }

  async save(patch, feedback=null) {
    const task = this.chain.then(async () => {
      const current = await this.get()
      const next = merge(current, patch)
      if (feedback) {
        const rest=current.feedback.filter(f=>f.title!==feedback.title || f.dnaId!==feedback.dnaId)
        next.feedback=feedback.action==='clear' ? rest : [feedback,...rest].slice(0,100)
      }
      await writeFileAtomic(this.file, JSON.stringify(next, null, 2) + '\n')
      this.value = next
      return next
    })
    this.chain = task.catch(() => {})
    return task
  }
}

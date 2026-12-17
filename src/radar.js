// 热点发现的调度器：手动扫一轮、按天自动扫一轮，每个方向各存一份最新候选。
// 候选只存在内存里——它是「这一轮看到什么」，不是需要长期保存的业务数据。
import { resolveSources } from './sources.js'
import { modelInfo } from './ai.js'
import { discoverTopics } from './topics.js'
import { DIRECTION_IDS, normalizeDirection } from './directions.js'
import { DISCOVERY_DEFAULTS } from './settings.js'

const TICK_MS = 60_000
const KEEP_TOPICS = 10

const sameLocalDay = (a, b) => {
  const left = new Date(a)
  const right = new Date(b)
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

/**
 * 到点没有？
 * daily：换了一天就跑一次（选题页的默认节奏，也是最省钱的）。
 * interval：老规则，按 hours 小时算，1 小时到 7 天。
 */
export function shouldRun(discovery, lastAt, now = Date.now()) {
  if (!discovery?.auto) return false
  if (!lastAt) return true
  const last = new Date(lastAt).getTime()
  if (!Number.isFinite(last)) return true
  if ((discovery?.mode ?? DISCOVERY_DEFAULTS.mode) !== 'interval') return !sameLocalDay(last, now)
  const hours = Math.min(168, Math.max(1, Number(discovery?.hours) || 6))
  return now - last >= hours * 3_600_000
}

function emptyState(direction) {
  return {
    direction,
    running: false,
    phase: null,
    lastAt: null,
    ok: null,
    error: null,
    topics: [],
    model: null,
    web: null,
    queries: [],
    sourceCount: null,
    dropped: 0,
    /** 这一轮抓到/没抓到哪些热榜；null 表示还没扫过。 */
    hotlist: null,
    source: null,
  }
}

export class Radar {
  constructor({ ctx, store, settings, fetchText, collector }) {
    this.ctx = ctx
    this.store = store
    this.settings = settings
    /** 热榜抓取器；测试里换成不出网的桩，生产就让它去抓。 */
    this.fetchText = fetchText
    this.collector = collector
    /** 方向 -> 状态。每个方向各扫各的，切回来还能看到今天扫过的结果。 */
    this.states = new Map()
    this.inflight = new Map()
    this.timer = null
  }

  stateOf(direction) {
    const id = normalizeDirection(direction)
    if (!this.states.has(id)) this.states.set(id, emptyState(id))
    return this.states.get(id)
  }

  snapshot(direction = 'general') {
    const state = this.stateOf(direction)
    return { ...state, topics: state.topics, generatedAt: state.lastAt }
  }

  /** 所有方向最近一轮的概况：页面上那排标签靠它显示哪些方向今天已经扫过。 */
  overview() {
    return DIRECTION_IDS.map(id => {
      const state = this.states.get(id)
      return state
        ? { direction: id, lastAt: state.lastAt, ok: state.ok, running: state.running, count: state.topics.length }
        : { direction: id, lastAt: null, ok: null, running: false, count: 0 }
    })
  }

  /**
   * 扫一轮。同一方向只有参数一致时复用，其他请求排队；
   * 不同方向互不影响，可以各扫各的。
   */
  async run({ count, direction, keywords, source = 'manual' } = {}) {
    const settings = await this.settings.get()
    const id = normalizeDirection(direction ?? settings.discovery?.direction)
    const state = await this.store.read()
    const dnaId = state.activeDnaId || state.dnAs?.[0]?.id || ''
    const signature = JSON.stringify([dnaId, settings.feedback, settings.discovery, keywords ?? settings.discovery?.keywords, count ?? settings.discovery?.count])
    while (this.inflight.has(id)) {
      const running = this.inflight.get(id)
      if (running.signature === signature) return running.task
      await running.task.catch(() => {})
    }
    const before = this.stateOf(id)
    this.states.set(id, { ...before, activity:[], dnaId, direction: id, running: true, phase: 'sources', error: null })
    const task = (async () => {
      try {
        const result = await discoverTopics(this.ctx, {
          state, feedback:settings.feedback,
          discovery: { ...(settings.discovery ?? {}), direction: id, useWeb:!!(settings.discovery?.useWeb && settings.discovery?.supplementWeb), intelligence:true, ...(keywords === undefined ? {} : { keywords }) },
          count: Math.min(KEEP_TOPICS, Math.max(1, Number(count) || Number(settings.discovery?.count) || 6)),
          signal: AbortSignal.timeout(480_000),
          fetchText: this.fetchText, collector:this.collector,
          onPhase: patch => {
            const current = this.stateOf(id)
            this.states.set(id, {
              ...current,
              activity:patch.activity ?? current.activity,
              phase: patch.phase ?? current.phase,
              queries: patch.queries ?? current.queries,
              sourceCount: patch.web?.sources ?? current.sourceCount,
              hotlist: patch.hotlist ? { ...current.hotlist, ...patch.hotlist } : current.hotlist,
            })
          },
        })
        this.states.set(id, {
          direction: id,
          running: false,
          phase: null,
          lastAt: result.generatedAt, dnaId,
          ok: true,
          error: null,
          topics: result.topics.slice(0, KEEP_TOPICS),
          model: result.model,
          web: result.web,
          queries: result.queries,
          sourceCount: result.web?.used ? result.web.sources.length : 0,
          dropped: result.dropped,
          partial: result.partial,
          activity: result.activity, professional:result.professional,
          hotlist: result.hotlist ?? null,
          source,
        })
        return this.snapshot(id)
      } catch (error) {
        this.states.set(id, {
          ...this.stateOf(id),
          direction: id,
          running: false,
          phase: null,
          lastAt: new Date().toISOString(),
          ok: false,
          error: error.message,
          topics: [],
          source,
        })
        throw error
      } finally {
        this.inflight.delete(id)
      }
    })()
    this.inflight.set(id, {signature,task})
    return task
  }

  /** 定时器只负责「到点没到点」，真正的判断在 shouldRun 里，方便测试。 */
  async tick(now = Date.now()) {
    const settings = await this.settings.get()
    if (this.collector && settings.discovery?.sampleHourly && (this.lastSample == null || now-this.lastSample >= 3600000)) {
      this.lastSample = now
      await this.collector.sample(resolveSources(settings.discovery.sources))
    }
    if (this.inflight.size) return null
    const direction = normalizeDirection(settings.discovery?.direction)
    if (!shouldRun(settings.discovery, this.stateOf(direction).lastAt, now)) return null
    if (!modelInfo(this.ctx, 'topics')) return null
    return this.run({ direction, source: 'auto' }).catch(() => null)
  }

  async sync() {
    const settings = await this.settings.get()
    if (!settings.discovery?.auto && !settings.discovery?.sampleHourly) {
      this.stop()
      return null
    }
    if (!this.timer) {
      this.timer = setInterval(() => { this.tick().catch(() => {}) }, TICK_MS)
      if (typeof this.timer.unref === 'function') this.timer.unref()
    }
    return this.timer
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}

// 热点发现的调度器：手动扫一轮、按天自动扫一轮，每个方向各存一份最新候选。
// 运行状态留在内存，成功结果由本地历史仓库保存。
import { authorOf, discoveryKey } from './modules/topics/recommendation-history.js'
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
  constructor({ ctx, store, settings, fetchText, collector, history }) {
    this.history=history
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

  async cachedResult(dnaId,signature,todayOnly=false) {
    // 历史不可读时仍允许生成。写入前仓库会重新读取原文件，避免覆盖损坏的记录。
    try {
      return await this.history?.find(dnaId,r=>r.signature===signature &&
        (!todayOnly || sameLocalDay(r.generatedAt,Date.now())))
    } catch { return undefined }
  }

  // 按作者与输入条件查找，避免同方向不同关键词共用上一轮结果。
  async latest(direction,keywords) {
    const settings=await this.settings.get()
    const state=await this.store.read()
    const dnaId=authorOf(state)
    const current=this.snapshot(direction)
    const words=(keywords??settings.discovery?.keywords??'').trim()
    const signature=discoveryKey(settings,state,direction,words,Number(settings.discovery?.count)||6)
    if(current.dnaId===dnaId && current.signature===signature) return current
    const saved=await this.cachedResult(dnaId,signature)
    return saved ? {...saved,cached:true} : emptyState(direction)
  }

  async removeRecord(id) {
    const dnaId=authorOf(await this.store.read())
    await this.history.remove(dnaId,id)
    for(const [direction,result] of this.states) {
      if(result.recordId===id && !result.running) this.states.delete(direction)
    }
  }

  async run({ count, direction, keywords, source = 'manual', force=false } = {}) {
    const settings = await this.settings.get()
    const id = normalizeDirection(direction ?? settings.discovery?.direction)
    const state = await this.store.read()
    const dnaId=authorOf(state)
    const words=(keywords??settings.discovery?.keywords??'').trim()
    const size=Math.min(KEEP_TOPICS,Math.max(1,Number(count)||Number(settings.discovery?.count)||6))
    const signature=discoveryKey(settings,state,id,words,size)
    if (!force && source==='manual' && this.history && !this.inflight.has(id)) {
      const hit=await this.cachedResult(dnaId,signature,true)
      if(hit) return {...hit,cached:true}
    }
    while (this.inflight.has(id)) {
      const running = this.inflight.get(id)
      if (running.signature === signature) return running.task
      await running.task.catch(() => {})
    }
    const before = emptyState(id)
    this.states.set(id, { ...before, activity:[], dnaId, signature, keywords:words, direction: id, running: true, phase: 'sources', error: null })
    const task = (async () => {
      try {
        const result = await discoverTopics(this.ctx, {
          state, feedback:settings.feedback,
          discovery: { ...(settings.discovery ?? {}), direction: id, useWeb:!!(settings.discovery?.useWeb && settings.discovery?.supplementWeb), intelligence:true, keywords:words },
          count:size,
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
          lastAt: result.generatedAt, dnaId, signature, keywords:words,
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
        if(this.history) {
          const current=this.stateOf(id)
          try { current.recordId=await this.history.save(this.snapshot(id)) }
          catch { current.saveWarning='本轮推荐未能写入本地历史，请检查磁盘和文件权限。' }
        }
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
    if (!settings.discovery?.auto) return null
    const previous=this.history ? await this.latest(direction) : this.stateOf(direction)
    if (!shouldRun(settings.discovery, previous.lastAt, now)) return null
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

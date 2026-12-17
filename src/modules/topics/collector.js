import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pluginHome, writeFileAtomic } from '../../store.js'
import { readRows, defaultFetchText, MAX_LIMIT } from '../../sources.js'
import { recentSamples, rankHistory, eventSignals } from './rank-history.js'
import { canonical, groupEvents } from './events.js'

const hour = 3600000
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,24)
const identity = row => hash(canonical(row.link) || row.title)
const ttl = spec => ({ baidu:5, toutiao:5, douyin:5, github:15, huggingface:15 }[spec.id]
  || (spec.transport === 'rss' || spec.transport === 'html' ? 30 : 10)) * 60000

// 同一小时保留最后一个样本。缺少窗口附近的历史时不推算增长。
function record(state, rows, at) {
  const history = (state.history || []).filter(s => s.at >= at-8*24*hour)
  const previous = new Map((state.rows || []).map(r => [identity(r),r]))
  const points = {}
  state.rows = rows.map(row => {
    const key = identity(row)
    const prior = previous.get(key)
    const earlier = prior || history.find(s => s.points[key])?.points[key]
    const firstSeen = earlier?.firstSeen ?? at
    const debut = earlier ? !!earlier.debut : state.success != null && at-state.success <= 24*hour
    points[key] = { firstSeen, debut, rank:row.rank, stars:row.stars }
    const growth = days => {
      if (!Number.isFinite(row.stars)) return null
      const target = at-days*24*hour
      const sample = history.findLast(s => s.at <= target && target-s.at <= 2*hour && Number.isFinite(s.points[key]?.stars))
      return sample ? row.stars-sample.points[key].stars : null
    }
    return { ...row, firstSeen, debut, rankChange:prior?.rank ? prior.rank-row.rank : null,
      ...(Number.isFinite(row.stars) && { day:growth(1), week:growth(7) }) }
  })
  // 额外保留当前小时的上一批，以便手动刷新后也能比较两次实测排名。
  state.previous = Math.floor(history.at(-1)?.at/hour) === Math.floor(at/hour) ? history.pop() : null
  state.history = [...history,{ at,points }]
}

export class Collector {
  constructor({ root=join(pluginHome(),'intelligence'), now=Date.now, fetchText=defaultFetchText }={}) {
    this.root = root
    this.now = now
    this.fetchText = fetchText
    this.cache = new Map()
  }

  entry(spec, query='') {
    const key = hash(JSON.stringify([spec,query]))
    if (this.cache.has(key)) return this.cache.get(key)
    if (this.cache.size >= 96) {
      for (const [id,entry] of this.cache) {
        if (!entry.loading && !entry.pending) { this.cache.delete(id); break }
      }
    }
    const file = query ? null : join(this.root,key+'.json')
    const entry = { file, state:{}, loading:true }
    entry.ready = file ? readFile(file,'utf8').then(raw => {
      const saved = JSON.parse(raw)
      if (saved.version === 1) entry.state = saved
    }).catch(error => {
      if (error.code !== 'ENOENT') entry.warning = '缓存读取失败，将重新采集'
    }) : Promise.resolve()
    entry.ready = entry.ready.finally(() => { entry.loading = false })
    this.cache.set(key,entry)
    return entry
  }

  async collect(spec,{ query='', force=false, timeoutMs=12000 }={}) {
    query = spec.searchable ? query.trim().slice(0,100) : ''
    const entry = this.entry(spec,query)
    await entry.ready
    const state = entry.state
    const cached = () => ({rows:state.rows, fetchedAt:new Date(state.success).toISOString(),
      expiresAt:state.success+ttl(spec), total:state.total, cached:true, stale:!!state.error || this.now()-state.success >= ttl(spec), error:state.error, warning:entry.warning })
    if (!force) {
      if (state.error && this.now()-state.attempt < 60000) {
        if (!state.rows) throw Error(state.error)
        return cached()
      }
      if (state.rows && this.now()-state.success < ttl(spec) && !state.error) return cached()
    }
    entry.pending ??= this.refresh(entry,spec,query,timeoutMs).finally(() => { entry.pending = null })
    if (!force && state.rows) {
      entry.pending.catch(() => {})
      return cached()
    }
    await entry.pending
    if (!state.rows) throw Error(state.error)
    return { ...cached(), cached:!!state.error }
  }

  async refresh(entry,spec,query,timeoutMs) {
    const state = entry.state
    const start = this.now()
    try {
      const rows = await readRows(spec,this.fetchText,undefined,timeoutMs,query)
      if (!rows.length && !query) throw Error('未读到有效条目，请检查来源格式')
      const at = this.now()
      state.total = rows.length
      if (query) state.rows = rows.slice(0,MAX_LIMIT)
      else record(state,rows.slice(0,MAX_LIMIT),at)
      Object.assign(state,{success:at, failures:0, error:null})
    } catch (error) {
      state.failures = (state.failures || 0)+1
      state.error = String(error.message || '采集失败').slice(0,200)
    }
    state.attempt = this.now()
    state.ms = state.attempt-start
    if (entry.file) {
      try {
        await writeFileAtomic(entry.file,JSON.stringify({version:1,...state}))
        entry.warning = null
      } catch { entry.warning = '本次采集记录未能保存到磁盘' }
    }
  }

  async sample(specs) {
    await Promise.allSettled(specs.map(spec => this.collect(spec,{force:true})))
  }

  async status(specs) {
    const entries = specs.map(spec => this.entry(spec))
    await Promise.all(entries.map(entry => entry.ready))
    const now = this.now()
    const health = specs.map((spec,index) => {
      const entry = entries[index]
      const {success,attempt,ms,error,failures=0,rows:items=[]} = entry.state
      const stale = !!error || !items.length || now-success >= ttl(spec)
      return { id:spec.id,name:spec.name,success,attempt,ms,error,failures,stale,
        count:items.length,ttlMinutes:ttl(spec)/60000,warning:entry.warning,refreshing:!!entry.pending,
        top:items.slice(0,3).map(item=>item.title) }
    })
    return {health,entries,now}
  }

  async dashboard(specs, force=false) {
    if (force) await this.sample(specs)
    const {health,entries,now} = await this.status(specs)
    const rows = []
    for (const [index,source] of health.entries()) {
      const state = entries[index].state
      const samples = recentSamples(state,now)
      // 时间轴在同一来源内共享，避免每条记录重复发送时间戳。
      source.times = samples.map(s=>s.at)
      for (const row of state.rows ?? []) {
        const history = rankHistory(samples,identity(row),row,now,!!source.error)
        rows.push({...row,...history,sourceId:source.id,sourceName:source.name,stale:source.stale})
      }
    }
    const events = groupEvents(rows).map(event=>eventSignals(event,now))
    return specs.length ? {health,events,asOf:now} : {health,events}
  }
}

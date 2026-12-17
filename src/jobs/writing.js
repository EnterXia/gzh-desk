import { randomUUID, createHash } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { beginSession, applyEvent } from '../../shared/workflows/checkpoints.js'
import { compose } from '../../shared/workflows/writing.js'
import { pluginHome, writeFileAtomic } from '../store.js'
import { fail } from '../errors.js'

// 同一篇稿件只能有一个执行者。页面只观察任务，不持有模型请求的生命周期。
export class WritingJobs {
  constructor(repository, request, root = join(pluginHome(), 'writing-jobs')) {
    this.repository = repository
    this.request = request
    this.root = root
    this.active = new Map()
    this.unsaved = new Map()
  }

  file(id) {
    return join(this.root, createHash('sha256').update(id).digest('hex') + '.json')
  }

  async status(id, cursor) {
    const job = this.active.get(id)
    if (job) return this.snapshot(job, cursor)
    if (this.unsaved.has(id)) return this.unsaved.get(id)
    try {
      const saved = JSON.parse(await readFile(this.file(id), 'utf8'))
      if (saved.active) {
        saved.active = false
        if (saved.session.phase !== 'done') saved.session.phase = 'stopped'
        else if (saved.session.steps.fact && !saved.session.steps.fact.ended) {
          saved.session.steps.fact.failure = '宿主已停止，成稿不受影响'
        }
      }
      return saved
    } catch (error) {
      if (error.code === 'ENOENT') return { active: false }
      throw error
    }
  }

  snapshot(job, cursor) {
    const token = job.runId + ':' + job.sequence
    return { active: true, cursor: token, runId: job.runId, warning: job.storageError,
      ...(cursor === token ? {} : { session: job.session, pending: job.pending }) }
  }

  async start({ id, pending, base, keepBody }) {
    if (typeof id !== 'string' || !id || base?.schema !== 1 || typeof base.revision !== 'string' || !base.steps || !Array.isArray(base.approved)) {
      throw fail(400, '写作任务参数不完整')
    }
    if (base.runId && !base.finishOnly) {
      const previous = await this.status(id)
      if (previous.active || previous.runId !== base.runId) throw fail(409, '协作记录已变化，请重新打开稿件')
      base = previous.session
    }
    const article = await this.repository.article(id, pending, base.revision)
    if (this.active.has(id)) throw fail(409, '这篇文章已有协作任务')
    const job = { id, pending, runId: randomUUID(), controller: new AbortController(),
      sequence: 0, session: beginSession(base, keepBody), writes: Promise.resolve() }
    job.session.runId = job.runId
    this.active.set(id, job)
    try {
      await this.persist(job)
    } catch (error) {
      this.active.delete(id)
      throw error
    }
    this.unsaved.delete(id)
    job.finished = this.execute(job, article).finally(() => this.active.delete(id))
    return this.snapshot(job)
  }

  persist(job, active = true) {
    const snapshot = { ...this.snapshot(job), active }
    job.writes = job.writes.catch(() => {}).then(() => writeFileAtomic(this.file(job.id), JSON.stringify(snapshot)))
    return job.writes
  }

  async execute(job, article) {
    const { signal } = job.controller
    const base = job.session
    const change = patch => { job.session = { ...job.session, ...patch }; job.sequence++ }
    /** @type {(() => Promise<void>) | undefined} */
    let advise
    try {
      const ops = await compose(article, base.direction, payload => {
        signal.throwIfAborted()
        return this.request({ ...payload, pendingArticle: job.pending }, signal)
      }, event => {
        signal.throwIfAborted()
        job.session = applyEvent(job.session, event)
        job.sequence++
        if (event.ended) this.persist(job).catch(error => { job.storageError = error.message })
      }, {
        ...base, resume: base.steps, signal, afterSave: fn => { advise = fn },
      })
      signal.throwIfAborted()
      change({ phase: 'saving' })
      await this.repository.saveWriting(article, job.pending, base.revision, ops,
        base.finishOnly ? '补跑定稿' : '一键成文', signal)
      job.pending = undefined
      change({ phase: 'done' })
      if (advise && !signal.aborted) {
        await this.persist(job).catch(error => { job.storageError = error.message })
        await advise()
      }
    } catch (error) {
      if (job.session.phase === 'done' && job.session.steps.fact && !job.session.steps.fact.ended) {
        job.session = applyEvent(job.session, { task: 'fact', failure: '事实提示中断，成稿不受影响' })
        job.sequence++
      } else if (job.session.phase !== 'done') {
        if (signal.aborted) change({ phase: 'stopped' })
        else if (error.checkpoint) change({ phase: 'paused', checkpoint: error.checkpoint })
        else change({ phase: 'error', error: error.message })
      }
    } finally {
      try {
        await this.persist(job, false)
      } catch (error) {
        // 终态写盘失败时仍允许页面取回成稿和检查点。
        this.unsaved.set(job.id, { ...this.snapshot(job), active: false, warning: error.message })
      }
    }
  }

  stop(id, runId) {
    const job = this.active.get(id)
    if (job && job.runId === runId && job.session.phase === 'running') job.controller.abort()
  }

  async remove(id) {
    const job = this.active.get(id)
    job?.controller.abort()
    await job?.finished
    this.unsaved.delete(id)
    await unlink(this.file(id)).catch(error => { if (error.code !== 'ENOENT') throw error })
  }

  dispose() {
    for (const job of this.active.values()) job.controller.abort()
  }
}

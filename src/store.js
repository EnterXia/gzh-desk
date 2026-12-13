// 单一状态文件 + 本地撤销栈。页面刷新、插件重载、DSH 重启都不会把工作台清空；
// 所有写操作都走 mutate()，因此撤销、版本迁移和原子落盘只有一处实现。
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { buildSeed, migrateState } from './seed.js'

export const UNDO_LIMIT = 30

export function dshHome() {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

export function pluginHome() {
  return join(dshHome(), 'gzh-desk')
}

export function corpusRoot(dnaId) {
  return join(pluginHome(), 'corpus', dnaId)
}

export function assetsRoot() {
  return join(pluginHome(), 'assets')
}

export function exportsRoot() {
  return join(pluginHome(), 'exports')
}

export async function ensureDir(path) {
  await mkdir(path, { recursive: true })
  return path
}

export function writeFileAtomic(file, data) {
  return (async () => {
    const path = String(file)
    await mkdir(dirname(path), { recursive: true })
    const temp = `${path}.tmp-${process.pid}-${Date.now()}`
    await writeFile(temp, data)
    await rename(temp, path)
  })()
}

export function stamp() {
  return new Date().toISOString()
}

export class Store {
  constructor(file = join(pluginHome(), 'state.json')) {
    this.file = file
    this.value = null
    this.chain = Promise.resolve()
    this.mtime = 0
    this.undoStack = []
    this.redoStack = []
  }

  async load() {
    let text
    try {
      text = await readFile(this.file, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      this.value = buildSeed()
      await this.save()
      return
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      // A truncated/corrupted state file should not brick the workbench. Keep a
      // copy for the user, then continue with a usable state.
      const backup = `${this.file}.corrupt-${Date.now()}`
      try { await writeFile(backup, text) } catch {}
      parsed = null
    }
    this.value = parsed ? migrateState(parsed) : buildSeed()
    try {
      const info = await stat(this.file)
      this.mtime = info.mtimeMs
    } catch {}
  }

  /** The UI's busy flag is instant, so a mutation made from two tabs should still be serialized. */
  async read() {
    await this.chain.catch(() => {})
    await this.refresh()
    return this.value
  }

  async refresh() {
    if (!this.value) await this.load()
    let info
    try {
      info = await stat(this.file)
    } catch {
      return
    }
    if (info.mtimeMs > this.mtime + 1) {
      try {
        const parsed = JSON.parse(await readFile(this.file, 'utf8'))
        this.value = migrateState(parsed)
        this.mtime = info.mtimeMs
      } catch {}
    }
  }

  async save() {
    await writeFileAtomic(this.file, JSON.stringify(this.value))
    try {
      const info = await stat(this.file)
      this.mtime = info.mtimeMs
    } catch {}
  }

  /**
   * mutate(label, fn): fn receives a deep clone of the state and may mutate it
   * freely. It can return a receipt (e.g. the created article). If it throws,
   * nothing is written. Undo is shallow in time but complete in content: one
   * entry per user action.
   */
  async mutate(label, fn, options = {}) {
    const task = this.chain.then(async () => {
      await this.refresh()
      const before = JSON.stringify(this.value)
      const working = structuredClone(this.value)
      const receipt = await fn(working)
      working.version = 1
      working.updatedAt = stamp()
      if (options.touch !== false) {
        // no-op: kept for readability at call sites
      }
      this.value = working
      await this.save()
      if (options.undoable !== false) {
        this.undoStack.push({ label, before, after: JSON.stringify(working) })
        if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift()
        this.redoStack.length = 0
      }
      return receipt ?? null
    })
    this.chain = task.catch(() => {})
    return task
  }

  /** Local history, not collaborative undo: it only spans this plugin session. */
  async undo() {
    const task = this.chain.then(async () => {
      await this.refresh()
      const entry = this.undoStack.pop()
      if (!entry) return null
      this.value = migrateState(JSON.parse(entry.before))
      await this.save()
      this.redoStack.push(entry)
      return { undone: entry.label, value: this.value, history: this.history() }
    })
    this.chain = task.catch(() => {})
    return task
  }

  async redo() {
    const task = this.chain.then(async () => {
      await this.refresh()
      const entry = this.redoStack.pop()
      if (!entry) return null
      this.value = migrateState(JSON.parse(entry.after))
      await this.save()
      this.undoStack.push(entry)
      return { redone: entry.label, value: this.value, history: this.history() }
    })
    this.chain = task.catch(() => {})
    return task
  }

  history() {
    return {
      undo: this.undoStack.map(entry => entry.label),
      redo: this.redoStack.map(entry => entry.label),
    }
  }
}

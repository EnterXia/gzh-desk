// 单一状态文件 + 本地撤销栈。页面刷新、插件重载、DSH 重启都不会把工作台清空；
// 所有写操作都走 mutate()，因此撤销、版本迁移和原子落盘只有一处实现。
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { changesBetween, applyChanges } from './history.js'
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
      await this.save(buildSeed())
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
        this.undoStack.length = this.redoStack.length = 0
        this.mtime = info.mtimeMs
      } catch {}
    }
  }

  async save(next = this.value) {
    await writeFileAtomic(this.file, JSON.stringify(next))
    this.value = next
    try {
      const info = await stat(this.file)
      this.mtime = info.mtimeMs
    } catch {}
  }

  enqueue(action) {
    const task = this.chain.then(async () => {
      await this.refresh()
      return action()
    })
    this.chain = task.catch(() => {})
    return task
  }

  mutate(label, fn, options = {}) {
    return this.enqueue(async () => {
      const working = structuredClone(this.value)
      const receipt = await fn(working)
      working.version = 1
      working.updatedAt = stamp()
      const changes = options.undoable === false ? null : changesBetween(this.value, working)
      await this.save(working)
      if (changes) {
        this.undoStack.push({ label, changes })
        if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift()
        this.redoStack.length = 0
      }
      return receipt ?? null
    })
  }

  undo() {
    return this.restore(this.undoStack, this.redoStack, 'before', 'undone')
  }

  redo() {
    return this.restore(this.redoStack, this.undoStack, 'after', 'redone')
  }

  restore(source, destination, side, resultKey) {
    return this.enqueue(async () => {
      const entry = source.at(-1)
      if (!entry) return null
      await this.save(applyChanges(this.value, entry.changes, side))
      source.pop()
      destination.push(entry)
      return { [resultKey]: entry.label, value: this.value, history: this.history() }
    })
  }

  history() {
    return {
      undo: this.undoStack.map(entry => entry.label),
      redo: this.redoStack.map(entry => entry.label),
    }
  }
}

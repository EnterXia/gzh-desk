// 公众号工作台 host 半片：/gzh-desk/* 接口、文件服务、模型调用和 DNA 蒸馏。
import { createReadStream } from 'node:fs'
import { execFile } from 'node:child_process'
import { stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { callModel, configureModels, defaultSelection, extractJson, fallbackDigest, fallbackOutline, fallbackTitle, modelInfo, modelOverrides, modelStatusSnapshot, resetModelStatus, writingPrompts } from './ai.js'
import { exportArticle, exportDna, resolveExportDir, articleHtml } from './export.js'
import { applyOps, newId, opLabel } from './ops.js'
import { publicSettings, resolveAllRoles, resolveModelLabel } from './settings-public.js'
import { Settings } from './settings.js'
import { Radar } from './radar.js'
import { DIRECTIONS, normalizeDirection } from './directions.js'
import { SOURCE_PRESETS, directionTerms, fetchHotlist, normalizeSource, resolveSources } from './sources.js'
import { DnaRunner } from './dna-run.js'
import { ensureDir, pluginHome, Store } from './store.js'

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_JSON = 24_000_000
const MAX_UPLOAD = 12_000_000
const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2',
}
const UPLOAD_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }

function json(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function fail(status, message) {
  return Object.assign(new Error(message), { status })
}

async function readBuffer(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw fail(413, '内容太大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(req) {
  const raw = await readBuffer(req, MAX_JSON)
  if (!raw.length) return {}
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    throw fail(400, '请求不是有效的 JSON')
  }
}

/** 只把界面需要的数据发出去：分析明细和原文留在服务端。 */
function publicState(state) {
  const clone = structuredClone(state)
  for (const dna of clone.dnAs ?? []) {
    delete dna.analyses
    for (const source of dna.sources ?? []) delete source.text
  }
  return clone
}

/**
 * 每个用途各自的模型与最近一次调用结果。
 * 兼容字段（model/modelOk/modelError/modelAt）继续指写作，老前端不用改。
 */
function modelPayload(ctx) {
  const writing = modelInfo(ctx, 'writing')
  const writingStatus = modelStatusSnapshot(ctx).find(row => row.role === 'writing') ?? {}
  return {
    model: writing?.label ?? null,
    modelOk: writingStatus.ok ?? null,
    modelError: writingStatus.error ?? null,
    modelAt: writingStatus.at ?? null,
    roles: modelStatusSnapshot(ctx),
  }
}

async function sendFile(req, res, file) {
  const type = MIME[extname(file).toLowerCase()]
  if (!type) return json(res, 404, { error: '不支持的文件类型' })
  let info
  try {
    info = await stat(file)
  } catch {
    return json(res, 404, { error: '文件不存在' })
  }
  res.setHeader('content-type', type)
  res.setHeader('accept-ranges', 'bytes')
  res.setHeader('cache-control', 'private, max-age=3600')
  res.setHeader('x-content-type-options', 'nosniff')
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
    if (start >= info.size || start > end) {
      res.statusCode = 416
      res.setHeader('content-range', `bytes */${info.size}`)
      return res.end()
    }
    res.statusCode = 206
    res.setHeader('content-range', `bytes ${start}-${end}/${info.size}`)
    res.setHeader('content-length', end - start + 1)
    return createReadStream(file, { start, end }).pipe(res)
  }
  res.statusCode = 200
  res.setHeader('content-length', info.size)
  if (req.method === 'HEAD') return res.end()
  return createReadStream(file).pipe(res)
}

function imageSize(buffer) {
  if (buffer.length > 24 && buffer[0] === 0x89 && buffer[1] === 0x50) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue }
      const marker = buffer[offset + 1]
      const length = buffer.readUInt16BE(offset + 2)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) }
      }
      offset += 2 + length
    }
  }
  return { width: 0, height: 0 }
}

async function handleUpload(req, res) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  const ext = UPLOAD_EXT[type]
  if (!ext) return json(res, 415, { error: `不支持这种文件：${type || '未知'}` })
  const buffer = await readBuffer(req, MAX_UPLOAD)
  const dir = await ensureDir(join(pluginHome(), 'files'))
  const name = `${newId('f')}${ext}`
  await writeFile(join(dir, name), buffer)
  return json(res, 200, { src: `gzh-desk/files/${name}`, kind: 'image', ...imageSize(buffer) })
}

function reveal(path) {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
  execFile(command, [path], () => {})
}

function allowedExportPath(path, settings) {
  const target = resolve(path)
  const bases = [resolve(resolveExportDir(settings)), resolve(exportDirFallback())]
  return bases.some(base => target === base || target.startsWith(base + sep))
}

function exportDirFallback() {
  return join(pluginHome(), 'exports')
}

async function route(ctx, store, settings, dna, radar, req, res) {
  const url = new URL(req.url || '/', 'http://local')
  const path = url.pathname.replace(/^\/gzh-desk\/?/, '')
  const method = req.method || 'GET'

  if ((method === 'GET' || method === 'HEAD') && path.startsWith('files/')) {
    const name = path.slice('files/'.length)
    if (!/^[\w.-]+$/.test(name)) return json(res, 400, { error: '路径无效' })
    return sendFile(req, res, join(pluginHome(), 'files', name))
  }

  if (method === 'GET') {
    if (path === 'state') {
      const state = await store.read()
      return json(res, 200, {
        state: publicState(state),
        ...modelPayload(ctx),
        canUndo: stateCanUndo(store),
        history: store.history(),
        exportDir: resolveExportDir(await settings.get()),
      })
    }
    if (path === 'settings') {
      const saved = await settings.get()
      return json(res, 200, {
        ...publicSettings(saved),
        exportDir: saved.exportDir,
        exportDirResolved: resolveExportDir(saved),
        defaultExportDir: exportDirFallback(),
        effectiveModel: resolveModelLabel(ctx, saved),
        available: Boolean(ctx.get('llm')),
      })
    }
    if (path === 'models') {
      const llm = ctx.get('llm')
      const providers = llm ? await llm.listProviders() : []
      const settled = await Promise.allSettled(providers.map(async provider => ({
        provider: provider.id,
        name: provider.name,
        models: (await llm.listModels(provider.id)).map(model => ({ id: model.id, name: model.name || model.id })),
      })))
      return json(res, 200, {
        providers: settled.filter(row => row.status === 'fulfilled').map(row => row.value).filter(row => row.models.length),
        default: defaultSelection(ctx),
        current: modelInfo(ctx, 'writing'),
        overrides: modelOverrides(),
      })
    }
    if (path === 'dna/status') {
      const id = url.searchParams.get('id') || ''
      const state = await store.read()
      const target = state.dnAs.find(row => row.id === id)
      if (!target) return json(res, 404, { error: 'DNA 不存在' })
      return json(res, 200, { status: dna.status(id) ?? { id, status: target.status, ...(target.progress ?? {}), error: target.error } })
    }
    if (path === 'article/preview') {
      const id = url.searchParams.get('id') || ''
      const state = await store.read()
      const article = state.articles.find(row => row.id === id)
      if (!article) return json(res, 404, { error: '文章不存在' })
      return json(res, 200, { html: await articleHtml(article, state.profile) })
    }
    if (path === 'topics/latest') {
      const saved = await settings.get()
      const direction = normalizeDirection(url.searchParams.get('direction') || saved.discovery?.direction)
      return json(res, 200, { ...radar.snapshot(direction), directions: radar.overview() })
    }
    if (path === 'topics/sources') {
      const current = await settings.get()
      const saved = current.discovery?.sources ?? {}
      const active = resolveSources(saved)
      return json(res, 200, {
        presets: SOURCE_PRESETS.map(row => ({
          id: row.id,
          name: row.name,
          note: row.note ?? '',
          enabled: saved.enabled?.[row.id] ?? (row.enabled !== false),
        })),
        custom: saved.custom ?? [],
        limit: saved.limit,
        active: active.map(row => ({ id: row.id, name: row.name, custom: Boolean(row.custom) })),
      })
    }
    if (path === 'topics/directions') {
      return json(res, 200, { directions: DIRECTIONS, sources: radar.overview() })
    }
    if (path === 'topics/status') {
      const current = await settings.get()
      const info = modelInfo(ctx, 'topics')
      const web = ctx.get('web')
      let ready = false
      let error = null
      if (!current.discovery?.useWeb) {
        error = '设置里关掉了联网检索，只会用模型已有知识'
      } else if (!web || typeof web.search !== 'function') {
        error = '宿主没有提供联网检索（ctx.web）'
      } else {
        try {
          ready = typeof web.searchReady === 'function' ? Boolean(await web.searchReady(info?.provider)) : false
          if (!ready) error = '联网检索还没有配置服务商'
        } catch (failure) {
          error = failure.message || '联网检索不可用'
        }
      }
      const active = resolveSources(current.discovery?.sources)
      return json(res, 200, {
        ready,
        error,
        model: info ? `${info.provider} / ${info.model}` : null,
        discovery: current.discovery ?? {},
        directions: DIRECTIONS,
        sources: { count: active.length, names: active.map(row => row.name) },
      })
    }
    if (path === 'version') {
      return json(res, 200, { name: 'dsh-gzh-desk', version: '0.1.0' })
    }
    return json(res, 404, { error: '接口不存在' })
  }

  if (method !== 'POST') return json(res, 405, { error: '不支持的方法' })
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: '拒绝跨站请求' })

  if (path === 'upload') return handleUpload(req, res)
  const body = await readJson(req)

  switch (path) {
    case 'ops': {
      const label = typeof body.label === 'string' ? body.label : opLabel(body.ops)
      const result = await store.mutate(label, draft => {
        const receipts = applyOps(draft, body.ops)
        return { receipts, state: publicState(draft) }
      }, { undoable: body.undoable !== false })
      return json(res, 200, { ...result, canUndo: stateCanUndo(store), history: store.history() })
    }
    case 'workspace/clear-demo': {
      const result = await store.mutate('清除示例内容', draft => {
        const demoArticles = draft.articles.filter(article => article.id.startsWith('art_demo_') || article.demo)
        const demoDnas = draft.dnAs.filter(dna => dna.demo)
        const demoIdeas = draft.ideas.filter(idea => idea.demo || /^idea_[1-5]$/.test(idea.id))
        draft.articles = draft.articles.filter(article => !(article.id.startsWith('art_demo_') || article.demo))
        draft.ideas = draft.ideas.filter(idea => !(idea.demo || /^idea_[1-5]$/.test(idea.id)))
        draft.dnAs = draft.dnAs.filter(dna => !dna.demo)
        if (!draft.dnAs.some(dna => dna.id === draft.activeDnaId)) draft.activeDnaId = draft.dnAs[0]?.id ?? null
        if (draft.profile?.name === '山窗札记') {
          draft.profile = { name: '未命名公众号', handle: '', intro: '', audience: '', vertical: '' }
        }
        draft.demo = false
        return { removed: { articles: demoArticles.length, ideas: demoIdeas.length, dnas: demoDnas.length } }
      })
      return json(res, 200, {
        ...result,
        state: publicState(await store.read()),
        canUndo: stateCanUndo(store),
        canRedo: store.redoStack.length > 0,
        history: store.history(),
      })
    }
    case 'undo': {
      const result = await store.undo()
      if (!result) return json(res, 400, { error: '没有可以撤销的操作' })
      return json(res, 200, { ...result, state: publicState(result.value), canUndo: stateCanUndo(store), canRedo: store.redoStack.length > 0 })
    }
    case 'redo': {
      const result = await store.redo()
      if (!result) return json(res, 400, { error: '没有可以重做的操作' })
      return json(res, 200, { ...result, state: publicState(result.value), canUndo: stateCanUndo(store), canRedo: store.redoStack.length > 0 })
    }
    case 'settings': {
      const before = modelOverrides()
      const updated = await settings.save(body ?? {})
      configureModels(updated)
      radar.sync().catch(() => {})
      const after = modelOverrides()
      for (const role of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[role]?.provider !== after[role]?.provider || before[role]?.model !== after[role]?.model) resetModelStatus(role)
      }
      return json(res, 200, {
        ...publicSettings(updated),
        defaultExportDir: exportDirFallback(),
        exportDirResolved: resolveExportDir(updated),
        effectiveModel: resolveModelLabel(ctx, updated),
        modelsByRole: resolveAllRoles(ctx, updated),
      })
    }
    case 'dna/create': {
      const created = await dna.create(body ?? {})
      const state = await store.read()
      return json(res, 200, { dna: publicState({ dnAs: [created], articles: [], ideas: [], assets: [], profile: state.profile }).dnAs[0], state: publicState(state) })
    }
    case 'dna/run': {
      if (!modelInfo(ctx, 'dna')) return json(res, 400, { error: '「DNA 蒸馏」还没有可用模型，请先在设置的模型分区里选择。' })
      const status = await dna.run(String(body.id || ''))
      return json(res, 200, { status })
    }
    case 'dna/cancel': {
      await dna.cancel(String(body.id || ''))
      return json(res, 200, { ok: true })
    }
    case 'dna/sources/add': {
      const result = await dna.addSources(String(body.id || ''), body.sources)
      return json(res, 200, { ...result, state: publicState(await store.read()) })
    }
    case 'dna/sources/remove': {
      const result = await dna.removeSource(String(body.id || ''), String(body.sourceId || ''))
      return json(res, 200, { ...result, state: publicState(await store.read()) })
    }
    case 'dna/reanalyze': {
      const result = await dna.reanalyze(String(body.id || ''))
      return json(res, 200, { dna: publicState({ dnAs: [result], articles: [], ideas: [], assets: [], profile: {} }).dnAs[0], state: publicState(await store.read()) })
    }
    case 'dna/delete': {
      await dna.remove(String(body.id || ''))
      return json(res, 200, { ok: true, state: publicState(await store.read()) })
    }
    case 'dna/export': {
      const state = await store.read()
      const target = state.dnAs.find(row => row.id === body.id)
      if (!target) return json(res, 404, { error: 'DNA 不存在' })
      const result = await exportDna(target, await settings.get())
      if (body.reveal) reveal(result.dir)
      return json(res, 200, result)
    }
    case 'article/export': {
      const state = await store.read()
      const article = state.articles.find(row => row.id === body.id)
      if (!article) return json(res, 404, { error: '文章不存在' })
      const result = await exportArticle(article, state.profile, await settings.get())
      if (body.reveal) reveal(result.dir)
      return json(res, 200, result)
    }
    case 'reveal': {
      const target = resolve(String(body.path || ''))
      if (!allowedExportPath(target, await settings.get())) return json(res, 400, { error: '只能打开导出目录' })
      reveal(target)
      return json(res, 200, { ok: true })
    }
    case 'chat': {
      return json(res, 200, await chatTurn(ctx, store, body))
    }
    case 'topics/sources/probe': {
      // 试抓：草稿直接试，不用先存设置；也可以按 id 试已经存过的源。
      const saved = await settings.get()
      let spec = null
      if (body?.source) {
        spec = normalizeSource(body.source)
        if (!spec) {
          return json(res, 400, {
            error: '这个地址抓不了：地址要以 http:// 或 https:// 开头；格式选 HTML 时还要填匹配规则',
          })
        }
      } else if (body?.id) {
        spec = resolveSources(saved.discovery?.sources).find(row => row.id === String(body.id)) ?? null
        if (!spec) return json(res, 400, { error: '找不到这个热点源，可能在设置里已经删掉了' })
      } else {
        return json(res, 400, { error: '要试抓哪个源？缺少 source 或 id' })
      }
      const probe = await fetchHotlist({
        sources: [spec],
        limit: 5,
        terms: directionTerms(saved.discovery?.direction, saved.discovery?.keywords),
      })
      return json(res, 200, {
        id: spec.id,
        name: spec.name,
        ok: probe.used,
        count: probe.reports[0]?.count ?? 0,
        ms: probe.reports[0]?.ms ?? 0,
        error: probe.used ? null : (probe.reports[0]?.error ?? probe.error),
        samples: probe.items.slice(0, 5).map(row => ({ title: row.title, heat: row.heat, link: row.link })),
      })
    }
    case 'topics/discover': {
      // 扫描不打乱设置：方向可以临时指定，但配置以设置页保存的为准。
      const saved = await settings.get()
      const direction = normalizeDirection(body.direction ?? saved.discovery?.direction)
      return json(res, 200, { ...await radar.run({ count: body.count, direction, source: 'manual' }), directions: radar.overview() })
    }
    case 'ping':
      return json(res, 200, { ok: true, at: new Date().toISOString() })
    default:
      return json(res, 404, { error: '接口不存在' })
  }
}

function stateCanUndo(store) {
  return store.undoStack.length > 0
}

async function chatTurn(ctx, store, body) {
  const state = await store.read()
  const article = state.articles.find(row => row.id === body.articleId)
  if (!article) throw fail(404, '文章不存在')
  const dna = state.dnAs.find(row => row.id === (article.dnaId || state.activeDnaId)) ?? null
  const task = String(body.task || 'chat')
  const message = String(body.message || '').trim()
  if (task === 'chat' && !message) throw fail(400, '消息为空')
  if (!modelInfo(ctx, 'writing')) throw fail(400, '「写作与改写」还没有可用模型，请先在设置的模型分区里选择')

  const maxTokens = task === 'draft' || task === 'polish' ? 8000 : task === 'outline' ? 2800 : task === 'title' || task === 'digest' ? 1400 : 3200
  const prompts = await writingPrompts(ctx, {
    task,
    article,
    dna,
    outline: body.outline,
    direction: body.direction,
    targetLength: body.targetLength,
    history: Array.isArray(body.history) ? body.history : [],
    message,
  })
  const base = { role: 'writing', system: prompts.system, user: prompts.user, maxTokens, signal: AbortSignal.timeout(task === 'draft' || task === 'polish' ? 300_000 : 120_000) }
  try {
    const { text, model } = await callModel(ctx, base)
    if (task === 'outline' || task === 'title' || task === 'digest' || task === 'chat') {
      let data
      try {
        data = extractJson(text)
      } catch (error) {
        if (task === 'chat') data = { reply: text }
        else throw error
      }
      return { task, data, model, raw: text, engine: 'model' }
    }
    return { task, text: stripFence(text), model, engine: 'model' }
  } catch (error) {
    if (task === 'outline') return { task, data: fallbackOutline(article), engine: 'local', warning: error.message }
    if (task === 'title') return { task, data: fallbackTitle(article), engine: 'local', warning: error.message }
    if (task === 'digest') return { task, data: fallbackDigest(article), engine: 'local', warning: error.message }
    throw error
  }
}

function stripFence(text) {
  return String(text ?? '').replace(/^\s*```(?:markdown|md)?\s*/i, '').replace(/```\s*$/i, '').trim()
}

/**
 * 新版 DSH 由 WebServer 在路由准入阶段统一鉴权（`auth` 默认 `required`，拒绝时根本不会进 handler），
 * 只有旧版 DSH 才需要在 handler 里自建 Host/Origin 与登录凭证检查，这里保留兼容分支。
 */
export function requestRejection(ctx, req) {
  const connection = ctx.get('connection')
  if (typeof connection?.requestRejection !== 'function') return 0
  return connection.requestRejection({ headers: req.headers }) || 0
}

export const name = 'dsh-gzh-desk'

export default {
  inject: ['webServer', 'connection'],
  apply(ctx) {
    const store = new Store()
    const settings = new Settings()
    const dna = new DnaRunner({ store, ctx })
    const radar = new Radar({ ctx, store, settings })
    settings.get().then(saved => configureModels(saved)).catch(() => {})
    settings.get().then(() => radar.sync()).catch(() => {})
    if (typeof ctx.effect === 'function') ctx.effect(() => () => radar.stop())
    ctx.effect(() => ctx.webServer.register({
      kind: 'prefix',
      path: '/gzh-desk',
      // 新版 DSH 用路由级 auth 准入（默认就是 required）；旧版忽略该字段，走 handler 内的兼容检查。
      auth: 'required',
      handler: async (req, res) => {
        try {
          const rejection = requestRejection(ctx, req)
          if (rejection) {
            json(res, rejection, { error: '未授权' })
            return
          }
          await route(ctx, store, settings, dna, radar, req, res)
        } catch (error) {
          if (res.headersSent) {
            res.end()
            return
          }
          json(res, error.status || 500, { error: error.message })
        }
      },
    }), 'dsh-gzh-desk: /gzh-desk routes')
  },
}

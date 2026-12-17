import { createRequire } from 'node:module'
import { feedbackEntry } from './modules/topics/personalize.js'
import { baseline, eventIndex } from './modules/topics/tracking.js'
import { RecommendationHistory, authorOf } from './modules/topics/recommendation-history.js'
import { Collector } from './modules/topics/collector.js'
import { WorkspaceRepository } from './repositories/workspace.js'
import { WritingJobs } from './jobs/writing.js'
import { chatTurn } from './modules/editorial/chat-turn.js'
import { fail } from './errors.js'
export { chatTurn }
import { gatherHotlist, gatherWeb } from './topics.js'
import { readDocument } from './editorial.js'
// 公众号工作台 host 半片：/gzh-desk/* 接口、文件服务、编辑部和风格蒸馏。
import { createReadStream } from 'node:fs'
import { execFile } from 'node:child_process'
import { stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configureModels, defaultSelection, JSON_PURPOSE, modelInfo, modelOverrides, modelStatusSnapshot, resetModelStatus } from './ai.js'
import { exportArticle, exportDna, resolveExportDir, articleHtml } from './export.js'
import { newId } from './ops.js'
import { publicSettings, resolveAllRoles, resolveModelLabel } from './settings-public.js'
import { Settings } from './settings.js'
import { Radar } from './radar.js'
import { DIRECTIONS, normalizeDirection } from './directions.js'
import { SOURCE_PRESETS, directionTerms, fetchHotlist, normalizeSource, readBoard, resolveSources } from './sources.js'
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

async function route(ctx, { repository, settings, dna, radar, jobs, collector }, req, res) {
  const url = new URL(req.url || '/', 'http://local')
  const path = url.pathname.replace(/^\/gzh-desk\/?/, '')
  const method = req.method || 'GET'

  if ((method === 'GET' || method === 'HEAD') && path.startsWith('files/')) {
    const name = path.slice('files/'.length)
    if (!/^[\w.-]+$/.test(name)) return json(res, 400, { error: '路径无效' })
    return sendFile(req, res, join(pluginHome(), 'files', name))
  }

  if (method === 'GET') {
    if (path === 'writing/status') {
      return json(res, 200, await jobs.status(url.searchParams.get('id') || '', url.searchParams.get('cursor')))
    }
    if (path === 'state') {

      const state = await repository.read()
      return json(res, 200, {
        state: publicState(state),
        writingJobs: [...jobs.active.keys()],
        ...modelPayload(ctx),
        ...repository.history(),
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
      const target = await repository.dna(id)
      return json(res, 200, { status: dna.status(id) ?? { id, status: target.status, ...(target.progress ?? {}), error: target.error } })
    }
    if (path === 'article/preview') {
      const id = url.searchParams.get('id') || ''
      const { article, profile } = await repository.articleContext(id)
      return json(res, 200, { html: await articleHtml(article, profile) })
    }
    if (path === 'topics/history') {
      const dnaId=authorOf(await repository.read())
      const id=url.searchParams.get('id')
      if (!id) return json(res,200,{records:await radar.history.list(dnaId)})
      const record=await radar.history.find(dnaId,r=>r.recordId===id)
      return record ? json(res,200,record) : json(res,404,{error:'推荐记录不存在'})
    }
    if (path === 'topics/latest') {
      const saved = await settings.get()
      const direction = normalizeDirection(url.searchParams.get('direction') || saved.discovery?.direction)
      return json(res, 200, { ...await radar.latest(direction,url.searchParams.get('keywords')), directions: radar.overview() })
    }
    if (path === 'topics/health') {
      const saved = await settings.get()
      const {health} = await collector.status(resolveSources(saved.discovery?.sources))
      return json(res,200,{health})
    }
    if (path === 'topics/intelligence') {
      const saved = await settings.get()
      return json(res,200,await collector.dashboard(resolveSources(saved.discovery?.sources)))
    }
    if (path === 'topics/board') {
      const saved = await settings.get()
      try {
        const data = await readBoard(saved.discovery?.sources, url.searchParams.get('id'), undefined, url.searchParams.get('q') ?? '', {collector,force:url.searchParams.get('force') === '1'})
        if (!data) return json(res, 404, { error: '该榜单未启用，请调整热源' })
        return json(res, 200, data)
      } catch (error) {
        return json(res, 502, { error: '榜单读取失败，' + (error.message || '请稍后重试') })
      }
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
          transport:row.transport, category:row.category,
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
      return json(res, 200, { name: 'dsh-gzh-desk', version: createRequire(import.meta.url)('../package.json').version })
    }
    return json(res, 404, { error: '接口不存在' })
  }

  if (method !== 'POST') return json(res, 405, { error: '不支持的方法' })
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: '拒绝跨站请求' })

  if (path === 'upload') return handleUpload(req, res)
  const body = await readJson(req)

  switch (path) {
    case 'writing/start':
      return json(res, 202, await jobs.start(body))
    case 'writing/stop':
      jobs.stop(body.id, body.runId)
      return json(res, 200, { ok: true })
    case 'ops': {
      const saves=Array.isArray(body.ops) ? body.ops.filter(op=>['idea.add','idea.begin'].includes(op?.type) && op.idea) : []
      if (saves.length) {
        // 记录收录当时的本地榜单，不为收藏额外请求原站。
        const saved=await settings.get()
        const dashboard=await collector.dashboard(resolveSources(saved.discovery?.sources))
        const match=eventIndex(dashboard.events)
        for(const op of saves) {
          const event=match(op.idea)
          if(event) op.idea.tracking=baseline(op.idea,event)
        }
      }
      const result = await repository.execute(body.ops, body)
      for (const receipt of result.receipts) {
        if (receipt.type === 'article.delete') await jobs.remove(receipt.id).catch(() => {})
      }
      return json(res, 200, { receipts: result.receipts, state: publicState(result.state),
        ...repository.history() })
    }
    case 'workspace/clear-demo': {
      const result = await repository.clearDemo()
      return json(res, 200, {
        ...result,
        state: publicState(await repository.read()),
        ...repository.history(),
      })
    }
    case 'undo': {
      const result = await repository.restore('undo')
      if (!result) return json(res, 400, { error: '没有可以撤销的操作' })
      return json(res, 200, { ...result, state: publicState(result.value), ...repository.history() })
    }
    case 'redo': {
      const result = await repository.restore('redo')
      if (!result) return json(res, 400, { error: '没有可以重做的操作' })
      return json(res, 200, { ...result, state: publicState(result.value), ...repository.history() })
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
      const state = await repository.read()
      return json(res, 200, { dna: publicState({ dnAs: [created], articles: [], ideas: [], assets: [], profile: state.profile }).dnAs[0], state: publicState(state) })
    }
    case 'dna/run': {
      if (!modelInfo(ctx, 'dna')) return json(res, 400, { error: '「蒸馏实验室」还没有可用模型，请先在设置的模型分区里选择。' })
      const stages = Array.isArray(body?.stages) ? body.stages.map(String) : null
      const status = await dna.run(String(body.id || ''), { stages })
      return json(res, 200, { status })
    }
    case 'dna/cancel': {
      await dna.cancel(String(body.id || ''))
      return json(res, 200, { ok: true })
    }
    case 'dna/sources/add': {
      const result = await dna.addSources(String(body.id || ''), body.sources)
      return json(res, 200, { ...result, state: publicState(await repository.read()) })
    }
    case 'dna/sources/remove': {
      const result = await dna.removeSource(String(body.id || ''), String(body.sourceId || ''))
      return json(res, 200, { ...result, state: publicState(await repository.read()) })
    }
    case 'dna/domain': {
      if (!modelInfo(ctx, 'dna')) return json(res, 400, { error:'请先在设置中为蒸馏实验室选择模型' })
      const domain = await dna.classifyDomain(String(body.id || ''))
      return json(res, 200, { domain, state:publicState(await repository.read()) })
    }
    case 'dna/reanalyze': {
      const result = await dna.reanalyze(String(body.id || ''))
      return json(res, 200, { dna: publicState({ dnAs: [result], articles: [], ideas: [], assets: [], profile: {} }).dnAs[0], state: publicState(await repository.read()) })
    }
    case 'dna/delete': {
      await dna.remove(String(body.id || ''))
      return json(res, 200, { ok: true, state: publicState(await repository.read()) })
    }
    case 'dna/export': {
      const target = await repository.dna(body.id)
      const result = await exportDna(target, await settings.get())
      if (body.reveal) reveal(result.dir)
      return json(res, 200, result)
    }
    case 'article/export': {
      const { article, profile } = await repository.articleContext(body.id)
      const result = await exportArticle(article, profile, await settings.get())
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
      return json(res, 200, await chatTurn(ctx, repository, body, settings))
    }
    case 'topics/feedback': {
      const feedback = feedbackEntry(body)
      if (!feedback) return json(res,400,{error:'请选择有效的选题和反馈方式'})
      const updated = await settings.save({},feedback)
      return json(res,200,{feedback:updated.feedback})
    }
    case 'topics/intelligence/refresh': {
      const saved = await settings.get()
      return json(res,200,await collector.dashboard(resolveSources(saved.discovery?.sources),true))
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
        spec = resolveSources(saved.discovery?.sources).find(row => row.id === String(body.id)) ?? SOURCE_PRESETS.find(row=>row.id===String(body.id)) ?? null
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
    case 'topics/collect': {
      const { discovery } = await settings.get()
      if (body.kind === 'hot') {
        const result = await gatherHotlist({ discovery, collector })
        return json(res, 200, { rows:result.items, error:result.error })
      }
      const query = String(body.query ?? '').trim().slice(0, 1500)
      if (!query) return json(res, 400, { error:'请输入关键词或公开文档链接' })
      if (body.kind === 'read') return json(res, 200, { rows:[await readDocument(query,true)] })
      if (!discovery?.useWeb) return json(res, 400, { error:'请在设置中开启联网检索' })
      const result = await gatherWeb(ctx, { queries:[query], provider:modelInfo(ctx,'topics')?.provider })
      return json(res, 200, { rows:result.sources, error:result.error })
    }
    case 'topics/history/delete': {
      await radar.removeRecord(body.id)
      return json(res,200,{ok:true})
    }
    case 'topics/discover': {
      // 扫描不打乱设置：方向可以临时指定，但配置以设置页保存的为准。
      const saved = await settings.get()
      const direction = normalizeDirection(body.direction ?? saved.discovery?.direction)
      /* 关键词只覆盖这一轮：它和方向一起决定这一轮围绕什么搜，存不存回设置由客户端决定。 */
      const keywords = typeof body.keywords === 'string' ? body.keywords.slice(0, 120) : undefined
      return json(res, 200, { ...await radar.run({ count: body.count, direction, keywords, force:body.force===true, source: 'manual' }), directions: radar.overview() })
    }
    case 'ping':
      return json(res, 200, { ok: true, at: new Date().toISOString() })
    default:
      return json(res, 404, { error: '接口不存在' })
  }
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
    const repository = new WorkspaceRepository(store)
    const jobs = new WritingJobs(repository, (body, signal) => chatTurn(ctx, repository, body, settings, signal))
    const dna = new DnaRunner({ store, ctx })
    const collector = new Collector()
    const radar = new Radar({ ctx, store, settings, collector, history:new RecommendationHistory() })
    settings.get().then(saved => configureModels(saved)).catch(() => {})
    settings.get().then(() => radar.sync()).catch(() => {})
    // 官方 DeepSeek 线路留了个请求扩展口子：能给它补 response_format 这一层真正的格式约束。
    // 别的线路（比如 claude / pi-ai）不消费这个注册表，那边只能靠 callModel 的 emit_json 工具。
    const apiExtensions = typeof ctx.get === 'function' ? ctx.get('deepseekLlmApiExtensions') : null
    if (typeof apiExtensions?.register === 'function' && typeof ctx.effect === 'function') {
      ctx.effect(() => {
        try {
          return apiExtensions.register('response_format', {
            prepare(request) {
              if (request?.purpose !== JSON_PURPOSE) return undefined
              return { value: { type: 'json_object' } }
            },
          })
        } catch {
          // 这个字段名被别家占了、或版本不收：不影响主流程，emit_json 那条路还管用。
          return () => {}
        }
      }, 'dsh-gzh-desk: response_format for JSON calls')
    }
    if (typeof ctx.effect === 'function') ctx.effect(() => () => { radar.stop(); jobs.dispose() })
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
          await route(ctx, { repository, settings, dna, radar, jobs, collector }, req, res)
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

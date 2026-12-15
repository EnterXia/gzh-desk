// 风格蒸馏的后台 job。一次蒸馏按阶段落盘，任何一阶段失败都保留前面已完成的部分；
// 模型不可用时退回本地统计层，不把用户卡在「全部失败」。
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { newId } from './ops.js'
import { corpusRoot, exportsRoot, ensureDir, stamp, writeFileAtomic } from './store.js'
import { analyzeArticle, aggregateAnalyses, buildLocalLayers, localWritingLayer, qualityOf, statsForClient } from './dna-stats.js'
import { distillStage, DNA_STAGES, summarizeProfile } from './dna-ai.js'
import { localFallback } from './dna-ai.js'
import { readCorpus, verifyQuotes } from './dna-read.js'
import { inspectCorpusImages } from './dna-images.js'

const STAGE_LABEL = { ...Object.fromEntries(DNA_STAGES.map(row => [row.key, row.label])), image: '配图抽样' }

/** 给界面一句人话：几篇没读出结构、哪一层退回了本地统计。细节仍然放在 error 里。 */
export function summarizeWarnings(rows) {
  if (!rows.length) return null
  const parts = []
  const unread = rows.filter(row => row.stage === 'read' && row.message.startsWith('《'))
  if (unread.length) parts.push(`${unread.length} 篇语料没读出结构`)
  if (rows.some(row => row.stage === 'read' && !row.message.startsWith('《'))) parts.push('读稿没能用上模型')
  const stages = [...new Set(rows.filter(row => row.stage !== 'read').map(row => row.stage))]
  if (stages.length) parts.push(`${stages.map(key => STAGE_LABEL[key] ?? key).join('、')}退回了本地统计`)
  return parts.join('；') || '这一轮有部分内容退回了本地统计'
}

// 新一轮蒸馏只更新候选版本，手动定下的内容继续用于后续各阶段。
function setGenerated(layers, key, generated) {
  if (layers[key]?.engine === 'manual') layers[key].generated = generated
  else layers[key] = generated
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function sourceTitle(input, index) {
  const raw = String(input?.title || input?.name || `语料 ${index + 1}`).replace(/\.[a-z0-9]+$/i, '')
  return raw.trim().slice(0, 120) || `语料 ${index + 1}`
}

function htmlToText(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|section)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function htmlForSource(dnaId, sourceId) {
  try {
    return await readFile(join(corpusRoot(dnaId), `${sourceId}.html`), 'utf8')
  } catch {
    return ''
  }
}

export class DnaRunner {
  constructor({ store, ctx }) {
    this.store = store
    this.ctx = ctx
    this.jobs = new Map()
    this.activeId = null
  }

  async loadCorpus(dna) {
    const analyses = []
    const texts = {}
    for (const source of dna.sources ?? []) {
      let text = String(source.text ?? '')
      if (!text) {
        try {
          text = await readFile(join(corpusRoot(dna.id), `${source.id}.md`), 'utf8')
        } catch {}
      }
      if (!text.trim()) continue
      texts[source.id] = text
      const html = await htmlForSource(dna.id, source.id)
      const analysis = analyzeArticle({ title: source.title || source.name, text, html, date: source.date })
      analysis.id = source.id
      source.type = analysis.type
      source.words = analysis.words
      source.images = analysis.images
      source.chars = analysis.chars
      analyses.push(analysis)
    }
    return { analyses, texts }
  }

  /** 早先的调用点只关心单篇统计，保留这个名字。 */
  async loadAll(dna) {
    return (await this.loadCorpus(dna)).analyses
  }

  /** 把读稿档案里的元数据写回语料行（相当于 _meta/），并丢掉已删除语料的档案。 */
  applyProfiles(dna) {
    const ids = new Set((dna.sources ?? []).map(row => row.id))
    const profiles = {}
    for (const [id, profile] of Object.entries(dna.profiles ?? {})) {
      if (ids.has(id) && profile) profiles[id] = profile
    }
    dna.profiles = profiles
    for (const source of dna.sources ?? []) {
      const profile = profiles[source.id]
      if (!profile) continue
      source.articleType = profile.articleType || source.articleType || source.type
      source.hookType = profile.hookType || source.hookType || ''
      source.structurePattern = profile.structurePattern || source.structurePattern || ''
      source.topicTags = profile.topicTags?.length ? profile.topicTags : (source.topicTags ?? [])
      source.sourceTypes = profile.sourceTypes?.length ? profile.sourceTypes : (source.sourceTypes ?? [])
      source.endingType = profile.endingType || source.endingType || ''
    }
    return profiles
  }

  /** Recompute numbers and, if the profile is still local-only, its layer documents. */
  async refreshAnalysis(dna) {
    const { analyses, texts } = await this.loadCorpus(dna)
    const agg = aggregateAnalyses(analyses)
    const sources = dna.sources ?? []
    const profiles = this.applyProfiles(dna)
    const layers = buildLocalLayers(sources, analyses, agg)
    const local = localWritingLayer(layers, agg)
    dna.analyses = analyses
    dna.stats = statsForClient(agg)
    dna.evidence = verifyQuotes(Object.values(profiles).flatMap(row => row.quotes ?? []), texts)
    const modelLayers = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'writing']
      .some(key => (dna.layers?.[key]?.generated ?? dna.layers?.[key])?.engine === 'model')
    if (!modelLayers) {
      for (const key of ['l1', 'l2', 'l3', 'l4', 'l5', 'l6']) {
        setGenerated(dna.layers, key, { markdown: layers[key], engine: 'local', updatedAt: stamp() })
      }
      setGenerated(dna.layers, 'writing', { markdown: local, engine: 'local', updatedAt: stamp(), chars: local.length })
    }
    dna.quality = qualityOf({
      sources,
      analyses,
      agg,
      layers: { ...(dna.layers ?? {}), writing: dna.layers?.writing ?? { markdown: local } },
      writing: dna.layers?.writing?.markdown ?? local,
      profiles,
      evidence: dna.evidence,
      images: dna.images,
    })
    return dna
  }

  async create({ name, account, niche, audience, language = 'zh', sources = [], model = null }) {
    if (!String(name ?? '').trim()) throw new Error('请给这套风格档案起一个名字')
    if (!Array.isArray(sources) || !sources.length) throw new Error('至少导入 1 篇语料')
    if (this.activeId) throw new Error('已有风格档案正在蒸馏，请等它完成或先取消')
    const id = newId('dna')
    const dir = await ensureDir(corpusRoot(id))
    const rows = []
    for (let index = 0; index < sources.length; index += 1) {
      const input = sources[index] ?? {}
      const text = String(input.text ?? '').trim() || htmlToText(input.html)
      if (text.length < 80) continue
      const sourceId = newId('src')
      const title = sourceTitle(input, index)
      await writeFileAtomic(join(dir, `${sourceId}.md`), text)
      if (input.html) await writeFileAtomic(join(dir, `${sourceId}.html`), String(input.html))
      rows.push({
        id: sourceId,
        name: input.name || `${title}.md`,
        title,
        date: input.date || today(),
        type: '',
        articleType: '',
        hookType: '',
        structurePattern: '',
        topicTags: [],
        sourceTypes: [],
        words: 0,
        images: 0,
        chars: 0,
        hasHtml: Boolean(input.html),
        createdAt: stamp(),
      })
    }
    if (!rows.length) throw new Error('导入的内容太短，至少需要 80 个字')

    const dna = {
      id,
      name: String(name).trim().slice(0, 80),
      account: String(account ?? '').trim().slice(0, 60),
      niche: String(niche ?? '').trim().slice(0, 120),
      audience: String(audience ?? '').trim().slice(0, 160),
      language,
      model,
      status: 'analyzing',
      demo: false,
      stale: false,
      engine: 'local',
      sources: rows,
      analyses: [],
      layers: {},
      stats: null,
      quality: null,
      progress: null,
      error: null,
      createdAt: stamp(),
      updatedAt: stamp(),
    }
    await this.refreshAnalysis(dna)
    dna.status = 'ready'
    await this.store.mutate('新建档案', state => {
      state.dnAs.unshift(dna)
      state.activeDnaId = id
      return { id }
    })
    return dna
  }

  async addSources(id, inputs) {
    const state = await this.store.read()
    const existing = state.dnAs.find(row => row.id === id)
    if (!existing) throw new Error('风格档案不存在')
    if (this.activeId === id) throw new Error('正在蒸馏，暂时不能修改语料')
    const dir = await ensureDir(corpusRoot(id))
    const sources = Array.isArray(inputs) ? inputs : []
    const rows = []
    for (let index = 0; index < sources.length; index += 1) {
      const input = sources[index] ?? {}
      const text = String(input.text ?? '').trim() || htmlToText(input.html)
      if (text.length < 80) continue
      const sourceId = newId('src')
      const title = sourceTitle(input, index)
      await writeFileAtomic(join(dir, `${sourceId}.md`), text)
      if (input.html) await writeFileAtomic(join(dir, `${sourceId}.html`), String(input.html))
      rows.push({
        id: sourceId,
        name: input.name || `${title}.md`,
        title,
        date: input.date || today(),
        type: '',
        articleType: '',
        hookType: '',
        structurePattern: '',
        topicTags: [],
        sourceTypes: [],
        words: 0,
        images: 0,
        chars: 0,
        hasHtml: Boolean(input.html),
        createdAt: stamp(),
      })
    }
    if (!rows.length) throw new Error('导入的内容太短，至少需要 80 个字')
    return this.store.mutate('添加风格档案语料', draft => {
      const dna = draft.dnAs.find(row => row.id === id)
      dna.sources.push(...rows)
      dna.stale = Boolean(dna.layers?.writing?.markdown)
      dna.status = 'ready'
      dna.progress = null
      return { added: rows.length }
    })
  }

  async removeSource(id, sourceId) {
    if (this.activeId === id) throw new Error('正在蒸馏，暂时不能修改语料')
    const result = await this.store.mutate('移除风格档案语料', draft => {
      const dna = draft.dnAs.find(row => row.id === id)
      const index = dna.sources.findIndex(row => row.id === sourceId)
      if (index < 0) throw new Error('语料不存在')
      dna.sources.splice(index, 1)
      dna.stale = Boolean(dna.layers?.writing?.markdown)
      return { removed: sourceId }
    })
    await rm(join(corpusRoot(id), `${sourceId}.md`), { force: true })
    await rm(join(corpusRoot(id), `${sourceId}.html`), { force: true })
    return result
  }

  // 老版本只有具体方向。单独归类不重写分层、读者、手动修改或默认选择。
  async classifyDomain(id) {
    const row = (await this.store.read()).dnAs.find(item => item.id === id)
    if (!row) throw new Error('DNA 不存在')
    if (row.status === 'running' || this.activeId === id) throw new Error('请等待蒸馏完成')
    const { domain, model } = await summarizeProfile(this.ctx, row)
    if (!domain) throw new Error('未能归纳出单一领域，请检查语料或稍后重试')
    await this.store.mutate('AI 归纳领域', draft => {
      const target = draft.dnAs.find(item => item.id === id)
      if (!target || target.status === 'running' || target.updatedAt !== row.updatedAt || target.domain !== row.domain) {
        throw new Error('DNA 已更新，请重新归纳领域')
      }
      target.domain = domain
      target.domainModel = model
      target.domainAt = stamp()
    }, { undoable:false })
    return domain
  }

  async reanalyze(id) {
    if (this.activeId === id) throw new Error('正在蒸馏，请稍后')
    const state = await this.store.read()
    const dna = structuredClone(state.dnAs.find(row => row.id === id))
    if (!dna) throw new Error('风格档案不存在')
    await this.refreshAnalysis(dna)
    await this.store.mutate('重算风格档案统计', draft => {
      const target = draft.dnAs.find(row => row.id === id)
      if (target.updatedAt !== dna.updatedAt || target.status === 'running') throw new Error('档案已变化，请重新统计')
      target.analyses = dna.analyses
      target.stats = dna.stats
      target.quality = dna.quality
      target.layers = dna.layers
      target.sources = dna.sources
      target.stale = false
      target.status = 'ready'
      return { id }
    }, { undoable: false })
    return dna
  }

  status(id) {
    const job = this.jobs.get(id)
    if (job) {
      return {
        id,
        status: job.status,
        stage: job.stage,
        index: job.index,
        total: job.total,
        warnings: job.warnings,
        error: job.error,
        read: job.read ?? null,
        cancelable: job.status === 'running',
      }
    }
    return null
  }

  async run(id, { stages = null } = {}) {
    if (this.activeId) throw new Error('已有风格档案正在蒸馏，请等它完成或先取消')
    const state = await this.store.read()
    const dna = state.dnAs.find(row => row.id === id)
    if (!dna) throw new Error('风格档案不存在')
    if (!(dna.sources ?? []).length) throw new Error('还没有语料，无法蒸馏')
    // 只补点名的层：没点名的层原样留着，某一层失败不用把六层全烧一遍。
    const plan = Array.isArray(stages) && stages.length
      ? DNA_STAGES.filter(stage => stages.includes(stage.key))
      : DNA_STAGES
    if (!plan.length) throw new Error('没有指定要重蒸的层')
    // 没重跑的层，之前记下的警告要留着，否则界面会显示成「全都好了」。
    // 老记录没有 warnings 字段，只能从 error 文本（`l6: 模型返回的内容过短；…`）里还原。
    const previous = Array.isArray(dna.warnings)
      ? dna.warnings
      : String(dna.error ?? '')
        .split('；')
        .map(row => {
          const at = row.indexOf(':')
          return at > 0
            ? { stage: row.slice(0, at).trim(), message: row.slice(at + 1).trim() }
            : { stage: '', message: row.trim() }
        })
        .filter(row => row.stage && row.message)
    const kept = plan.length < DNA_STAGES.length
      ? previous.filter(row => !plan.some(stage => stage.key === row.stage))
      : []
    const job = {
      id,
      status: 'running',
      stage: null,
      index: 0,
      total: plan.length,
      plan,
      warnings: [...kept],
      error: null,
      controller: new AbortController(),
      startedAt: stamp(),
    }
    this.jobs.set(id, job)
    this.activeId = id
    void this.execute(dna, job).catch(async error => {
      job.status = 'failed'
      job.error = error.message
      try {
        await this.store.mutate('蒸馏失败', state => {
          const target = state.dnAs.find(row => row.id === id)
          if (target) {
            target.status = 'error'
            target.error = error.message
            target.progress = { stage: 'error', index: job.index, total: job.total, failedAt: stamp() }
          }
        }, { undoable: false })
      } catch {}
    }).finally(() => {
      this.activeId = null
    })
    return this.status(id)
  }

  async execute(dna, job) {
    const store = this.store
    const progress = patch => store.mutate('更新风格档案进度', state => {
      const target = state.dnAs.find(row => row.id === dna.id)
      if (!target) return null
      Object.assign(target, patch)
      if (patch.progress?.stage === 'starting') return structuredClone(target)
      return null
    }, { undoable: false })

    const working = await progress({ status: 'running', error: null, progress: { stage: 'starting', index: 0, total: job.total, startedAt: job.startedAt } })
    if (!working) throw new Error('风格档案不存在')
    let modelEngine = false

    for (let index = 0; index < job.plan.length; index += 1) {
      if (job.controller.signal.aborted) {
        job.status = 'cancelled'
        await progress({ layers: working.layers, status: 'ready', progress: { stage: 'cancelled', index, total: job.total } })
        return
      }
      const stage = job.plan[index]
      job.stage = stage.key
      job.index = index
      await progress({
        progress: { stage: stage.key, label: stage.label, index, total: job.total, startedAt: stamp() },
      })
      if (stage.key === 'read') {
        // 先把每篇读一遍：产物是档案 + 元数据 + 原文证据 + 配图判断。
        // 这一步失败不会让整轮蒸馏失败，五层会退回「节选 + 本地统计」。
        try {
          const { analyses, texts } = await this.loadCorpus(working)
          working.analyses = analyses
          const existing = working.profiles ?? {}
          const { profiles, warnings } = await readCorpus(this.ctx, {
            dna: working,
            sources: working.sources ?? [],
            texts,
            analyses,
            existing,
            signal: job.controller.signal,
            onProgress: async ({ profile, done, total, cached }) => {
              if (profile?.sourceId) working.profiles = { ...(working.profiles ?? {}), [profile.sourceId]: profile }
              job.read = { done, total, cached: Boolean(cached) }
              await progress({
                progress: {
                  stage: 'read',
                  label: `读稿 ${done}/${total}`,
                  index: done,
                  total,
                  stageIndex: index,
                  stageTotal: job.total,
                  startedAt: job.startedAt,
                },
              })
            },
          })
          working.profiles = profiles
          job.warnings.push(...warnings.map(row => ({ stage: 'read', message: `《${row.title || row.sourceId}》${row.message}` })))
          working.evidence = verifyQuotes(Object.values(profiles).flatMap(row => row.quotes ?? []), texts)
          this.applyProfiles(working)
          const read = Object.keys(profiles).length
          if (!read) job.warnings.push({ stage: 'read', message: '读稿没有成功任何一篇，五层将退回节选模式' })
          modelEngine = modelEngine || read > 0

          // 配图抽样：最多 8 篇，每篇 3 张。失败只记 warning。
          const sampled = (working.sources ?? []).filter(row => (row.images ?? 0) > 0 || row.hasHtml).length
          if (sampled) {
            await progress({
              progress: { stage: 'read', label: `查看配图 0/${Math.min(8, sampled)}`, index: 0, total: Math.min(8, sampled), stageIndex: index, stageTotal: job.total, startedAt: job.startedAt },
            })
            try {
              const images = await inspectCorpusImages(this.ctx, {
                dna: working,
                sources: working.sources ?? [],
                texts,
                htmlFor: sourceId => htmlForSource(working.id, sourceId),
                signal: job.controller.signal,
                onProgress: async ({ done, total }) => {
                  await progress({
                    progress: { stage: 'read', label: `查看配图 ${done}/${total}`, index: done, total, stageIndex: index, stageTotal: job.total, startedAt: job.startedAt },
                  })
                },
              })
              if (images.articles) {
                working.images = images
                for (const row of images.warnings ?? []) job.warnings.push({ stage: 'image', message: `《${row.title || row.sourceId}》${row.message}` })
              }
            } catch (error) {
              job.warnings.push({ stage: 'image', message: error.message })
            }
          }

          await progress({
            layers: working.layers,
            profiles: working.profiles,
            evidence: working.evidence,
            images: working.images ?? null,
            sources: working.sources,
            status: 'running',
            progress: { stage: 'read', label: `读稿完成 ${read}/${(working.sources ?? []).length} 篇`, index: index + 1, total: job.total, startedAt: job.startedAt },
          })
        } catch (error) {
          if (job.controller.signal.aborted) {
            job.status = 'cancelled'
            await progress({ status: 'ready', progress: { stage: 'cancelled', index, total: job.total } })
            return
          }
          job.warnings.push({ stage: 'read', message: error.message })
          await progress({
            progress: { stage: 'read', label: '读稿失败，退回节选模式', index: index + 1, total: job.total, startedAt: job.startedAt },
          })
        }
        continue
      }
      if (stage.key === 'profile') {
        // 领域与读者不再让人手填：选题层刚蒸完，正好拿它的产物归纳一次。
        try {
          const result = await summarizeProfile(this.ctx, working, { signal: job.controller.signal })
          if (result.domain) working.domain = result.domain
          if (result.niche) working.niche = result.niche
          if (result.audience) working.audience = result.audience
          working.profileModel = result.model
          working.profileAt = stamp()
          modelEngine = true
          await progress({
            domain: working.domain,
            niche: working.niche,
            audience: working.audience,
            profileModel: working.profileModel,
            profileAt: working.profileAt,
            progress: {
              stage: 'profile',
              label: `归纳领域与读者：${working.domain || working.niche || '—'}${working.audience ? ` · ${working.audience}` : ''}`,
              index: index + 1,
              total: job.total,
              startedAt: job.startedAt,
              model: result.model,
            },
          })
        } catch (error) {
          if (job.controller.signal.aborted) {
            job.status = 'cancelled'
            await progress({ status: 'ready', progress: { stage: 'cancelled', index, total: job.total } })
            return
          }
          // 归纳不出来不该让整轮失败：保留原值，界面上标一句待归纳。
          job.warnings.push({ stage: 'profile', message: error.message })
          await progress({
            progress: { stage: 'profile', label: '领域与读者没能归纳出来', index: index + 1, total: job.total, startedAt: job.startedAt },
          })
        }
        continue
      }
      try {
        const result = await distillStage(this.ctx, working, stage.key, { signal: job.controller.signal })
        const updatedAt = stamp()
        if (stage.key === 'l3l5') {
          const parts = result.parts ?? {}
          for (const key of ['l3', 'l4', 'l5']) {
            if (parts[key]) setGenerated(working.layers, key, { markdown: parts[key], engine: 'model', model: result.model, updatedAt })
          }
        } else if (stage.key === 'writing') {
          let markdown = result.markdown
          if (markdown.length > 4000) {
            const cut = markdown.slice(0, 4000)
            const lastBreak = cut.lastIndexOf('\n\n')
            markdown = (lastBreak > 2600 ? cut.slice(0, lastBreak) : cut) + '\n\n（已按 4000 字上限截取，可重新整合）'
          }
          setGenerated(working.layers, 'writing', { markdown, engine: 'model', model: result.model, updatedAt, chars: markdown.length })
        } else {
          setGenerated(working.layers, stage.key, { markdown: result.markdown, engine: 'model', model: result.model, updatedAt })
        }
        modelEngine = true
        await progress({
          layers: working.layers,
          status: 'running',
          progress: { stage: stage.key, label: stage.label, index: index + 1, total: job.total, startedAt: job.startedAt, model: result.model },
        })
      } catch (error) {
        if (job.controller.signal.aborted) {
          job.status = 'cancelled'
          await progress({ layers: working.layers, status: 'ready', progress: { stage: 'cancelled', index, total: job.total } })
          return
        }
        job.warnings.push({ stage: stage.key, message: error.message })
        // Keep whatever the local layer already says, and move on. A failed L1
        // should not prevent L6 or the final integration from running.
        const fallback = localFallback(working)
        const keys = stage.key === 'l3l5' ? ['l3','l4','l5'] : [stage.key]
        if (fallback.writing?.markdown && stage.key !== 'writing') keys.push('writing')
        for (const key of keys) {
          if (working.layers[key]?.engine !== 'manual') working.layers[key] = { ...fallback[key], updatedAt: stamp() }
        }
        await progress({
          layers: working.layers,
          progress: { stage: stage.key, label: `${stage.label}（已降级为本地统计）`, index: index + 1, total: job.total, startedAt: job.startedAt },
        })
      }
    }

    // 只补几层时，之前用模型蒸出来的结论仍然算数。
    const keptModel = job.plan.length < DNA_STAGES.length && dna.engine === 'model'
    working.engine = modelEngine || keptModel ? 'model' : 'local'
    working.readAt = stamp()
    working.status = 'ready'
    working.stale = false
    working.completedAt = stamp()
    working.updatedAt = working.completedAt
    working.progress = { stage: 'done', index: job.total, total: job.total, finishedAt: stamp() }
    working.warnings = job.warnings
    working.error = job.warnings.length ? job.warnings.map(row => `${row.stage}: ${row.message}`).join('；') : null
    working.warn = summarizeWarnings(job.warnings)
    working.failedStages = [...new Set(job.warnings.map(row => row.stage).filter(Boolean))]
    await this.refreshAnalysis(working)
    await store.mutate('完成风格蒸馏', state => {
      const index = state.dnAs.findIndex(row => row.id === working.id)
      if (index >= 0) {
        state.dnAs[index] = working
        if (!state.activeDnaId) state.activeDnaId = working.id
      }
      return { id: working.id }
    }, { undoable: false })
    job.status = 'done'
    job.stage = 'done'
    job.index = job.total
  }

  async cancel(id) {
    const job = this.jobs.get(id)
    if (!job) return false
    job.controller.abort()
    job.status = 'cancelled'
    return true
  }

  async remove(id) {
    const job = this.jobs.get(id)
    if (job) {
      job.controller.abort()
      this.jobs.delete(id)
    }
    await this.store.mutate('删除风格档案', draft => {
      const index = draft.dnAs.findIndex(row => row.id === id)
      if (index >= 0) draft.dnAs.splice(index, 1)
      if (draft.activeDnaId === id) draft.activeDnaId = draft.dnAs[0]?.id ?? null
      for (const article of draft.articles) if (article.dnaId === id) article.dnaId = null
      return { id }
    })
    await rm(corpusRoot(id), { recursive: true, force: true })
    return true
  }

  async saveArtifacts(dna) {
    const dir = join(exportsRoot(), dna.id)
    await mkdir(dir, { recursive: true })
    return dir
  }
}

export { htmlToText }

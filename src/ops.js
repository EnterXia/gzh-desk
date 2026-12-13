// 业务操作集中在一处：HTTP 层只做鉴权、解析和错误映射。
// 每个 op 返回一张 receipt，前端据此更新本地快照，避免整页刷新。
import { randomUUID } from 'node:crypto'

const invalid = message => Object.assign(new Error(message), { status: 400 })

export const ARTICLE_STATUS = ['draft', 'drafting', 'ready', 'review', 'scheduled', 'published']
export const IDEA_STATUS = ['open', 'writing', 'used', 'archived']
export const ASSET_KINDS = ['cover', 'image', 'reference', 'font', 'other']

export function newId(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`
}

const clean = value => String(value ?? '').replace(/\r\n/g, '\n')
const clampText = (value, max) => clean(value).slice(0, max)

function timestamp() {
  return new Date().toISOString()
}

function articleById(state, id) {
  const article = state.articles.find(row => row.id === id)
  if (!article) throw invalid(`文章不存在：${id}`)
  return article
}

function ideaById(state, id) {
  const idea = state.ideas.find(row => row.id === id)
  if (!idea) throw invalid(`选题不存在：${id}`)
  return idea
}

export function makeArticle(input, profile = {}, now = timestamp()) {
  const title = clampText(input.title, 120).trim()
  if (!title) throw invalid('文章标题不能为空')
  return {
    id: input.id || newId('art'),
    title,
    digest: clampText(input.digest, 120),
    body: clean(input.body),
    status: ARTICLE_STATUS.includes(input.status) ? input.status : 'drafting',
    column: clampText(input.column, 40),
    tags: Array.isArray(input.tags) ? input.tags.map(tag => clampText(tag, 20).trim()).filter(Boolean).slice(0, 6) : [],
    dnaId: input.dnaId ?? null,
    author: clampText(input.author || profile.name || '', 40),
    cover: input.cover ?? null,
    images: Array.isArray(input.images) ? input.images : [],
    metrics: input.metrics && typeof input.metrics === 'object' ? input.metrics : null,
    scheduledAt: input.scheduledAt ?? null,
    publishedAt: input.publishedAt ?? null,
    createdAt: input.createdAt || now,
    updatedAt: now,
  }
}

function patchArticle(article, patch) {
  const next = { ...article }
  if (patch.title != null) next.title = clampText(patch.title, 120).trim()
  if (patch.digest != null) next.digest = clampText(patch.digest, 120)
  if (patch.body != null) next.body = clean(patch.body)
  if (patch.column != null) next.column = clampText(patch.column, 40)
  if (patch.tags != null) {
    next.tags = Array.isArray(patch.tags)
      ? patch.tags.map(tag => clampText(tag, 20).trim()).filter(Boolean).slice(0, 6)
      : []
  }
  if (patch.dnaId !== undefined) next.dnaId = patch.dnaId || null
  if (patch.cover !== undefined) next.cover = patch.cover || null
  if (patch.images != null) next.images = Array.isArray(patch.images) ? patch.images : []
  if (patch.metrics !== undefined) next.metrics = patch.metrics && typeof patch.metrics === 'object' ? patch.metrics : null
  if (patch.status != null && ARTICLE_STATUS.includes(patch.status)) next.status = patch.status
  if (patch.author != null) next.author = clampText(patch.author, 40)
  return next
}

/**
 * Apply a batch of ops to a cloned state. Returns receipts plus the ids that
 * were created so the client can navigate to them.
 */
export function applyOps(state, ops, now = timestamp()) {
  if (!Array.isArray(ops)) throw invalid('ops 必须是数组')
  const receipts = []
  for (const op of ops) {
    if (!op || typeof op.type !== 'string') throw invalid('无效操作')
    switch (op.type) {
      case 'article.add': {
        const article = makeArticle(op.article ?? {}, state.profile, now)
        state.articles.unshift(article)
        receipts.push({ type: 'article.add', id: article.id, article })
        break
      }
      case 'article.update': {
        const article = articleById(state, op.id)
        const before = article.updatedAt
        Object.assign(article, patchArticle(article, op.patch ?? {}), { updatedAt: now })
        receipts.push({ type: 'article.update', id: article.id, article, before })
        break
      }
      case 'article.delete': {
        const index = state.articles.findIndex(row => row.id === op.id)
        if (index < 0) throw invalid(`文章不存在：${op.id}`)
        const [article] = state.articles.splice(index, 1)
        receipts.push({ type: 'article.delete', id: article.id, article })
        break
      }
      case 'article.publish': {
        const article = articleById(state, op.id)
        article.status = 'published'
        article.publishedAt = article.publishedAt || now
        article.updatedAt = now
        receipts.push({ type: 'article.publish', id: article.id, article })
        break
      }
      case 'article.schedule': {
        const article = articleById(state, op.id)
        article.status = 'scheduled'
        article.scheduledAt = op.at || now
        article.updatedAt = now
        receipts.push({ type: 'article.schedule', id: article.id, article })
        break
      }
      case 'article.unschedule': {
        const article = articleById(state, op.id)
        article.status = 'ready'
        article.scheduledAt = null
        article.updatedAt = now
        receipts.push({ type: 'article.unschedule', id: article.id, article })
        break
      }
      case 'article.cover': {
        const article = articleById(state, op.id)
        article.cover = op.cover || null
        article.updatedAt = now
        receipts.push({ type: 'article.cover', id: article.id, article })
        break
      }
      case 'idea.add': {
        const title = clampText(op.idea?.title, 120).trim()
        if (!title) throw invalid('选题标题不能为空')
        const idea = {
          id: newId('idea'),
          title,
          angle: clampText(op.idea?.angle, 240),
          audience: clampText(op.idea?.audience, 80),
          keywords: Array.isArray(op.idea?.keywords)
            ? op.idea.keywords.map(word => clampText(word, 16).trim()).filter(Boolean).slice(0, 6)
            : [],
          heat: Math.min(5, Math.max(1, Number(op.idea?.heat) || 3)),
          hot: clampText(op.idea?.hot, 24).trim(),
          status: IDEA_STATUS.includes(op.idea?.status) ? op.idea.status : 'open',
          source: clampText(op.idea?.source, 40),
          why: clampText(op.idea?.why, 240),
          createdAt: now,
          updatedAt: now,
        }
        state.ideas.unshift(idea)
        receipts.push({ type: 'idea.add', id: idea.id, idea })
        break
      }
      case 'idea.update': {
        const idea = ideaById(state, op.id)
        const patch = op.patch ?? {}
        if (patch.title != null) idea.title = clampText(patch.title, 120).trim()
        if (patch.angle != null) idea.angle = clampText(patch.angle, 240)
        if (patch.audience != null) idea.audience = clampText(patch.audience, 80)
        if (patch.why != null) idea.why = clampText(patch.why, 240)
        if (patch.keywords != null) {
          idea.keywords = Array.isArray(patch.keywords)
            ? patch.keywords.map(word => clampText(word, 16).trim()).filter(Boolean).slice(0, 6)
            : []
        }
        if (patch.heat != null) idea.heat = Math.min(5, Math.max(1, Number(patch.heat) || 3))
        if (patch.hot != null) idea.hot = clampText(patch.hot, 24).trim()
        if (patch.status != null && IDEA_STATUS.includes(patch.status)) idea.status = patch.status
        if (patch.source != null) idea.source = clampText(patch.source, 40)
        idea.updatedAt = now
        receipts.push({ type: 'idea.update', id: idea.id, idea })
        break
      }
      case 'idea.delete': {
        const index = state.ideas.findIndex(row => row.id === op.id)
        if (index < 0) throw invalid(`选题不存在：${op.id}`)
        const [idea] = state.ideas.splice(index, 1)
        receipts.push({ type: 'idea.delete', id: idea.id, idea })
        break
      }
      case 'idea.toArticle': {
        const idea = ideaById(state, op.id)
        const article = makeArticle({
          title: idea.title,
          digest: idea.angle,
          tags: idea.keywords,
          status: 'drafting',
        }, state.profile, now)
        state.articles.unshift(article)
        idea.status = 'used'
        idea.updatedAt = now
        receipts.push({ type: 'idea.toArticle', id: article.id, article, idea })
        break
      }
      case 'asset.add': {
        const name = clampText(op.asset?.name, 120).trim()
        if (!name) throw invalid('素材名不能为空')
        const asset = {
          id: newId('asset'),
          name,
          url: clean(op.asset?.url),
          kind: ASSET_KINDS.includes(op.asset?.kind) ? op.asset.kind : 'image',
          tags: Array.isArray(op.asset?.tags) ? op.asset.tags.slice(0, 6) : [],
          note: clampText(op.asset?.note, 200),
          width: Number(op.asset?.width) || 0,
          height: Number(op.asset?.height) || 0,
          createdAt: now,
        }
        state.assets.unshift(asset)
        receipts.push({ type: 'asset.add', id: asset.id, asset })
        break
      }
      case 'asset.delete': {
        const index = state.assets.findIndex(row => row.id === op.id)
        if (index < 0) throw invalid(`素材不存在：${op.id}`)
        const [asset] = state.assets.splice(index, 1)
        receipts.push({ type: 'asset.delete', id: asset.id, asset })
        break
      }
      case 'profile.update': {
        const patch = op.patch ?? {}
        state.profile = {
          ...state.profile,
          ...(patch.name != null ? { name: clampText(patch.name, 40) } : {}),
          ...(patch.handle != null ? { handle: clampText(patch.handle, 40) } : {}),
          ...(patch.intro != null ? { intro: clampText(patch.intro, 200) } : {}),
          ...(patch.audience != null ? { audience: clampText(patch.audience, 200) } : {}),
          ...(patch.vertical != null ? { vertical: clampText(patch.vertical, 80) } : {}),
        }
        receipts.push({ type: 'profile.update', profile: state.profile })
        break
      }
      case 'activeDna': {
        const id = op.id ?? null
        if (id && !state.dnAs.some(dna => dna.id === id)) throw invalid(`DNA 不存在：${id}`)
        state.activeDnaId = id
        receipts.push({ type: 'activeDna', id })
        break
      }
      case 'chat.add': {
        const message = {
          id: newId('msg'),
          role: op.message?.role === 'assistant' ? 'assistant' : 'user',
          text: clean(op.message?.text),
          at: now,
        }
        state.chat = [...state.chat, message].slice(-60)
        receipts.push({ type: 'chat.add', message })
        break
      }
      case 'chat.clear': {
        state.chat = []
        receipts.push({ type: 'chat.clear' })
        break
      }
      default:
        throw invalid(`未知操作：${op.type}`)
    }
  }
  return receipts
}

export function opLabel(ops) {
  const first = Array.isArray(ops) ? ops[0] : null
  if (!first) return '编辑'
  const map = {
    'article.add': '新建文章',
    'article.update': '修改文章',
    'article.delete': '删除文章',
    'article.publish': '标记发布',
    'article.schedule': '安排发布',
    'article.unschedule': '取消排期',
    'article.cover': '更换封面',
    'idea.add': '新增选题',
    'idea.update': '修改选题',
    'idea.delete': '删除选题',
    'idea.toArticle': '选题转文章',
    'asset.add': '添加素材',
    'asset.delete': '删除素材',
    'profile.update': '更新公众号资料',
    activeDna: '切换写作 DNA',
    'chat.add': '对话',
    'chat.clear': '清空对话',
  }
  return map[first.type] ?? '编辑'
}

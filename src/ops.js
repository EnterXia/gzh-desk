// 业务操作集中在一处：HTTP 层只做鉴权、解析和错误映射。
// 每个 op 返回一张 receipt，前端据此更新本地快照，避免整页刷新。
import { stages, stageFor } from '../shared/idea-library.js'
import { writingTopic } from '../shared/writing-topic.js'
import { charCount, qualityOf } from './dna-stats.js'
import { randomUUID } from 'node:crypto'

const invalid = message => Object.assign(new Error(message), { status: 400 })

export const ARTICLE_STATUS = ['draft', 'drafting', 'ready', 'review', 'published']
export const IDEA_STATUS = stages.map(([id])=>id)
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
  // 旧稿只有创建和最近更新时间，在下一次元数据变更前保留这两个时间。
  article.writingTimes ??= article.body?.trim() ? [article.createdAt, article.updatedAt].filter(Boolean) : []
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
    ...(input.topic ? {topic:writingTopic(input.topic)} : {}),
    title,
    digest: clampText(input.digest, 120),
    body: clean(input.body),
    writingTimes: clean(input.body).trim() ? [input.createdAt || now] : [],
    status: ARTICLE_STATUS.includes(input.status) ? input.status : 'drafting',
    column: clampText(input.column, 40),
    tags: Array.isArray(input.tags) ? input.tags.map(tag => clampText(tag, 20).trim()).filter(Boolean).slice(0, 6) : [],
    dnaId: input.dnaId ?? null,
    author: clampText(input.author || profile.name || '', 40),
    cover: input.cover ?? null,
    images: Array.isArray(input.images) ? input.images : [],
    metrics: input.metrics && typeof input.metrics === 'object' ? input.metrics : null,
    publishedAt: input.publishedAt ?? null,
    createdAt: input.createdAt || now,
    updatedAt: now,
  }
}

function patchArticle(article, patch) {
  const next = { ...article }
  if (patch.topic !== undefined) {
    const topic = writingTopic(patch.topic)
    const changed = JSON.stringify(topic) !== JSON.stringify(writingTopic(article.topic))
    if (changed && String(article.body ?? '').trim()) {
      throw invalid('正文已开始，热点已锁定；如需更换热点，请新建一篇文章')
    }
    next.topic = topic
    // 明确移除后不再被启动时的旧稿恢复逻辑带回。
    next.topicDetached = !topic
  }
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

// ---------- 助手结果留在文章上 ----------
// 生成过的结构、标题、摘要、初稿都存一份：下次打开文章直接看到上一次的结果，
// 想换一版再点「重新生成」，不再是一点就重跑一次模型。
export const ASSIST_TASKS = ['outline', 'title', 'digest', 'draft']
const ASSIST_DATA_MAX = 24_000
const ASSIST_TEXT_MAX = 60_000

function buildAssist(op) {
  const task = String(op.task ?? '')
  if (!ASSIST_TASKS.includes(task)) throw invalid(`不支持的助手任务：${task}`)
  if (!op.entry) return null
  const data = op.entry.data && typeof op.entry.data === 'object' && !Array.isArray(op.entry.data) ? op.entry.data : null
  const text = clampText(op.entry.text, ASSIST_TEXT_MAX)
  if (!data && !text.trim()) return null
  const packed = data ? JSON.stringify(data) : ''
  return {
    at: timestamp(),
    engine: op.entry.engine === 'local' ? 'local' : 'model',
    model: clampText(op.entry.model, 60),
    warning: clampText(op.entry.warning, 240),
    // 坏掉的或超大的结构化结果宁可丢，也不要撑爆 state.json。
    data: packed && packed.length <= ASSIST_DATA_MAX ? data : null,
    text,
  }
}

/**
 * Apply a batch of ops to a cloned state. Returns receipts plus the ids that
 * were created so the client can navigate to them.
 */
/** 选题的字段清洗只写一遍：新增、开始创作都从这里过，两边不会长歪。 */
const labels=value=>Array.isArray(value) ? [...new Set(value.map(tag=>clampText(tag,24).trim()).filter(Boolean))].slice(0,20) : []

function syncLinkedIdeas(state,article,now,detach=false) {
  for(const idea of state.ideas??[]) {
    if(idea.articleId!==article.id) continue
    if(detach) idea.articleId=null
    if(idea.status!=='archived') idea.status=detach?'open':stageFor(article)
    idea.updatedAt=now
  }
}

function buildIdea(input, now) {
  const title = clampText(input?.title, 120).trim()
  if (!title) throw invalid('选题标题不能为空')
  return {
    ...writingTopic(input),
    id: newId('idea'),
    tags:labels(input.tags), pinned:input.pinned===true,
    articleId:null,
    ...(input.tracking && {tracking:{
      sources:Array.isArray(input.tracking.sources)?input.tracking.sources.slice(0,32).map(id=>clampText(id,100)):[],sourceId:clampText(input.tracking.sourceId,100),
      stars:Number.isFinite(input.tracking.stars)?input.tracking.stars:null,
      rank:Number(input.tracking.rank)||null,
    }}),
    heat: Math.min(5, Math.max(1, Number(input?.heat) || 3)),
    status: IDEA_STATUS.includes(input?.status) ? input.status : 'open',
    createdAt: now,
    updatedAt: now,
  }
}

export function applyOps(state, ops, now = timestamp()) {
  if (!Array.isArray(ops)) throw invalid('ops 必须是数组')
  const receipts = []
  for (const op of ops) {
    if (!op || typeof op.type !== 'string') throw invalid('无效操作')
    switch (op.type) {
      case 'article.add': {
        const article = makeArticle(op.article ?? {}, state.profile, now)
        if (state.articles.some(row => row.id === article.id)) throw invalid('文章已存在，请刷新后重试')
        state.articles.unshift(article)
        receipts.push({ type: 'article.add', id: article.id, article })
        break
      }
      case 'article.update': {
        const article = articleById(state, op.id)
        if (op.expectedUpdatedAt != null && op.expectedUpdatedAt !== article.updatedAt) {
          throw invalid('文章已修改，未覆盖新内容。请先复制保留本地修改，再刷新核对最新稿件')
        }
        const before = article.updatedAt
        const next = patchArticle(article, op.patch ?? {})
        if (next.body !== article.body && next.body?.trim()) {
          const date = new Date(now).toDateString()
          next.writingTimes = [...article.writingTimes.filter(t => new Date(t).toDateString() !== date), now]
        }
        const statusChanged=article.status!==next.status
        const replaced=op.patch?.topic!==undefined && article.topic?.title!==next.topic?.title
        Object.assign(article, next, { updatedAt: now })
        if (replaced || statusChanged) syncLinkedIdeas(state,article,now,replaced)
        receipts.push({ type: 'article.update', id: article.id, article, before })
        break
      }
      case 'article.delete': {
        const index = state.articles.findIndex(row => row.id === op.id)
        if (index < 0) throw invalid(`文章不存在：${op.id}`)
        const [article] = state.articles.splice(index, 1)
        syncLinkedIdeas(state,article,now,true)
        receipts.push({ type: 'article.delete', id: article.id, article })
        break
      }
      case 'article.publish': {
        const article = articleById(state, op.id)
        article.status = 'published'
        syncLinkedIdeas(state,article,now)
        article.publishedAt = article.publishedAt || now
        article.updatedAt = now
        receipts.push({ type: 'article.publish', id: article.id, article })
        break
      }
      case 'article.cover': {
        const article = articleById(state, op.id)
        article.cover = op.cover || null
        article.updatedAt = now
        receipts.push({ type: 'article.cover', id: article.id, article })
        break
      }
      case 'article.assist': {
        const article = articleById(state, op.id)
        const entry = buildAssist(op)
        const assist = { ...(article.assist ?? {}) }
        if (entry) assist[op.task] = entry
        else delete assist[op.task]
        // 不动 updatedAt：正文没变，改的只是助手这次留下的结果。
        article.assist = assist
        receipts.push({ type: 'article.assist', id: article.id, article, task: op.task })
        break
      }
      case 'idea.add': {
        const idea = buildIdea(op.idea, now)
        state.ideas.unshift(idea)
        receipts.push({ type: 'idea.add', id: idea.id, idea })
        break
      }
      case 'idea.update': {
        const idea = ideaById(state, op.id)
        const patch = op.patch ?? {}
        if (patch.title != null) {
          const title=clampText(patch.title,120).trim()
          if(!title) throw invalid('选题标题不能为空')
          idea.title=title
        }
        if(patch.tags!=null) idea.tags=labels(patch.tags)
        if(patch.notes!=null) idea.notes=clampText(patch.notes,6000)
        if(typeof patch.pinned==='boolean') idea.pinned=patch.pinned
        if(patch.articleId!==undefined && patch.articleId!==idea.articleId) {
          const article=patch.articleId ? articleById(state,patch.articleId) : null
          idea.articleId=article?.id??null
          if (idea.status!=='archived') idea.status=article?stageFor(article):'open'
        }
        if (patch.angle != null) idea.angle = clampText(patch.angle, 400)
        if (patch.audience != null) idea.audience = clampText(patch.audience, 80)
        if (patch.why != null) idea.why = clampText(patch.why, 240)
        if (patch.keywords != null) {
          idea.keywords = Array.isArray(patch.keywords)
            ? patch.keywords.map(word => clampText(word, 16).trim()).filter(Boolean).slice(0, 6)
            : []
        }
        if (patch.heat != null) idea.heat = Math.min(5, Math.max(1, Number(patch.heat) || 3))
        if (patch.hot != null && patch.hot !== idea.hot) idea.hot = clampText(patch.hot, 24).trim()
        if (patch.status != null && IDEA_STATUS.includes(patch.status)) idea.status = patch.status
        if (patch.source != null) idea.source = clampText(patch.source, 40)
        idea.updatedAt = now
        receipts.push({ type: 'idea.update', id: idea.id, idea })
        break
      }
      case 'idea.merge': {
        const target=ideaById(state,op.id)
        const other=ideaById(state,op.from)
        if(target===other || other.status==='archived') throw invalid('请选择另一条未归档的选题')
        if(target.articleId && other.articleId && target.articleId!==other.articleId) throw invalid('两条选题已关联不同稿件，请先核对文章')
        const refs=[...(target.references??[]),...(other.references??[])]
        if (other.link && other.link!==target.link) refs.push({title:other.title,url:other.link,publishedAt:other.publishedAt})
        target.references=[...new Map(refs.filter(r=>r.url).map(r=>[r.url,r])).values()].slice(0,20)
        target.tags=labels([...(target.tags??[]),...(other.tags??[])])
        target.keywords=labels([...(target.keywords??[]),...(other.keywords??[])]).slice(0,6)
        // 不能把另一条热点的名次当成当前选题的收录基线。
        if (!target.tracking && other.tracking && target.link && target.link===other.link) target.tracking=other.tracking
        for (const field of ['angle','hot','why','audience','assessment','link','source']) {
          if (!target[field] && other[field]) target[field]=other[field]
        }
        target.pinned=Boolean(target.pinned || other.pinned)
        if(!target.articleId && other.articleId) {
          target.articleId=other.articleId
          target.status=other.status
        }
        target.updatedAt=now
        Object.assign(other,{mergedInto:target.id,status:'archived',pinned:false,updatedAt:now})
        receipts.push({type:op.type,id:target.id,idea:target})
        break
      }
      case 'idea.delete': {
        const index = state.ideas.findIndex(row => row.id === op.id)
        if (index < 0) throw invalid(`选题不存在：${op.id}`)
        const [idea] = state.ideas.splice(index, 1)
        receipts.push({ type: 'idea.delete', id: idea.id, idea })
        break
      }
      case 'idea.begin':
      case 'idea.toArticle': {
        let idea=op.type==='idea.toArticle' ? ideaById(state,op.id)
          : state.ideas.find(i=>i.title===op.idea?.title?.trim() && i.status!=='archived' &&
            (i.link||'')===(op.idea?.link||'') && (i.angle||'')===(op.idea?.angle||''))
        if (!idea) {
          idea=buildIdea(op.idea,now)
          state.ideas.unshift(idea)
        }
        let article=state.articles.find(row=>row.id===idea.articleId)
        if (!article) {
          article=makeArticle({title:idea.title,topic:idea,digest:idea.angle,tags:idea.keywords,status:'drafting'},state.profile,now)
          state.articles.unshift(article)
          Object.assign(idea,{articleId:article.id,status:'writing',updatedAt:now})
        }
        receipts.push({type:op.type,id:article.id,article,idea})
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
      case 'style.edit': {
        const dna = state.dnAs.find(row => row.id === op.id)
        if (!dna) throw invalid('风格档案不存在')
        if (dna.status === 'running') throw invalid('请等蒸馏完成后再保存')
        if (!['l1','l2','l3','l4','l5','l6','writing'].includes(op.key)) throw invalid('未知的风格分层')
        const layer = dna.layers?.[op.key]
        if (!layer || op.expectedUpdatedAt !== layer.updatedAt || op.original !== layer.markdown) {
          throw invalid('这份内容已更新，请先复制你的修改，再重新打开核对')
        }
        if (op.restore) {
          if (!layer.generated) throw invalid('没有可用的生成版')
          dna.layers[op.key] = { ...layer.generated, updatedAt:now }
        } else {
          if (typeof op.markdown !== 'string' || !op.markdown.trim()) throw invalid('内容不能为空')
          const markdown = clean(op.markdown)
          dna.layers[op.key] = {
            markdown, chars:charCount(markdown), engine:'manual', updatedAt:now,
            generated:layer.generated ?? layer,
          }
        }
        dna.updatedAt = now
        dna.quality = qualityOf({ ...dna, sources:dna.sources ?? [], writing:dna.layers.writing?.markdown ?? '' })
        receipts.push({ type:op.type, id:dna.id, key:op.key })
        break
      }
      case 'activeDna': {
        const id = op.id ?? null
        if (id && !state.dnAs.some(dna => dna.id === id)) throw invalid(`风格档案不存在：${id}`)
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
    'article.cover': '更换封面',
    'article.assist': '保存助手结果',
    'idea.add': '新增选题',
    'idea.update': '修改选题',
    'idea.delete': '删除选题',
    'idea.merge':'合并选题',
    'idea.toArticle': '选题转文章',
    'idea.begin': '开始创作',
    'asset.add': '添加素材',
    'asset.delete': '删除素材',
    'profile.update': '更新公众号资料',
    'style.edit': '编辑风格档案',
    activeDna: '切换风格档案',
    'chat.add': '对话',
    'chat.clear': '清空对话',
  }
  return map[first.type] ?? '编辑'
}

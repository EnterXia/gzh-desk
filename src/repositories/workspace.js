import { applyOps, opLabel } from '../ops.js'
import { articleDna, writingRevision } from '../../shared/writing-style.js'
import { editBlankDraft } from '../../shared/blank-draft.js'
import { fail } from '../errors.js'

// 跨文章、选题和风格档案的操作必须在同一个 Store 事务里执行。
export class WorkspaceRepository {
  constructor(store) {
    this.store = store
  }

  read() {
    return this.store.read()
  }

  history() {
    const history = this.store.history()
    return { canUndo: !!history.undo.length, canRedo: !!history.redo.length, history }
  }

  restore(direction) {
    return direction === 'undo' ? this.store.undo() : this.store.redo()
  }

  clearDemo() {
    return this.store.mutate('清除示例内容', draft => {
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
  }

  async dna(id) {
    const row = (await this.read()).dnAs.find(dna => dna.id === id)
    if (!row) throw fail(404, '风格档案不存在')
    return row
  }

  async articleContext(id, pending, revision) {
    const state = await this.store.read()
    const saved = state.articles.find(row => row.id === id)
    if (pending && (saved || pending.id !== id || !/^art_[0-9a-f-]{36}$/.test(id))) {
      throw fail(409, '临时稿件已变化，请刷新')
    }
    const article = saved ?? pending
    if (!article) throw fail(404, '文章不存在')
    if (revision !== undefined && revision !== writingRevision(article, articleDna(state, article))) {
      throw fail(409, '稿件或风格档案已变化，请刷新后重新成文')
    }
    return { article, profile: state.profile }
  }

  async article(id, pending, revision) {
    return (await this.articleContext(id, pending, revision)).article
  }

  /** @param {object[]} ops @param {{label?: string, undoable?: boolean}} [options] */
  execute(ops, { label, undoable = true } = {}) {
    return this.store.mutate(typeof label === 'string' ? label : opLabel(ops), draft => {
      const receipts = applyOps(draft, ops)
      return { receipts, state: draft }
    }, { undoable })
  }

  saveWriting(article, pending, revision, ops, label, signal) {
    return this.store.mutate(label, state => {
      signal.throwIfAborted()
      const saved = state.articles.find(row => row.id === article.id)
      if (pending ? saved : !saved) throw fail(409, '稿件已变化，未写入成稿')
      const current = saved ?? article
      const dna = articleDna(state, current)
      if (revision !== writingRevision(current, dna)) {
        throw fail(409, '稿件或风格档案已变化，未覆盖新内容')
      }
      const changes = pending ? editBlankDraft(article, ops).ops : ops
      applyOps(state, changes)
    })
  }
}

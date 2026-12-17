const untitled = '未命名文章'

export function hasContent(article) {
  const title = article.title?.trim()
  return Boolean((title && title !== untitled) || article.body?.trim() ||
    article.digest?.trim() || article.cover || article.images?.length)
}

export function blankDraft(input) {
  const now = new Date().toISOString()
  return {
    status:'drafting', body:'', digest:'', tags:[], column:'', dnaId:null,
    ...input, title:untitled, id:'art_' + crypto.randomUUID(),
    createdAt:now, updatedAt:now,
  }
}

// 临时稿不进文章列表。第一次有内容时，正文和助手结果在同一笔操作里写入。
export function editBlankDraft(draft, ops) {
  const next = {...draft, assist:{...draft.assist}}
  for (const op of ops) {
    if (op.id !== draft.id || (op.expectedUpdatedAt != null && op.expectedUpdatedAt !== draft.updatedAt))
      throw Error('稿件已变化，请重新打开')
    switch (op.type) {
      case 'article.update': Object.assign(next,op.patch); break
      case 'article.cover': next.cover = op.cover; break
      case 'article.assist':
        if (op.entry) next.assist[op.task] = op.entry
        else delete next.assist[op.task]
        break
      default: throw Error('请先填写文章内容')
    }
  }
  if (!hasContent(next)) return { draft:next }
  const { assist, ...article } = next
  article.title = article.title.trim() || untitled
  return { ops:[
    {type:'article.add',article},
    ...Object.entries(assist).map(([task,entry])=>({type:'article.assist',id:article.id,task,entry})),
  ] }
}

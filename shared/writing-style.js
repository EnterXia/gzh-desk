// 编辑器和宿主使用相同的选择顺序，不能随意取列表中的第一位作者。
export function articleDna(state, article) {
  const list = state?.dnAs ?? []
  return list.find(row => row.id === article.dnaId) ?? list.find(row => row.id === state?.activeDnaId) ?? null
}

export function hasStyle(dna) {
  return Object.values(dna?.layers ?? {}).some(layer => layer?.markdown?.trim())
}

export function writingRevision(article, dna) {
  return JSON.stringify([article.updatedAt, dna?.id, dna?.updatedAt])
}

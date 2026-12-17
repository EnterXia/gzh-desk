import { isDeepStrictEqual } from 'node:util'

// JSON 对象只存变化的字段。列表增删和长正文编辑只保留中间变化的区间。
function range(before, after, equal) {
  let start = 0
  let end = 0
  const limit = Math.min(before.length, after.length)
  while (start < limit && equal(before[start], after[start])) start++
  while (end < limit - start && equal(before.at(-1 - end), after.at(-1 - end))) end++
  return {
    start,
    before: before.slice(start, before.length - end),
    after: after.slice(start, after.length - end),
  }
}

export function changesBetween(before, after) {
  const changes = []
  function visit(a, b, path) {
    if (a === b) return
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) {
        changes.push({ path, ...range(a, b, isDeepStrictEqual) })
      } else {
        for (let i = 0; i < a.length; i++) {
          if (a[i] === b[i]) continue
          // 后台插入记录后下标可能改变，按稳定 ID 定位原稿。
          const id = a[i]?.id
          const key = typeof id === 'string' && id === b[i]?.id ? { id, index: i } : i
          visit(a[i], b[i], [...path, key])
        }
      }
      return
    }
    if (a && b && typeof a === 'object' && typeof b === 'object' &&
        !Array.isArray(a) && !Array.isArray(b)) {
      for (const key of Object.keys(a)) {
        if (!Object.hasOwn(b, key)) changes.push({ path: [...path, key], before: a[key] })
        else if (a[key] !== b[key]) visit(a[key], b[key], [...path, key])
      }
      for (const key of Object.keys(b)) {
        if (!Object.hasOwn(a, key)) changes.push({ path: [...path, key], after: b[key] })
      }
      return
    }
    if (typeof a === 'string' && typeof b === 'string' && a.length + b.length > 1024) {
      changes.push({ path, ...range(a, b, Object.is) })
    } else {
      changes.push({ path, before: a, after: b })
    }
  }
  visit(before, after, [])
  // 隔离回执和历史中引用的新增、删除对象。
  return structuredClone(changes)
}

export function applyChanges(state, changes, side) {
  const next = structuredClone(state)
  for (const change of changes) {
    const { path, start } = change
    let parent = next
    for (const part of path.slice(0, -1)) {
      let key = part
      if (typeof part === 'object') {
        key = parent?.[part.index]?.id === part.id
          ? part.index
          : parent?.findIndex(row => row?.id === part.id)
      }
      if (!parent || !Object.hasOwn(parent, key)) throw new Error('工作台数据已变化，无法恢复历史')
      parent = parent[key]
    }
    const key = path.at(-1)
    if (!Object.hasOwn(change, side)) {
      delete parent[key]
      continue
    }
    let value = structuredClone(change[side])
    if (start !== undefined) {
      const current = parent[key]
      const removed = change[side === 'before' ? 'after' : 'before']
      if (!isDeepStrictEqual(current.slice(start, start + removed.length), removed)) {
        throw new Error('工作台数据已变化，无法恢复历史')
      }
      value = current.slice(0, start).concat(value, current.slice(start + removed.length))
    }
    Object.defineProperty(parent, key, { value, enumerable: true, writable: true, configurable: true })
  }
  return next
}

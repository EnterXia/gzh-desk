// 每个编辑器实例独享队列。只采用服务端确认的版本，失败后保留原版本供重试。
/**
 * @typedef {import('../../../shared/contracts/writing').Article} Article
 * @param {string} version
 * @param {import('../../../shared/contracts/writing').Write} write
 */
export function createSaveQueue(version, write) {
  let tail = Promise.resolve()
  let pending = 0
  /** @type {{key: string, promise: Promise<Article | undefined>} | null} */
  let last = null
  return {
    /** @param {string} next */
    sync(next) {
      if (!pending) version = next
    },
    get pending() { return pending },
    /**
     * @param {import('../../../shared/contracts/writing').Patch} patch
     * @param {string} [label]
     */
    save(patch, label) {
      const key = JSON.stringify(patch)
      if (last?.key === key) return last.promise
      pending++
      const promise = tail.then(async () => {
        const receipts = await write(patch, version, label)
        const article = receipts.find(row => row.article)?.article
        if (article) version = article.updatedAt
        return article
      }).finally(() => {
        pending--
        if (last?.promise === promise) last = null
      })
      last = { key, promise }
      tail = promise.then(() => {}, () => {})
      return promise
    },
  }
}

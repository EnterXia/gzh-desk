// 与文章和撤销栈分开。IndexedDB 的同表读写事务按创建顺序执行。
let opening
function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('gzh-desk-editorial', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('runs')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  }))
}
export async function journal(id, value) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('runs', value === undefined ? 'readonly' : 'readwrite')
    const rows = tx.objectStore('runs')
    const req = value === undefined ? rows.get(id) : value === null ? rows.delete(id) : rows.put(value, id)
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}

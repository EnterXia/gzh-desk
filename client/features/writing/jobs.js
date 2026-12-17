import { readStatus } from './job-status.ts'
import { getSnapshot, refreshState, request, setDesk, toast } from '../../desk.js'
import { journal } from '../../journal.js'

// 跟踪器独立于 React 生命周期。浏览器只保存待重连的 ID，任务由宿主运行。
const watches = new Map()
const key = 'gzh-desk.writing.'
const endpoint = id => 'writing/status?id=' + encodeURIComponent(id)

function remember(id, keep) {
  try {
    if (keep) localStorage.setItem(key + id, '1')
    else localStorage.removeItem(key + id)
  } catch {}
}

function update(id, job) {
  setDesk(state => {
    const writingJobs = { ...state.writingJobs }
    if (job) writingJobs[id] = job
    else delete writingJobs[id]
    return { writingJobs }
  })
}

export async function loadWriting(id) {
  const current = getSnapshot().writingJobs?.[id]
  if (current) return current.session
  const remote = readStatus(await request(endpoint(id)))
  if (remote.active) { watch(id, remote); return remote.session }
  const local = await journal(id).catch(() => null)
  if (local?.adopted && local.runId === remote.runId) return local
  return remote.session ?? local
}

export async function startWriting(id, pending, base, keepBody) {
  // 续写直接引用宿主保存的检查点，避免把整份交稿记录和附件再次上传。
  if (base.runId && !base.finishOnly) {
    base = { schema: 1, runId: base.runId, revision: base.revision, steps: {}, approved: [] }
  }
  const job = readStatus(await request('writing/start', { method: 'POST', body: { id, pending, base, keepBody } }))
  watch(id, job)
  return job.session
}

export function clearWritingWatch(id) {
  watches.delete(id)
  remember(id, false)
  update(id, null)
}

export function stopWriting(id) {
  const runId = getSnapshot().writingJobs?.[id]?.runId
  return request('writing/stop', { method: 'POST', body: { id, runId } })
    .catch(error => toast(error.message, 'error'))
}

export function reconnectWriting(ids = []) {
  const pending = new Set(ids)
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith(key)) pending.add(name.slice(key.length))
  } catch {}
  for (const id of pending) if (!watches.has(id)) watch(id)
}

function watch(id, initial) {
  const token = {}
  watches.set(id, token)
  remember(id, true)
  let cursor = ''
  let warned = false
  const poll = async () => {
    if (watches.get(id) !== token) return
    try {
      const job = readStatus(await request(endpoint(id) + '&cursor=' + encodeURIComponent(cursor)))
      if (watches.get(id) !== token) return
      if (job.session) {
        const session = { ...job.session, runId: job.runId }
        const done = session.phase === 'done'
        if (done && getSnapshot().writingJobs?.[id]?.session.phase !== 'done') await refreshState()
        if (watches.get(id) !== token) return
        if (!job.active) {
          await journal(id, session).catch(() => toast('无法缓存协作记录', 'warn'))
          if (job.warning) toast('协作记录写入失败：' + job.warning, 'warn')
          if (done) toast('成稿已保存，可在全部文章中查看')
          if (session.phase === 'error') toast(session.error, 'error')
        }
        if (watches.get(id) !== token) return
        update(id, { ...job, session })
        cursor = job.cursor
      }
      if (!job.active) {
        watches.delete(id)
        if (!job.session) update(id, null)
        remember(id, Boolean(job.pending))
        if (!job.pending) {
          // 先通知当前编辑器终态，再释放完整的调用记录。
          setTimeout(() => {
            if (!watches.has(id) && getSnapshot().writingJobs?.[id]?.runId === job.runId) update(id, null)
          }, 1500)
        }
        return
      }
      warned = false
    } catch (error) {
      if (!warned) toast('协作状态暂时不可用，正在重连：' + error.message, 'warn')
      warned = true
    }
    setTimeout(poll, warned ? 4000 : 900)
  }
  if (initial) {
    update(id, initial)
    cursor = initial.cursor
  }
  void poll()
}

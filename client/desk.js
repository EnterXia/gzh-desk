import { blankDraft, editBlankDraft, hasContent } from './blank-draft.js'
import { journal } from './journal.js'
// 公众号工作台的浏览器状态层。只做三件事：请求 host、保存快照、把状态变化推给 React。
import React from 'react'

const BASE = 'gzh-desk/'
const listeners = new Set()

const initial = {
  ready: false,
  loading: true,
  error: '',
  state: null,
  view: 'office',
  activeArticleId: null,
  pendingArticle: null,
  officeLocked: false,
  writingJobs: {},
  officeVisit: 0,
  selectedDnaId: null,
  model: null,
  modelOk: null,
  modelError: null,
  canUndo: false,
  canRedo: false,
  history: [],
  settings: null,
  models: null,
  exportDir: '',
  busy: '',
  toasts: [],
  dnaJobs: {},
}

let snapshot = { ...initial }
let toastSeq = 0
const dnaPollers = new Set()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSnapshot() {
  return snapshot
}

export function setDesk(patch) {
  snapshot = { ...snapshot, ...(typeof patch === 'function' ? patch(snapshot) : patch) }
  const pending = snapshot.pendingArticle
  if (pending && (snapshot.activeArticleId !== pending.id || snapshot.view !== 'write' ||
      snapshot.state?.articles.some(row=>row.id === pending.id))) {
    snapshot = {...snapshot, pendingArticle:null}
  }
  emit()
}

export function useDesk() {
  return React.useSyncExternalStore(subscribe, getSnapshot)
}

export function toast(text, kind = 'info') {
  const id = ++toastSeq
  setDesk(s => ({ toasts: [...s.toasts.filter(row => row.id !== id - 6), { id, text, kind }] }))
  setTimeout(() => setDesk(s => ({ toasts: s.toasts.filter(row => row.id !== id) })), 4200)
}

/**
 * @param {string} path
 * @param {{method?: string, body?: unknown, raw?: BodyInit, headers?: Record<string,string>, signal?: AbortSignal}} [options]
 */
export async function request(path, { method = 'GET', body, raw, headers, signal } = {}) {
  const init = { method, signal, headers: { ...(headers ?? {}) }, credentials: 'same-origin' }
  if (raw !== undefined) init.body = raw
  else if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const response = await fetch(BASE + path, init)
  const text = await response.text()
  let data = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text.slice(0, 300) }
    }
  }
  if (!response.ok) {
    const error = new Error(data.error || `请求失败（${response.status}）`)
    error.status = response.status
    error.data = data
    throw error
  }
  return data
}

export async function loadDesk() {
  setDesk({ loading: true, error: '' })
  try {
    const data = await request('state')
    setDesk(s => {
      const state = data.state
      const activeArticleId = (s.pendingArticle || state.articles.some(row => row.id === s.activeArticleId))
        ? s.activeArticleId
        : null
      const selectedDnaId = state.dnAs.some(row => row.id === s.selectedDnaId)
        ? s.selectedDnaId
        : null
      return {
        ready: true,
        loading: false,
        state,
        activeArticleId,
        selectedDnaId,
        model: data.model,
        modelOk: data.modelOk,
        modelError: data.modelError,
        canUndo: Boolean(data.canUndo),
        canRedo: Boolean(data.canRedo),
        history: data.history ?? [],
        exportDir: data.exportDir ?? '',
      }
    })
    return data.writingJobs
  } catch (error) {
    setDesk({ loading: false, error: error.message })
  }
}

async function applyStateResult(data) {
  if (data.state) {
    setDesk({ state: data.state })
  }
  if (data.canUndo !== undefined || data.canRedo !== undefined) {
    setDesk({ canUndo: Boolean(data.canUndo), canRedo: Boolean(data.canRedo) })
  }
  if (data.history) setDesk({ history: data.history })
}

export async function dispatchOps(ops, { label, undoable = true } = {}) {
  const data = await request('ops', { method: 'POST', body: { ops, label, undoable } })
  await applyStateResult(data)
  return data.receipts ?? []
}

export async function undo() {
  try {
    const data = await request('undo', { method: 'POST' })
    await applyStateResult(data)
    toast('已撤销上一步')
  } catch (error) {
    toast(error.message, 'error')
  }
}

export async function redo() {
  try {
    const data = await request('redo', { method: 'POST' })
    await applyStateResult(data)
    toast('已重做')
  } catch (error) {
    toast(error.message, 'error')
  }
}

export async function refreshState() {
  const data = await request('state')
  await applyStateResult(data)
  setDesk({ model: data.model, modelOk: data.modelOk, modelError: data.modelError })
}

export async function loadSettings() {
  const data = await request('settings')
  setDesk({ settings: data, exportDir: data.exportDirResolved ?? data.exportDir ?? '' })
  return data
}

export async function saveSettings(patch) {
  const data = await request('settings', { method: 'POST', body: patch })
  setDesk({ settings: data, exportDir: data.exportDirResolved ?? data.exportDir ?? '' })
  await refreshState()
  toast('设置已保存')
  return data
}

export async function saveTopicFeedback({title,keywords},action,dnaId) {
  const data=await request('topics/feedback',{method:'POST',body:{title,keywords,action,dnaId}})
  setDesk(current=>({settings:{...current.settings,feedback:data.feedback}}))
}

export async function topicsStatus() {
  return request('topics/status')
}

/** 某个方向今天扫到的结果（手动或自动都一样），工作台重开也能看到。 */
export async function radarLatest(direction,keywords) {
  const params=new URLSearchParams()
  if(direction) params.set('direction',direction)
  if(keywords!=null) params.set('keywords',keywords)
  return request('topics/latest?'+params)
}

/** 扫一轮热点发现。不传 count 就用设置里的候选数；历史和话题库分别保存。 */
export async function runDiscovery({ direction, count, keywords, force=false } = {}) {
  return request('topics/discover', {
    method: 'POST',
    body: {
      ...(direction ? { direction } : {}),
      ...(count ? { count } : {}),
      force, ...(typeof keywords === 'string' ? { keywords } : {}),
    },
  })
}

export async function loadBoard(id, query = '', force=false) {
  try {
    return await request(`topics/board?id=${encodeURIComponent(id)}&q=${encodeURIComponent(query)}&force=${force ? 1 : 0}`)
  } catch (error) {
    // 桌面端可能只刷新了前端。旧试抓接口会按方向重排样本，不能标为原榜排名。
    if (query || error.status !== 404 || error.message !== '接口不存在') throw error
    const notice = '当前后台尚未加载分榜接口。请完全退出并重新打开 DeepSeek Harness，恢复完整榜单和分页。'
    const probe = await probeTopicSource({ id }).catch(() => null)
    if (!probe?.samples?.length) throw new Error(notice)
    return { items: probe.samples, preview: true, notice }
  }
}

/** 热点源清单：内置源的开关、自定义源、上限。 */
export async function loadTopicSources() {
  return request('topics/sources')
}

/**
 * 试抓一个源。传 source 试草稿（还没保存的），传 id 试已经存过的。
 * 返回 { ok, count, samples, error }——页面先把前几条亮出来，再决定要不要保存。
 */
export async function probeTopicSource({ source, id } = {}) {
  return request('topics/sources/probe', {
    method: 'POST',
    body: { ...(source ? { source } : {}), ...(id ? { id } : {}) },
  })
}

export async function loadModels(force = false) {
  if (snapshot.models && !force) return snapshot.models
  const data = await request('models')
  setDesk({ models: data })
  return data
}

// 失焦、快捷键和自动保存可能重叠，首笔创建完成后才能继续更新同一稿件。
let firstSave
export async function saveArticleOps(ops, options) {
  const id = ops[0]?.id
  if (firstSave && firstSave.id === id) await firstSave.promise
  const pending = snapshot.pendingArticle
  if (!pending || pending.id !== id) return dispatchOps(ops, options)
  const result = editBlankDraft(pending, ops)
  if (result.draft) {
    setDesk({pendingArticle:result.draft})
    return []
  }
  const promise = dispatchOps(result.ops, {label:'新建文章'})
  firstSave = {id,promise}
  try { return await promise }
  finally { if (firstSave?.promise === promise) firstSave = null }
}

export async function createArticle(input) {
  if (snapshot.view === 'write' && snapshot.officeLocked) throw Error('请等稿件保存或停止当前协作后再新建')
  if (!hasContent(input)) {
    if (snapshot.pendingArticle) return snapshot.pendingArticle
    const draft = blankDraft(input)
    setDesk({pendingArticle:draft, activeArticleId:draft.id, view:'write'})
    return draft
  }
  const receipts = await dispatchOps([{ type: 'article.add', article: input }], { label: '新建文章' })
  const receipt = receipts.find(row => row.type === 'article.add')
  if (receipt?.id) setDesk({ activeArticleId: receipt.id, view: 'write' })
  return receipt?.article
}

export async function deleteArticle(id) {
  await dispatchOps([{ type: 'article.delete', id }], { label: '删除文章' })
  await journal(id,null).catch(()=>{})
  if (snapshot.activeArticleId === id) setDesk({ activeArticleId:null })
}

export async function patchArticle(id, patch, label = '保存文章', expectedUpdatedAt) {
  return saveArticleOps([{ type: 'article.update', id, patch, expectedUpdatedAt }], { label })
}

export async function uploadImage(file) {
  const data = await request('upload', {
    method: 'POST',
    raw: file,
    headers: { 'content-type': file.type || 'application/octet-stream' },
  })
  return data
}

export async function chatTurn(payload, signal) {
  const pending = snapshot.pendingArticle
  if (pending && payload.articleId === pending.id) {
    payload = {...payload, pendingArticle:{topic:pending.topic,dnaId:pending.dnaId, column:pending.column, tags:pending.tags}}
  }
  return request('chat', { method: 'POST', body: payload, signal })
}

export async function previewArticle(id) {
  return request(`article/preview?id=${encodeURIComponent(id)}`)
}

export async function copyArticle(id, plainText = '') {
  const data = await previewArticle(id)
  const html = data.html
  const holder = document.createElement('div')
  holder.innerHTML = html
  holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:600px'
  document.body.appendChild(holder)
  const plain = String(plainText || holder.innerText || holder.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
  holder.remove()
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })])
      return { ok: true, html }
    }
  } catch {
    // 退回复制纯文本或 execCommand
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(plain)
      return { ok: true, plain, html }
    }
  } catch {}
  const box = document.createElement('div')
  box.contentEditable = 'true'
  box.innerHTML = html
  box.style.cssText = 'position:fixed;left:-9999px;top:0;width:600px;white-space:normal'
  document.body.appendChild(box)
  const range = document.createRange()
  range.selectNodeContents(box)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  let copied = false
  try { copied = document.execCommand('copy') } catch {}
  selection?.removeAllRanges()
  box.remove()
  if (!copied) throw new Error('浏览器没有允许写入剪贴板，请打开预览手动复制')
  return { ok: true, plain, html, legacy: true }
}

export async function exportArticle(id, reveal = false) {
  const data = await request('article/export', { method: 'POST', body: { id, reveal } })
  toast(reveal ? '已导出并打开文件夹' : '已导出')
  return data
}

export async function revealPath(path) {
  return request('reveal', { method: 'POST', body: { path } })
}

export async function createDna(payload) {
  const data = await request('dna/create', { method: 'POST', body: payload })
  setDesk({ state: data.state, selectedDnaId: null })
  return data.dna
}

export async function addDnaSources(id, sources) {
  const data = await request('dna/sources/add', { method: 'POST', body: { id, sources } })
  setDesk({ state: data.state })
  return data
}

export async function removeDnaSource(id, sourceId) {
  const data = await request('dna/sources/remove', { method: 'POST', body: { id, sourceId } })
  setDesk({ state: data.state })
  return data
}

export async function classifyDomain(id) {
  try {
    const data = await request('dna/domain', { method:'POST', body:{id} })
    setDesk({state:data.state})
    return data.domain
  } catch (error) {
    if (error.status === 404 && error.message === '接口不存在') {
      throw new Error('插件后台尚未加载领域归纳接口。请完全退出并重新打开 DeepSeek Harness，若仍报错请更新插件。')
    }
    throw error
  }
}

export async function reanalyzeDna(id) {
  const data = await request('dna/reanalyze', { method: 'POST', body: { id } })
  setDesk({ state: data.state })
  return data
}

export async function deleteDna(id) {
  const data = await request('dna/delete', { method: 'POST', body: { id } })
  setDesk({ state: data.state, selectedDnaId: null })
}

export async function clearDemo() {
  const data = await request('workspace/clear-demo', { method: 'POST' })
  setDesk(s => ({
    state: data.state,
    activeArticleId: null,
    selectedDnaId: null,
    canUndo: Boolean(data.canUndo),
    canRedo: Boolean(data.canRedo),
    history: data.history ?? s.history,
  }))
  return data
}

export function pollDna(id) {
  if (dnaPollers.has(id)) return
  dnaPollers.add(id)
  setDesk(s => ({ dnaJobs: { ...s.dnaJobs, [id]: { ...(s.dnaJobs[id] || {}), status: 'running', stage: 'prepare' } } }))
  const tick = async () => {
    try {
      const data = await request(`dna/status?id=${encodeURIComponent(id)}`)
      const status = data.status
      setDesk(s => ({ dnaJobs: { ...s.dnaJobs, [id]: status } }))
      if (status.status === 'running') {
        setTimeout(tick, 1600)
        return
      }
      dnaPollers.delete(id)
      await loadDesk()
      if (status.status === 'failed' || status.status === 'error') {
        toast(status.error || '蒸馏失败', 'error')
      } else if (status.status === 'cancelled') {
        toast('已取消蒸馏，已完成的层会保留')
      } else if (status.warnings?.length) {
        const raw = String(status.warnings[0].message || '').split('；')[0]
        const reason = /no API key/i.test(raw)
          ? '未配置模型 API Key，请在 DSH「设置 → 模型」填入后重试'
          : raw.slice(0, 90)
        toast(`部分阶段未调用模型，已保留本地统计：${reason}`, 'error')
      } else if (status.status === 'ready' || status.status === 'done') {
        toast('风格档案已更新')
      }
    } catch (error) {
      dnaPollers.delete(id)
      setDesk(s => ({ dnaJobs: { ...s.dnaJobs, [id]: { status: 'error', error: error.message } } }))
      toast(`读取蒸馏进度失败：${error.message}`, 'error')
    }
  }
  tick()
}

export async function runDna(id, stages = null) {
  const data = await request('dna/run', { method: 'POST', body: stages?.length ? { id, stages } : { id } })
  setDesk(s => ({ dnaJobs: { ...s.dnaJobs, [id]: data.status } }))
  pollDna(id)
  return data.status
}

export async function cancelDna(id) {
  await request('dna/cancel', { method: 'POST', body: { id } })
  toast('已请求取消，当前阶段完成后停止')
  pollDna(id)
}

export async function exportDna(id, reveal = false) {
  const data = await request('dna/export', { method: 'POST', body: { id, reveal } })
  toast(reveal ? '已导出并打开文件夹' : '已导出')
  return data
}

export function articleById(id = snapshot.activeArticleId) {
  return snapshot.pendingArticle && snapshot.pendingArticle.id === id ? snapshot.pendingArticle : snapshot.state?.articles.find(row => row.id === id) ?? null
}

export function dnaById(id = snapshot.selectedDnaId) {
  return snapshot.state?.dnAs.find(row => row.id === id) ?? null
}

export function openArticle(id) {
  if (snapshot.view === 'write' && snapshot.officeLocked) return toast('请等稿件保存或停止当前协作后再切换')
  setDesk({ activeArticleId: id, view: 'write' })
}

export function openDna(id) {
  setDesk({ selectedDnaId: id, view: 'dna' })
}

export function setView(view) {
  if (snapshot.view === 'write' && snapshot.officeLocked) {
    toast('请等稿件保存或停止当前协作后再切换')
    return
  }
  if (view === 'write' || view === 'office') {
    setDesk(s=>({view,activeArticleId:null,officeVisit:s.officeVisit+1}))
  } else if (view === 'dna') openDna(null)
  else setDesk({ view })
}

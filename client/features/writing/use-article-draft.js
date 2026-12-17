import React from 'react'
import { patchArticle, toast } from '../../desk.js'
import { createSaveQueue } from './save-queue.js'

// Editor 以 article.id 为 key，切稿时草稿、定时器与版本队列一起重建。
export function useArticleDraft(article, editor) {
  const [title, setTitle] = React.useState(article.title)
  const [body, setBody] = React.useState(article.body)
  const [digest, setDigest] = React.useState(article.digest ?? '')
  const [column, setColumn] = React.useState(article.column ?? '')
  const [tags, setTags] = React.useState((article.tags ?? []).join('、'))
  const [dnaId, setDnaId] = React.useState(article.dnaId ?? '')
  const [saveState, setSaveState] = React.useState('saved')
  const [savedAt, setSavedAt] = React.useState(new Date(article.updatedAt))
  const lastSaved = React.useRef({
    title: article.title, body: article.body, digest: article.digest ?? '',
    column: article.column ?? '', tags: (article.tags ?? []).join('、'), dnaId: article.dnaId ?? '',
  })

  const [queue] = React.useState(() => createSaveQueue(article.updatedAt,
    (patch, version, label) => patchArticle(article.id, patch, label, version)))
  const timer = React.useRef(null)
  const draftRequest = React.useRef(null)
  const current = { title, body, digest, column, tags, dnaId }
  const latest = React.useRef(current)
  React.useLayoutEffect(() => { latest.current = current })

  // 撤销、外部修改或另一处打开同一篇时，把变化同步回编辑器；本地有未保存输入时不覆盖。
  const draftPatch = () => ({
    title, body, digest, column,
    tags: tags.split(/[、,，\s]+/).map(word => word.trim()).filter(Boolean).slice(0, 6),
    dnaId: dnaId || null,
  })

  React.useEffect(() => {
    const last = lastSaved.current
    const localClean = sameDraft(current, last)
    const externalChanged = title !== article.title || body !== article.body || digest !== (article.digest ?? '') ||
      column !== (article.column ?? '') || tags !== (article.tags ?? []).join('、') || dnaId !== (article.dnaId ?? '')
    if (!localClean || queue.pending) return
    queue.sync(article.updatedAt)
    if (!externalChanged) return
    setTitle(article.title)
    setBody(article.body)
    setDigest(article.digest ?? '')
    setColumn(article.column ?? '')
    setTags((article.tags ?? []).join('、'))
    setDnaId(article.dnaId ?? '')
    lastSaved.current = {
      title: article.title, body: article.body, digest: article.digest ?? '',
      column: article.column ?? '', tags: (article.tags ?? []).join('、'), dnaId: article.dnaId ?? '',
    }
  }, [article.updatedAt])

  const saveNow = async (patch = {}) => {
    clearTimeout(timer.current)
    const payload = { ...draftPatch(), ...patch }
    const snapshot = { ...current, dnaId: payload.dnaId ?? '' }
    setSaveState('saving')
    const request = queue.save(payload)
    draftRequest.current = request
    try {
      await request
      lastSaved.current = snapshot
      setSavedAt(new Date())
      if (draftRequest.current === request) setSaveState(sameDraft(latest.current, snapshot) ? 'saved' : 'dirty')
    } catch (error) {
      if (draftRequest.current === request) setSaveState('error')
      throw error
    } finally {
      if (draftRequest.current === request) draftRequest.current = null
    }
  }

  React.useEffect(() => {
    if (sameDraft(current, lastSaved.current) && !draftRequest.current) {
      setSaveState('saved')
      return
    }
    setSaveState('dirty')
    timer.current = setTimeout(() => {
      if (sameDraft(latest.current, lastSaved.current) && !draftRequest.current) return
      saveNow().catch(error => toast(`保存失败：${error.message}`, 'error'))
    }, 900)
    return () => clearTimeout(timer.current)
  }, [title, body, digest, column, tags, dnaId])

  const flush = () => {
    if (saveState === 'dirty') saveNow().catch(error => toast(`保存失败：${error.message}`, 'error'))
  }

  React.useEffect(() => {
    const onKey = event => {
      if (!editor.current?.getClientRects().length) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveNow().catch(error => toast(`保存失败：${error.message}`, 'error'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [article.id, title, body, digest, column, tags, dnaId])

  return {
    title, setTitle, body, setBody, digest, setDigest, column, setColumn,
    tags, setTags, dnaId, setDnaId, saveState, savedAt, saveNow, flush, saveFields: queue.save,
  }
}

function sameDraft(a, b) {
  return Object.keys(a).every(key => a[key] === b[key])
}

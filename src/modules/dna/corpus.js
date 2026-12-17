import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { corpusRoot } from '../../store.js'
import { analyzeArticle } from '../../dna-stats.js'

export function sourceTitle(input, index) {
  const raw = String(input?.title || input?.name || `语料 ${index + 1}`).replace(/\.[a-z0-9]+$/i, '')
  return raw.trim().slice(0, 120) || `语料 ${index + 1}`
}

export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|section)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function htmlForSource(dnaId, sourceId) {
  try {
    return await readFile(join(corpusRoot(dnaId), `${sourceId}.html`), 'utf8')
  } catch {
    return ''
  }
}

export async function loadCorpus(dna) {
  const analyses = []
  const texts = {}
  for (const source of dna.sources ?? []) {
    let text = String(source.text ?? '')
    if (!text) {
      try {
        text = await readFile(join(corpusRoot(dna.id), `${source.id}.md`), 'utf8')
      } catch {}
    }
    if (!text.trim()) continue
    texts[source.id] = text
    const html = await htmlForSource(dna.id, source.id)
    const analysis = analyzeArticle({ title: source.title || source.name, text, html, date: source.date })
    analysis.id = source.id
    source.type = analysis.type
    source.words = analysis.words
    source.images = analysis.images
    source.chars = analysis.chars
    analyses.push(analysis)
  }
  return { analyses, texts }
}


/** 把读稿档案里的元数据写回语料行（相当于 _meta/），并丢掉已删除语料的档案。 */
export function applyProfiles(dna) {
  const ids = new Set((dna.sources ?? []).map(row => row.id))
  const profiles = {}
  for (const [id, profile] of Object.entries(dna.profiles ?? {})) {
    if (ids.has(id) && profile) profiles[id] = profile
  }
  dna.profiles = profiles
  for (const source of dna.sources ?? []) {
    const profile = profiles[source.id]
    if (!profile) continue
    source.articleType = profile.articleType || source.articleType || source.type
    source.hookType = profile.hookType || source.hookType || ''
    source.structurePattern = profile.structurePattern || source.structurePattern || ''
    source.topicTags = profile.topicTags?.length ? profile.topicTags : (source.topicTags ?? [])
    source.sourceTypes = profile.sourceTypes?.length ? profile.sourceTypes : (source.sourceTypes ?? [])
    source.endingType = profile.endingType || source.endingType || ''
  }
  return profiles
}

import { styleText } from '../shared/style-text.js'
// 导出：风格档案资料包、单篇文章、公众号 HTML。所有产物落在用户能直接打开的文件夹里，
// 不依赖工作台继续运行；图片会一起复制，避免 HTML 打开后是空图。
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { corpusRoot, exportsRoot, pluginHome } from './store.js'
import { LAYER_META } from './ai.js'
import { renderDocument, renderHtmlBody, renderWechatArticle, plainText, escapeHtml } from '../shared/markdown.js'

const run = promisify(execFile)

export const LAYER_FILES = {
  l1: '01-语言风格.md',
  l2: '02-文章结构模板.md',
  l3: '03-选题逻辑.md',
  l4: '04-素材策略.md',
  l5: '05-写作视角与认知框架.md',
  l6: '06-视觉风格指南.md',
  writing: '写作总纲.md',
}

export function resolveExportDir(settings) {
  const custom = String(settings?.exportDir ?? '').trim()
  if (!custom) return exportsRoot()
  return resolve(custom.startsWith('~') ? join(homedir(), custom.slice(1)) : custom)
}

export function safeName(value, fallback = '未命名') {
  const name = String(value ?? '')
    .replace(/[\\/:*?"<>|\n\r\t]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return name || fallback
}

function stampName() {
  const date = new Date()
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

function jsonFile(value) {
  return JSON.stringify(value, null, 2) + '\n'
}

export function dnaMarkdown(dna, key) {
  return styleText(dna.layers?.[key]?.markdown).trim()
}

export function dnaDocument(dna) {
  const docs = LAYER_META.map(meta => `## ${meta.name}\n\n${dnaMarkdown(dna, meta.key) || '（尚未生成）'}`).join('\n\n')
  return `# ${styleText(dna.name)}\n\n> ${dna.account || '未命名公众号'} · ${dna.sources?.length ?? 0} 篇语料 · ${dna.engine === 'model' ? '模型蒸馏' : '本地统计'}\n\n${docs}\n\n## 写作总纲\n\n${dnaMarkdown(dna, 'writing') || '（尚未生成）'}\n`
}

async function copySourceFiles(dna, dir) {
  const raw = join(dir, 'raw')
  await mkdir(raw, { recursive: true })
  for (const source of dna.sources ?? []) {
    const target = join(raw, `${String(source.date || '').slice(0, 10) || '未注明日期'}-${safeName(source.title || source.name, source.id)}.md`)
    try {
      await copyFile(join(corpusRoot(dna.id), `${source.id}.md`), target)
    } catch {
      if (source.text) await writeFile(target, source.text)
    }
    if (source.hasHtml) {
      try {
        await copyFile(join(corpusRoot(dna.id), `${source.id}.html`), `${target.slice(0, -3)}.html`)
      } catch {}
    }
  }
}

function stripLeadingHeading(markdown) {
  return String(markdown ?? '').replace(/^#\s+[^\n]+\n+/, '').trim()
}

function dnaIndexHtml(dna) {
  const layers = LAYER_META.map(meta => {
    const markdown = stripLeadingHeading(dnaMarkdown(dna, meta.key))
    return `<section style="margin:56px 0 0;padding-top:20px;border-top:1px solid #e7e0d7;"><div style="display:flex;align-items:baseline;gap:12px;"><span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#b4432f;letter-spacing:.08em;">${meta.no}</span><h2 style="margin:0;border:0;padding:0;">${escapeHtml(meta.name)}</h2></div>${renderHtmlBody(markdown || '（尚未生成）')}</section>`
  }).join('\n')
  const quality = dna.quality?.checks ?? []
  return renderDocument({
    title: styleText(dna.name),
    html: `<header style="padding-bottom:28px;border-bottom:2px solid #2f2a26;">
      <p style="margin:0 0 14px;font-family:ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#b4432f;">蒸馏实验室</p>
      <h1 style="margin:0 0 12px;font-size:40px;line-height:1.2;">${escapeHtml(styleText(dna.name))}</h1>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.7;color:#6d6259;">${escapeHtml([dna.domain,dna.niche].filter(Boolean).join(' · ') || '蒸馏实验室资料包')}</p>
      <div style="display:flex;flex-wrap:wrap;gap:20px;font-size:12px;color:#8c8178;"><span>${dna.sources?.length ?? 0} 篇语料</span><span>${dna.stats?.chars ?? 0} 字</span><span>${quality.filter(row => row.ok).length}/${quality.length} 项质量检查通过</span><span>${dna.engine === 'model' ? '模型蒸馏' : '本地统计'}</span></div>
    </header>
    <section style="margin:48px 0 0;"><div style="display:flex;align-items:baseline;gap:12px;"><span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#b4432f;">★</span><h2 style="margin:0;border:0;padding:0;">写作总纲 · 整合稿</h2></div>${renderHtmlBody(stripLeadingHeading(dnaMarkdown(dna, 'writing')) || '（尚未生成）')}</section>
    ${layers}`,
  })
}

export async function exportDna(dna, settings) {
  const base = resolveExportDir(settings)
  const dir = join(base, `${safeName(styleText(dna.name) || dna.account, '风格档案')}-${stampName()}`)
  await mkdir(dir, { recursive: true })
  for (const meta of LAYER_META) {
    await writeFile(join(dir, LAYER_FILES[meta.key]), dnaMarkdown(dna, meta.key) || '（尚未生成）\n')
  }
  await writeFile(join(dir, LAYER_FILES.writing), dnaMarkdown(dna, 'writing') || '（尚未生成）\n')
  await writeFile(join(dir, '蒸馏实验室-完整资料.md'), dnaDocument(dna))
  await writeFile(join(dir, 'index.html'), dnaIndexHtml(dna))
  const metaDir = join(dir, '_meta')
  await mkdir(metaDir, { recursive: true })
  await writeFile(join(metaDir, 'sources.json'), jsonFile({
    name: styleText(dna.name),
    account: dna.account,
    domain: dna.domain,
    niche: dna.niche,
    audience: dna.audience,
    language: dna.language,
    sources: (dna.sources ?? []).map(source => ({
      id: source.id, title: source.title, date: source.date, type: source.type,
      article_type: source.articleType || source.type,
      hook_type: source.hookType || '',
      structure_pattern: source.structurePattern || '',
      topic_tags: source.topicTags ?? [],
      source_types: source.sourceTypes ?? [],
      words: source.words, images: source.images,
    })),
  }))
  // 每篇的 _meta 档案与读稿产物，方便带走去别的工具里继续用。同名标题会加序号，不互相覆盖。
  const usedMetaNames = new Set()
  for (const source of dna.sources ?? []) {
    const profile = dna.profiles?.[source.id]
    if (!profile) continue
    let base = safeName(profile.title || source.title || source.id, source.id)
    let name = base
    for (let index = 2; usedMetaNames.has(name); index += 1) name = `${base}-${index}`
    usedMetaNames.add(name)
    await writeFile(join(metaDir, `${name}.json`), jsonFile({
      ...profile,
      word_count: source.words || 0,
      image_count: source.images || 0,
    }))
  }
  await writeFile(join(metaDir, 'evidence.json'), jsonFile(dna.evidence ?? {}))
  if (dna.images) await writeFile(join(metaDir, 'images.json'), jsonFile(dna.images))
  await writeFile(join(metaDir, 'stats.json'), jsonFile(dna.stats ?? {}))
  await writeFile(join(metaDir, 'quality.json'), jsonFile(dna.quality ?? {}))
  await writeFile(join(metaDir, 'manifest.json'), jsonFile({
    name: styleText(dna.name), engine: dna.engine, model: dna.model ?? null, completedAt: dna.completedAt ?? null, exportedAt: new Date().toISOString(),
    files: [...Object.values(LAYER_FILES), '蒸馏实验室-完整资料.md', 'index.html', 'raw/'],
  }))
  await copySourceFiles(dna, dir)
  let zip = null
  try {
    zip = join(base, `${basename(dir)}.zip`)
    await run('zip', ['-qr', zip, '.'], { cwd: dir })
  } catch {
    zip = null
  }
  return { dir, zip, files: Object.values(LAYER_FILES) }
}

function imageRefs(markdown) {
  return [...String(markdown ?? '').matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map(match => match[1])
}

async function copyReferencedImages(article, dir) {
  const targets = new Map()
  for (const url of imageRefs(article.body)) {
    if (!url.startsWith('gzh-desk/files/')) continue
    const name = basename(decodeURIComponent(url.split('/').pop() ?? ''))
    if (!name) continue
    try {
      await copyFile(join(pluginHome(), 'files', name), join(dir, 'images', name))
      targets.set(url, `images/${name}`)
    } catch {}
  }
  if (article.cover?.url?.startsWith('gzh-desk/files/')) {
    const name = basename(decodeURIComponent(article.cover.url.split('/').pop() ?? ''))
    try {
      await mkdir(join(dir, 'images'), { recursive: true })
      await copyFile(join(pluginHome(), 'files', name), join(dir, 'images', name))
    } catch {}
  }
  return targets
}

export async function exportArticle(article, profile, settings) {
  const base = resolveExportDir(settings)
  const date = String(article.publishedAt || article.createdAt || new Date().toISOString()).slice(0, 10)
  const dir = join(base, `公众号-${safeName(article.title, '未命名文章')}-${date}`)
  await mkdir(dir, { recursive: true })
  await mkdir(join(dir, 'images'), { recursive: true })
  const images = await copyReferencedImages(article, dir)
  let body = article.body
  for (const [from, to] of images) body = body.split(from).join(to)
  const enriched = { ...article, body }
  const html = renderWechatArticle({
    title: enriched.title,
    author: enriched.author || profile?.name,
    digest: enriched.digest,
    body: enriched.body,
    cover: enriched.cover,
    publishedAt: enriched.publishedAt,
  })
  await writeFile(join(dir, '文章.md'), `# ${enriched.title}\n\n> ${enriched.digest || ''}\n\n${enriched.body}\n`)
  await writeFile(join(dir, '公众号.html'), html)
  await writeFile(join(dir, '纯文本.txt'), `${enriched.title}\n\n${enriched.digest || ''}\n\n${plainText(enriched.body)}\n`)
  await writeFile(join(dir, '元数据.json'), jsonFile({
    title: enriched.title,
    digest: enriched.digest,
    author: enriched.author || profile?.name,
    column: enriched.column,
    tags: enriched.tags,
    cover: enriched.cover,
    publishedAt: enriched.publishedAt,
    exportedAt: new Date().toISOString(),
  }))
  await writeFile(join(dir, '发布清单.md'), `# 发布清单\n\n- [ ] 在公众号后台新建图文，标题：${enriched.title}\n- [ ] 摘要（不超过 120 字）：${enriched.digest || '（未填写）'}\n- [ ] 上传封面（2.35:1，建议 900×383）\n- [ ] 从「公众号.html」复制正文，或直接全选复制\n- [ ] 检查图片是否已重新上传（外链图片在公众号不可见）\n- [ ] 检查外链（公众号正文里的外链不可点击）\n- [ ] 预览并发送到自己手机\n`)
  return { dir, files: ['文章.md', '公众号.html', '纯文本.txt', '元数据.json', '发布清单.md', 'images/'] }
}

/** 供预览接口使用：不落盘，直接返回完整的公众号 HTML。 */
export async function articleHtml(article, profile) {
  const images = imageRefs(article.body)
  let body = article.body
  for (const url of images) {
    // Preview and export use the same relative URLs; no rewriting needed here.
    void url
  }
  return renderWechatArticle({
    title: article.title,
    author: article.author || profile?.name,
    digest: article.digest,
    body,
    cover: article.cover,
    publishedAt: article.publishedAt,
  })
}

export async function readCorpus(dna) {
  const rows = []
  for (const source of dna.sources ?? []) {
    let text = source.text ?? ''
    if (!text) {
      try { text = await readFile(join(corpusRoot(dna.id), `${source.id}.md`), 'utf8') } catch {}
    }
    rows.push({ ...source, text })
  }
  return rows
}

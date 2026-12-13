// 配图分析：公众号的截图常常承担论证，不打开看就只能靠猜。
// 这里只做抽样（最多 8 篇、每篇 3 张），读取失败或模型不支持图片时明确降级，不编造图片内容。
import { callJson } from './ai.js'

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_ARTICLES = 8
const MAX_PER_ARTICLE = 3
const MAX_BYTES = 3_000_000

const IMAGE_FUNCTIONS = ['证据型', '演示型', '数据型', '叙事推进型', '情绪型', '权威型', '装饰型']

function attr(tag, name) {
  const match = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return match ? (match[2] ?? match[3] ?? '').trim() : ''
}

/** 从 HTML 和 Markdown 里按出现顺序取出图片地址。公众号的图常在 data-src 上。 */
export function imageSources(html, text = '') {
  const rows = []
  const seen = new Set()
  const push = (src, alt = '') => {
    let url = String(src ?? '').trim()
    if (!url) return
    if (url.startsWith('//')) url = `https:${url}`
    if (!/^https?:\/\//i.test(url)) return
    if (seen.has(url)) return
    seen.add(url)
    rows.push({ src: url, alt: String(alt ?? '').trim().slice(0, 80) })
  }
  for (const match of String(html ?? '').matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0]
    push(attr(tag, 'data-src') || attr(tag, 'src'), attr(tag, 'alt'))
  }
  for (const match of String(text ?? '').matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    push(match[2], match[1])
  }
  return rows
}

function mediaTypeOf(url, header = '') {
  const type = String(header).split(';')[0].trim().toLowerCase()
  if (ALLOWED.has(type)) return type
  if (/\.png(\?|$)/i.test(url)) return 'image/png'
  if (/\.webp(\?|$)/i.test(url)) return 'image/webp'
  if (/\.gif(\?|$)/i.test(url)) return 'image/gif'
  if (/\.jpe?g(\?|$)/i.test(url)) return 'image/jpeg'
  return ''
}

/** 只允许读取公网 http(s) 图片，避免导入的 HTML 把请求引向本机或内网。 */
export function isPublicImageUrl(src) {
  let url
  try {
    url = new URL(String(src))
  } catch {
    return false
  }
  if (!['http:', 'https:'].includes(url.protocol)) return false
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '::1') return false
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!v4) return true
  const [a, b] = [Number(v4[1]), Number(v4[2])]
  return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168))
}

export async function fetchImage(src, { timeout = 8000, referer = 'https://mp.weixin.qq.com/' } = {}) {
  if (!isPublicImageUrl(src)) throw new Error('不读取本机或内网图片地址')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(src, {
      headers: { Referer: referer, 'User-Agent': 'Mozilla/5.0 (compatible; dsh-gzh-desk)' },
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`图片请求失败（${response.status}）`)
    const mediaType = mediaTypeOf(src, response.headers.get('content-type') || '')
    if (!mediaType) throw new Error('不支持的图片格式')
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length) throw new Error('图片为空')
    if (buffer.length > MAX_BYTES) throw new Error('图片过大')
    return { mediaType, data: buffer.toString('base64') }
  } finally {
    clearTimeout(timer)
  }
}

function normalize(raw) {
  const rows = Array.isArray(raw?.images) ? raw.images : Array.isArray(raw) ? raw : []
  return rows
    .map(row => ({
      index: Number(row?.index) || 0,
      function: IMAGE_FUNCTIONS.includes(row?.function) ? row.function : String(row?.function ?? '').slice(0, 12),
      note: String(row?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
    }))
    .filter(row => row.function)
}

export async function inspectArticleImages(ctx, { dna, source, images, signal, limit = MAX_PER_ARTICLE }) {
  const picked = [...(images ?? [])].slice(0, limit)
  const loaded = []
  for (const image of picked) {
    try {
      const file = await fetchImage(image.src)
      loaded.push({ ...image, ...file })
    } catch (error) {
      loaded.push({ ...image, error: error.message })
    }
  }
  const usable = loaded.filter(row => row.data)
  if (!usable.length) throw new Error('配图都读取失败（可能是防盗链或链接失效）')
  const system = '你是公众号视觉编辑。只看图片本身和它在文章里的位置，不猜测看不到的内容。只输出 JSON。'
  const user = `文章：《${source?.title || source?.name || '未命名'}》。下面按出现顺序给出 ${usable.length} 张配图。
请逐张判断它在文章里的功能，并给一句理由（不超过 20 字）。
功能只能选：${IMAGE_FUNCTIONS.join(' / ')}。
输出：{"images":[{"index":1,"function":"证据型","note":"微博截图，承载争议原话"}]}`
  const { data, model } = await callJson(ctx, {
    role: 'images',
    system,
    user,
    images: usable.map((row, index) => ({ ...row, name: `${index + 1}.${row.mediaType.split('/')[1]}` })),
    maxTokens: 1200,
    signal,
    light: true,
    sessionId: `dsh-gzh-desk-img-${dna?.id ?? ''}-${source?.id ?? ''}`,
  })
  const rows = normalize(data)
  return {
    sourceId: source?.id ?? '',
    title: source?.title || source?.name || '',
    images: usable.map((row, index) => {
      const hit = rows.find(item => item.index === index + 1) ?? rows[index]
      return { src: row.src, function: hit?.function ?? '', note: hit?.note ?? '' }
    }),
    model,
    failed: loaded.filter(row => row.error).map(row => ({ src: row.src, error: row.error })),
  }
}

/** 抽样：优先配图多的、最近的几篇。 */
export function sampleImageArticles(sources, { limit = MAX_ARTICLES } = {}) {
  return [...(sources ?? [])]
    .filter(row => (row.images ?? 0) > 0 || row.hasHtml)
    .sort((a, b) => (b.images ?? 0) - (a.images ?? 0) || String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, limit)
}

export async function inspectCorpusImages(ctx, { dna, sources, texts, htmlFor, signal, onProgress }) {
  const picked = sampleImageArticles(sources)
  const rows = []
  const warnings = []
  let done = 0
  for (const source of picked) {
    if (signal?.aborted) throw new Error('已取消')
    const images = imageSources(await htmlFor(source.id), texts[source.id] ?? '')
    if (!images.length) {
      done += 1
      await onProgress?.({ done, total: picked.length })
      continue
    }
    try {
      const result = await inspectArticleImages(ctx, { dna, source, images, signal })
      rows.push(result)
    } catch (error) {
      warnings.push({ sourceId: source.id, title: source.title, message: error.message })
    }
    done += 1
    await onProgress?.({ done, total: picked.length })
  }
  return {
    articles: rows.length,
    sampled: picked.length,
    rows,
    warnings,
    engine: 'model',
    at: new Date().toISOString(),
  }
}

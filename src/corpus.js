// 语料导入：把「一个文件夹」拆成「一批文章」。
// 只放纯逻辑和读文本，不碰 DOM —— 选文件夹的入口在 client/dna.jsx，
// 但挑哪些、跳过哪些、日期怎么认，都得能被 node --test 直接验证。

export const CORPUS_EXT = /\.(md|markdown|txt|html?)$/i

/** 六层文档和总纲是蒸馏出来的结论。当成语料再喂回去，等于让模型把总结当原文再总结一遍。 */
const OUTPUT_NAMES = [
  '语言DNA.md',
  '语言风格.md',
  '写作总纲.md',
  '蒸馏实验室-完整资料.md',
  '文章结构模板.md',
  '选题逻辑.md',
  '素材策略.md',
  '写作视角与认知框架.md',
  '视觉风格指南.md',
  'Writing-DNA.md',
]

/** 目录里常见的说明与导出产物，不算文章。 */
export const CORPUS_META = ['README.md', 'README.txt', 'Writing-DNA-完整资料.md', ...OUTPUT_NAMES]

// 比对时抹平两种写法差异：「语言 DNA.md」带空格，导出时还会加「01-」这样的序号。
const index = name => String(name ?? '')
  .toLowerCase()
  .replace(/\s+/g, '')
  .replace(/^\d+-/, '')

const META = new Set(CORPUS_META.map(index))

/** 认重名用整条相对路径：两个目录里各有一个「文章.md」是两篇，不是重复。 */
export const corpusKey = file => String(file.webkitRelativePath || file.name || '')

/** 从整棵文件夹里挑出能当语料的文件；图片、说明文档、重复的都算跳过但要报数。 */
export function pickCorpusFiles(files, taken = new Set()) {
  const rows = []
  const skipped = { meta: 0, other: 0, repeat: 0, thin: 0 }
  for (const file of files ?? []) {
    if (!CORPUS_EXT.test(file.name)) { skipped.other += 1; continue }
    if (META.has(index(file.name))) { skipped.meta += 1; continue }
    const key = corpusKey(file)
    if (taken.has(key)) { skipped.repeat += 1; continue }
    taken.add(key)
    rows.push(file)
  }
  return { rows, skipped }
}

/** 文件名带日期时认到日：`2026-11-06_标题.md` 不能只认到月。 */
export function dateOf(name) {
  const hit = String(name ?? '').match(/(20\d{2})[-_.年](\d{1,2})(?:[-_.月](\d{1,2}))?/)
  if (!hit) return ''
  const [, year, month, day] = hit
  return day ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : `${year}-${month.padStart(2, '0')}`
}

/** 标题优先用正文的一级标题，文件名兜底。 */
export function titleOf(text, name) {
  const heading = String(text ?? '').match(/^#\s+(.+)$/m)?.[1]
  return (heading || String(name ?? '').replace(/\.[^.]+$/, '')).trim().slice(0, 120)
}

/**
 * 读出这一批文件，变成可以直接交给 dna.create 的语料条目。
 * `files` 只要满足 `{ name, text() }` 就行，测试里用假的即可。
 */
export async function readCorpus(files, taken) {
  const { rows, skipped } = pickCorpusFiles(files, taken)
  const out = []
  for (const file of rows) {
    let text = ''
    try {
      text = await file.text()
    } catch {
      // 一个文件读不动不该拖垮整批：算作跳过，继续往下走。
      skipped.other += 1
      continue
    }
    if (String(text).trim().length < 80) { skipped.thin += 1; continue }
    out.push({
      name: file.name,
      title: titleOf(text, file.name),
      text,
      html: /\.html?$/i.test(file.name) ? text : undefined,
      date: dateOf(file.name),
    })
  }
  return { rows: out, skipped }
}

/** 跳过了什么，一句话说清楚。没跳过就返回空串。 */
export function skipNote(skipped) {
  return [
    skipped.meta ? `${skipped.meta} 个说明文档` : '',
    skipped.other ? `${skipped.other} 个非文本文件` : '',
    skipped.repeat ? `${skipped.repeat} 个重复` : '',
    skipped.thin ? `${skipped.thin} 篇太短` : '',
  ].filter(Boolean).join('、')
}

// 写作 DNA 的本地统计层。不调用模型也能算出 L1 / L6 与部分结构事实，
// 模型只负责在这些事实上做归纳，避免它凭空编造。
import { wordCount } from '../shared/markdown.js'

const STOP = new Set([
  '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '一个', '上', '也', '很', '到', '说', '要', '去', '你',
  '会', '着', '没有', '看', '好', '自己', '这', '那', '他', '她', '它', '我们', '他们', '什么', '怎么', '为什么', '因为', '所以',
  '但是', '而且', '如果', '还是', '可能', '已经', '现在', '时候', '东西', '事情', '这样', '那样', '其实', '真的', '比较', '非常',
  '可以', '需要', '应该', '觉得', '知道', '开始', '之后', '之前', '然后', '现在', '这里', '那里', '一点', '一下', '一种', '这个',
  '那个', '不是', '就是', '还有', '以及', '对于', '关于', '通过', '进行', '一些', '这些', '那些', '自己', '别人', '大家',
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are', 'was', 'were', 'be',
  'been', 'it', 'this', 'that', 'as', 'at', 'by', 'from', 'we', 'you', 'i', 'they', 'he', 'she', 'not', 'have', 'has', 'had',
])

// 封闭词表：副词和虚词可以可靠枚举，实词靠分词后排除它们得到「实词候选」。
// 这样 L1 能给出「过度使用的副词」和口头禅，又不用假装做了词性标注。
const ADVERBS = new Set([
  '很', '更', '最', '太', '都', '也', '就', '还', '又', '再', '才', '只', '刚', '正', '已经', '曾经', '正在',
  '立刻', '马上', '终于', '忽然', '突然', '渐渐', '慢慢', '一直', '总是', '常常', '经常', '偶尔', '往往', '从来',
  '永远', '始终', '仍然', '依然', '仍旧', '只是', '不过', '反而', '甚至', '简直', '几乎', '大概', '也许', '可能',
  '或许', '当然', '果然', '居然', '竟然', '到底', '究竟', '其实', '确实', '真的', '非常', '特别', '十分', '极其',
  '相当', '比较', '稍微', '有点', '有些', '尤其', '格外', '越发', '越来越', '难免', '未必', '不必', '何必', '不妨',
  '干脆', '索性', '至少', '最多', '差不多', '几乎不', '再也', '一下子', '一点', '一下', '有时候', '有时',
  '之前', '之后', '后来', '现在', '当时', '将来', '首先', '然后', '接着', '最后', '同时', '另外',
])

const FUNCTION_WORDS = new Set([
  '的', '了', '着', '过', '是', '在', '和', '与', '及', '或', '而', '且', '但', '但是', '而且', '因为', '所以', '如果',
  '虽然', '然而', '不过', '因此', '于是', '并且', '以及', '对于', '关于', '通过', '按照', '根据', '由于', '为了',
  '除了', '直到', '作为', '成为', '进行', '加以', '给予', '予以', '一个', '一种', '一些', '这些', '那些', '这个', '那个',
  '这样', '那样', '什么', '怎么', '怎样', '为什么', '哪里', '这里', '那里', '我们', '你们', '他们', '她们', '它', '它们',
  '自己', '别人', '大家', '人家', '我', '你', '他', '她', '谁', '这', '那', '哪', '每', '各', '某', '其', '之', '所',
  '被', '把', '让', '给', '对', '从', '向', '往', '到', '去', '来', '上', '下', '里', '外', '中', '内', '前', '后',
])

const QUESTION = /[？?]/
const EXCLAIM = /[！!]/
const CJK = /[\u3400-\u9fff]/

export function stripMarkdown(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .trim()
}

export function charCount(text) {
  return Array.from(String(text ?? '').replace(/\s/g, '')).length
}

export function splitParagraphs(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(row => row.trim())
    .filter(Boolean)
}

export function splitSentences(text) {
  const clean = stripMarkdown(text).replace(/\n+/g, ' ')
  return (clean.match(/[^。！？!?…]+[。！？!?…]+[”’」』）)]*/g) || (clean ? [clean] : []))
    .map(row => row.trim())
    .filter(row => row.length > 0)
}

function countMatches(text, re) {
  return (String(text ?? '').match(re) || []).length
}

function median(values) {
  const nums = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b)
  if (!nums.length) return 0
  const mid = Math.floor(nums.length / 2)
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2
}

function quantile(values, q) {
  const nums = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b)
  if (!nums.length) return 0
  const pos = (nums.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return nums[base + 1] === undefined ? nums[base] : nums[base] + rest * (nums[base + 1] - nums[base])
}

const round = (value, digits = 1) => Number(Number(value).toFixed(digits))
const ratio = (part, total) => (total ? round((part / total) * 100) : 0)
const per1000 = (part, total) => (total ? round((part * 1000) / total, 1) : 0)

function segment(text) {
  try {
    const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
    return [...segmenter.segment(text)].filter(row => row.isWordLike).map(row => row.segment.trim()).filter(Boolean)
  } catch {
    return text.match(/[\u3400-\u9fff]{2,4}|[A-Za-z][A-Za-z0-9'-]{1,}/g) || []
  }
}

function wordsOf(text) {
  const counts = new Map()
  for (const token of segment(stripMarkdown(text))) {
    const key = token.toLowerCase()
    if (key.length < 2 && !CJK.test(key)) continue
    if (STOP.has(key) || /^\d+$/.test(key)) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return counts
}

/** 只统计封闭词表：副词与虚词。两者都是可靠枚举，实词仍交给 wordsOf。 */
function classWords(text) {
  const adverbs = new Map()
  const functionWords = new Map()
  for (const token of segment(stripMarkdown(text))) {
    const key = token.toLowerCase()
    if (ADVERBS.has(key)) adverbs.set(key, (adverbs.get(key) || 0) + 1)
    else if (FUNCTION_WORDS.has(key)) functionWords.set(key, (functionWords.get(key) || 0) + 1)
  }
  return { adverbs: topEntries(adverbs, 15), functionWords: topEntries(functionWords, 15) }
}

function topEntries(map, limit) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([word, count]) => ({ word, count }))
}

function mergeClassWords(analyses, key, limit) {
  const counts = new Map()
  for (const row of analyses) {
    for (const item of row[key] || []) counts.set(item.word, (counts.get(item.word) || 0) + item.count)
  }
  return topEntries(counts, limit)
}

function titleFeatures(title) {
  const text = String(title ?? '').trim()
  return {
    length: Array.from(text).length,
    question: QUESTION.test(text),
    colon: /[:：]/.test(text),
    quote: /[「『“"]/.test(text),
    number: /\d/.test(text),
    secondPerson: /你/.test(text),
    negation: /不是|别|不要|无需/.test(text),
    how: /如何|怎么|怎样/.test(text),
    contrast: /而是|比起|不如|反而/.test(text),
  }
}

function guessType(title, text, headings) {
  const body = stripMarkdown(text)
  if (/问[:：]|答[:：]|访谈|对话/.test(body) || /问[:：]/.test(body)) return '人物访谈'
  const numbered = headings.filter(row => /^(?:\d+[.、]|[一二三四五六七八九十]+[、.])/.test(row)).length
  if (headings.length >= 4 && (numbered >= 2 || /[：:].+/.test(headings[0] || ''))) return '方法清单'
  const avg = body.length / Math.max(1, splitSentences(body).length)
  if (body.length > 1800 && avg > 28) return '深度分析'
  if (QUESTION.test(title) || /我认为|本质上|真正/.test(body.slice(0, 600))) return '观点评论'
  return '随笔观察'
}

function guessHook(first) {
  if (!first) return '未识别'
  if (QUESTION.test(first)) return '问题式'
  if (/^\s*\d|[一二三四五六七八九十]+(?:个|件|年|月|天)|%/.test(first)) return '数据式'
  if (/^[「『“"]/.test(first)) return '引语式'
  if (/我|那天|昨天|去年|记得|当时|第一次/.test(first)) return '场景式'
  return '观点式'
}

function guessEnding(last) {
  if (!last) return '未识别'
  if (QUESTION.test(last)) return '提问收束'
  if (EXCLAIM.test(last)) return '呼吁收束'
  if (/[.…]$/.test(last) || /…/.test(last)) return '留白收束'
  return '自然收束'
}

function htmlHints(html) {
  const raw = String(html ?? '')
  if (!raw) return null
  const collect = (re, limit = 8) => {
    const counts = new Map()
    for (const match of raw.matchAll(re)) {
      const value = String(match[1] ?? '').trim().toLowerCase()
      if (!value || value.length > 40) continue
      counts.set(value, (counts.get(value) || 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([value, count]) => ({ value, count }))
  }
  return {
    fontSizes: collect(/font-size\s*:\s*([^;"'<>]+)/gi),
    lineHeights: collect(/line-height\s*:\s*([^;"'<>]+)/gi),
    letterSpacing: collect(/letter-spacing\s*:\s*([^;"'<>]+)/gi),
    colors: collect(/(?:^|[;{\s])color\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/gi),
    backgrounds: collect(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/gi),
    textAlign: collect(/text-align\s*:\s*([^;"'<>]+)/gi),
    strong: countMatches(raw, /<strong\b/gi),
    sections: countMatches(raw, /<section\b/gi),
    images: countMatches(raw, /<img\b/gi),
  }
}

/** 单篇分析。html 只在用户导入原始 HTML 时才有，用来提取字号、颜色等排版信息。 */
export function analyzeArticle({ title = '', text = '', html = '', date = '' } = {}) {
  const body = stripMarkdown(text)
  const paragraphs = splitParagraphs(text)
  const sentences = splitSentences(text)
  const lengths = sentences.map(row => charCount(row))
  const paraLengths = paragraphs.map(row => charCount(stripMarkdown(row)))
  const headings = [...String(text ?? '').matchAll(/^#{2,4}\s+(.+)$/gm)].map(row => row[1].trim())
  const images = [...String(text ?? '').matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map(row => ({ alt: row[1], src: row[2] }))
  const bold = countMatches(text, /\*\*[^*\n]+\*\*/g)
  const quotes = countMatches(text, /^\s*>\s?/gm)
  const lists = countMatches(text, /^\s*(?:[-*+]|\d+\.)\s+/gm)
  const links = countMatches(text, /\[[^\]]+\]\([^)]+\)/g)
  const firstHeadingAt = String(text ?? '').search(/^#{2,4}\s+/m)
  const firstImageAt = String(text ?? '').search(/!\[[^\]]*\]\([^)]+\)/)
  const words = wordsOf(text)
  const topWords = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([word, count]) => ({ word, count }))
  const long = lengths.filter(len => len >= 50).length
  const short = lengths.filter(len => len <= 15).length
  const digits = countMatches(body, /\d+(?:\.\d+)?%?/g)
  const parens = countMatches(body, /（[^）]{0,120}）|\([^)]{0,120}\)/g)
  const dashes = countMatches(body, /——|—/g)
  const semicolons = countMatches(body, /[；;]/g)
  const latinWords = countMatches(body, /[A-Za-z][A-Za-z0-9'’-]*/g)
  const cjkChars = countMatches(body, /[\u3400-\u9fff]/g)
  const headingLengths = headings.map(row => Array.from(row).length)
  const shortParagraphs = paraLengths.filter(len => len > 0 && len <= 40).length
  const classes = classWords(text)
  const first = sentences[0] || ''
  const last = sentences[sentences.length - 1] || ''

  return {
    title,
    date,
    chars: charCount(body),
    words: wordCount(text),
    paragraphs: paragraphs.length,
    sentences: sentences.length,
    avgSentence: lengths.length ? round(lengths.reduce((sum, len) => sum + len, 0) / lengths.length) : 0,
    medianSentence: median(lengths),
    p90Sentence: quantile(lengths, 0.9),
    shortRatio: ratio(short, lengths.length),
    longRatio: ratio(long, lengths.length),
    avgParagraph: paraLengths.length ? round(paraLengths.reduce((sum, len) => sum + len, 0) / paraLengths.length) : 0,
    sentencesPerParagraph: paragraphs.length ? round(sentences.length / paragraphs.length, 1) : 0,
    maxParagraph: Math.max(0, ...paraLengths),
    questionRate: ratio(sentences.filter(row => QUESTION.test(row)).length, sentences.length),
    exclaimRate: ratio(sentences.filter(row => EXCLAIM.test(row)).length, sentences.length),
    commaPerSentence: sentences.length ? round(countMatches(body, /[，,]/g) / sentences.length, 2) : 0,
    colonPer1000: per1000(countMatches(body, /[：:]/g), charCount(body)),
    dashPer1000: per1000(countMatches(body, /——|—/g), charCount(body)),
    ellipsisPer1000: per1000(countMatches(body, /…|\.{3}/g), charCount(body)),
    quotePer1000: per1000(countMatches(body, /[“”「」『』"]/g), charCount(body)),
    firstPersonPer1000: per1000(countMatches(body, /我|我们/g), charCount(body)),
    secondPersonPer1000: per1000(countMatches(body, /你|你们/g), charCount(body)),
    digitsPer1000: per1000(digits, charCount(body)),
    headings: headings.length,
    headingTexts: headings,
    images: images.length,
    bold,
    quotes,
    lists,
    links,
    imageBeforeHeading: firstImageAt >= 0 && (firstHeadingAt < 0 || firstImageAt < firstHeadingAt),
    parenPer1000: per1000(parens, charCount(body)),
    semicolonPer1000: per1000(semicolons, charCount(body)),
    dashParenRatio: parens ? round(dashes / parens, 2) : (dashes ? 9.9 : 0),
    latinPer1000: per1000(latinWords, charCount(body)),
    cjkLatinRatio: latinWords ? round(cjkChars / latinWords, 1) : 0,
    headingAvgChars: headingLengths.length ? round(headingLengths.reduce((sum, len) => sum + len, 0) / headingLengths.length) : 0,
    shortParagraphRatio: ratio(shortParagraphs, paraLengths.length),
    adverbs: classes.adverbs,
    functionWords: classes.functionWords,
    type: guessType(title, text, headings),
    hook: guessHook(first),
    ending: guessEnding(last),
    titleFeatures: titleFeatures(title),
    opening: first.slice(0, 160),
    closing: last.slice(-160),
    topWords,
    html: htmlHints(html),
    wordMap: Object.fromEntries(topWords),
  }
}

function mergeTopWords(analyses) {
  const counts = new Map()
  const docs = new Map()
  for (const row of analyses) {
    for (const word of row.topWords) {
      counts.set(word.word, (counts.get(word.word) || 0) + word.count)
      docs.set(word.word, (docs.get(word.word) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([word, count]) => ({ word, count, docs: docs.get(word) || 0 }))
}

function aggregateStyles(analyses) {
  const merge = (key) => {
    const counts = new Map()
    for (const row of analyses) {
      for (const item of row.html?.[key] || []) counts.set(item.value, (counts.get(item.value) || 0) + item.count)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([value, count]) => ({ value, count }))
  }
  return {
    fontSizes: merge('fontSizes'),
    lineHeights: merge('lineHeights'),
    letterSpacing: merge('letterSpacing'),
    colors: merge('colors'),
    backgrounds: merge('backgrounds'),
    textAlign: merge('textAlign'),
    strong: analyses.reduce((sum, row) => sum + (row.html?.strong || 0), 0),
    sections: analyses.reduce((sum, row) => sum + (row.html?.sections || 0), 0),
    images: analyses.reduce((sum, row) => sum + (row.html?.images || 0), 0),
    htmlSources: analyses.filter(row => row.html).length,
  }
}

export function aggregateAnalyses(analyses) {
  const totalChars = analyses.reduce((sum, row) => sum + row.chars, 0)
  const totalImages = analyses.reduce((sum, row) => sum + row.images, 0)
  const totalSentences = analyses.reduce((sum, row) => sum + row.sentences, 0)
  const byType = new Map()
  for (const row of analyses) {
    if (!byType.has(row.type)) byType.set(row.type, [])
    byType.get(row.type).push(row)
  }
  return {
    articles: analyses.length,
    totalWords: analyses.reduce((sum, row) => sum + row.words, 0),
    totalChars,
    words: { min: analyses.length ? Math.min(...analyses.map(row => row.words)) : 0, median: median(analyses.map(row => row.words)), max: analyses.length ? Math.max(...analyses.map(row => row.words)) : 0 },
    charsPerArticle: Math.round(totalChars / Math.max(1, analyses.length)),
    avgSentence: round(median(analyses.map(row => row.avgSentence))),
    medianSentence: round(median(analyses.map(row => row.medianSentence))),
    shortRatio: round(median(analyses.map(row => row.shortRatio))),
    longRatio: round(median(analyses.map(row => row.longRatio))),
    avgParagraph: round(median(analyses.map(row => row.avgParagraph))),
    sentencesPerParagraph: round(median(analyses.map(row => row.sentencesPerParagraph)), 1),
    questionRate: round(median(analyses.map(row => row.questionRate))),
    exclaimRate: round(median(analyses.map(row => row.exclaimRate))),
    commaPerSentence: round(median(analyses.map(row => row.commaPerSentence)), 2),
    dashPer1000: round(median(analyses.map(row => row.dashPer1000))),
    ellipsisPer1000: round(median(analyses.map(row => row.ellipsisPer1000))),
    quotePer1000: round(median(analyses.map(row => row.quotePer1000))),
    firstPersonPer1000: round(median(analyses.map(row => row.firstPersonPer1000))),
    secondPersonPer1000: round(median(analyses.map(row => row.secondPersonPer1000))),
    digitsPer1000: round(median(analyses.map(row => row.digitsPer1000))),
    totalSentences,
    headings: round(median(analyses.map(row => row.headings))),
    parenPer1000: round(median(analyses.map(row => row.parenPer1000))),
    semicolonPer1000: round(median(analyses.map(row => row.semicolonPer1000))),
    dashParenRatio: round(median(analyses.map(row => row.dashParenRatio)), 2),
    latinPer1000: round(median(analyses.map(row => row.latinPer1000))),
    headingAvgChars: round(median(analyses.map(row => row.headingAvgChars))),
    shortParagraphRatio: round(median(analyses.map(row => row.shortParagraphRatio))),
    adverbs: mergeClassWords(analyses, 'adverbs', 20),
    functionWords: mergeClassWords(analyses, 'functionWords', 20),
    imagesPerArticle: round(totalImages / Math.max(1, analyses.length), 1),
    imagesPer1000: per1000(totalImages, totalChars),
    imageBeforeHeading: ratio(analyses.filter(row => row.imageBeforeHeading).length, analyses.length),
    boldPer1000: per1000(analyses.reduce((sum, row) => sum + row.bold, 0), totalChars),
    quotesPerArticle: round(median(analyses.map(row => row.quotes)), 1),
    listsPerArticle: round(median(analyses.map(row => row.lists)), 1),
    linksPerArticle: round(median(analyses.map(row => row.links)), 1),
    types: [...byType.entries()].map(([type, rows]) => ({
      type,
      count: rows.length,
      share: ratio(rows.length, analyses.length),
      avgWords: Math.round(rows.reduce((sum, row) => sum + row.words, 0) / rows.length),
      avgHeadings: round(rows.reduce((sum, row) => sum + row.headings, 0) / rows.length),
      hooks: [...new Set(rows.map(row => row.hook))],
    })),
    hooks: Object.entries(analyses.reduce((acc, row) => ({ ...acc, [row.hook]: (acc[row.hook] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]),
    endings: Object.entries(analyses.reduce((acc, row) => ({ ...acc, [row.ending]: (acc[row.ending] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]),
    topWords: mergeTopWords(analyses),
    titleFeatures: {
      question: analyses.filter(row => row.titleFeatures.question).length,
      colon: analyses.filter(row => row.titleFeatures.colon).length,
      number: analyses.filter(row => row.titleFeatures.number).length,
      secondPerson: analyses.filter(row => row.titleFeatures.secondPerson).length,
      negation: analyses.filter(row => row.titleFeatures.negation).length,
      avgLength: round(analyses.reduce((sum, row) => sum + row.titleFeatures.length, 0) / Math.max(1, analyses.length), 1),
    },
    styles: aggregateStyles(analyses),
    analyses,
  }
}

export function formatPercent(value) {
  return `${round(value)}%`
}

export function topWordLine(words, count = 12) {
  return words.slice(0, count).map(row => `${row.word}（${row.count}）`).join('、')
}

function evidence(analyses, limit = 3) {
  return analyses.slice(0, limit).map(row => `《${row.title || '未命名'}》`).join('、')
}

/** 没有模型时的 L1。只写统计事实，不假装懂修辞。 */
export function localLanguageLayer(analyses, agg) {
  const top = agg.topWords.slice(0, 20)
  const title = agg.titleFeatures
  return `# 语言DNA

> L1 表层语言分析产物。基于 ${agg.articles} 篇语料、${agg.totalWords} 字，由本地统计生成；句式背后的写作意图需要模型或人工再归纳。

## 高频词

| 词 | 次数 | 覆盖文章 |
| --- | ---: | ---: |
${top.map(row => `| ${row.word} | ${row.count} | ${row.docs} |`).join('\n')}

高频词不等于口头禅，它首先说明这位作者长期在写什么。真正值得模仿的是这些词出现的语境，而不是把它们塞进新文章。

## 句式规律

- 平均句长 ${agg.avgSentence} 字（中位 ${agg.medianSentence} 字），短句（≤15 字）占 ${agg.shortRatio}%，长句（≥50 字）占 ${agg.longRatio}%。
- 段落平均 ${agg.avgParagraph} 字、${agg.sentencesPerParagraph} 句；标题中位 ${agg.headings} 个/篇。
- 平均每句 ${agg.commaPerSentence} 个逗号；问句占 ${agg.questionRate}%，感叹句占 ${agg.exclaimRate}%。
- 第一人称每千字 ${agg.firstPersonPer1000} 次，第二人称每千字 ${agg.secondPersonPer1000} 次。
- 中位数篇幅 ${agg.words.median} 字，最短 ${agg.words.min} 字，最长 ${agg.words.max} 字。

## 副词与虚词（封闭词表）

- 高频副词：${agg.adverbs.length ? agg.adverbs.map(row => `${row.word}（${row.count}）`).join('、') : '语料里几乎没有可统计的副词'}。
- 高频虚词：${agg.functionWords.length ? agg.functionWords.slice(0, 12).map(row => `${row.word}（${row.count}）`).join('、') : '—'}。
- 副词密集的地方最容易出现 AI 腔（「非常」「其实」「总是」）。写作时按上表控制密度，不要靠删除所有副词来模仿。

## 标点与格式

- 破折号每千字 ${agg.dashPer1000} 处，省略号 ${agg.ellipsisPer1000} 处，引号 ${agg.quotePer1000} 处，括号 ${agg.parenPer1000} 处，分号 ${agg.semicolonPer1000} 处。
- 破折号与括号的使用比 ${agg.dashParenRatio}（大于 2 表示更常用破折号插入解释，小于 0.5 表示更常用括号）。
- 数字每千字 ${agg.digitsPer1000} 个；中英文混用每千字 ${agg.latinPer1000} 个英文词；链接中位 ${agg.linksPerArticle} 个/篇；引用中位 ${agg.quotesPerArticle} 处/篇。
- 加粗每千字 ${agg.boldPer1000} 处，列表中位 ${agg.listsPerArticle} 个/篇。
- 小标题中位 ${agg.headingAvgChars} 字；短段（≤40 字）占 ${agg.shortParagraphRatio}%。

## 标题与开头习惯

- 标题中位 ${title.avgLength} 字；问句 ${title.question} 篇，冒号 ${title.colon} 篇，数字 ${title.number} 篇，第二人称 ${title.secondPerson} 篇，否定式 ${title.negation} 篇。
- 开头方式：${agg.hooks.map(([name, count]) => `${name} ${count} 篇`).join('、')}。
- 结尾方式：${agg.endings.map(([name, count]) => `${name} ${count} 篇`).join('、')}。

> 证据样本：${evidence(analyses, 5)}。
`
}

/** 没有模型时的 L2。输出可核对的结构事实，不编造「内容类型」。 */
export function localStructureLayer(agg) {
  return `# 文章结构模板

> L2 文章结构分析产物。当前为本地统计版本：按篇幅、标题层级、开头和结尾归类，尚未做语义级结构标注。

## 内容类型分布

${agg.types.map(row => `### ${row.type}（${row.count} 篇，${row.share}%）

- 平均篇幅：${row.avgWords} 字；平均小标题：${row.avgHeadings} 个。
- 常见开头：${row.hooks.join('、')}。
- 可复用骨架：开头钩子 → 3-5 个小节（每节一个判断 + 一个例子）→ 自然收束。这一条只是统计归纳，具体转折点需要逐篇标注。`).join('\n\n')}

## 共性骨架

- 多数文章在 ${agg.headings} 个小标题左右展开，段落中位 ${agg.avgParagraph} 字。
- 开头更常用「${agg.hooks[0]?.[0] ?? '未识别'}」，结尾更常用「${agg.endings[0]?.[0] ?? '未识别'}」。
- 标题平均 ${agg.titleFeatures.avgLength} 字，${agg.titleFeatures.question} 篇使用问句。

## 待人工确认

- 每篇文章的「第一转折点 / 核心问题」尚未标注；这是 L2 最关键的部分，建议接入模型或人工补标。
- 现有语料中不同内容类型的样本量可能不均衡，类型模板只能作为候选。
`
}

/** 没有模型时的 L3。选题时机与「不写什么」无法从统计中可靠推断，必须写明。 */
export function localTopicLayer(analyses, agg) {
  const titles = analyses.slice(0, 12).map(row => `- 《${row.title}》（${row.date || '日期未填'}，${row.type}）`).join('\n')
  const themes = agg.topWords.slice(0, 12).map(row => row.word).join('、')
  return `# 选题逻辑

> L3 选题逻辑分析产物。当前为本地统计版本：只能看到题材分布与标题句式，无法可靠判断发布时机和「什么不写」。

## 题材分布

长期高频词：${themes}。这些词构成了账号的题材边界，但边界之外是否刻意不写，需要作者确认。

${titles}

## 切入角度（统计线索）

- 问句标题 ${agg.titleFeatures.question} 篇，否定式标题 ${agg.titleFeatures.negation} 篇，第二人称标题 ${agg.titleFeatures.secondPerson} 篇。
- 开头以「${agg.hooks[0]?.[0] ?? '未识别'}」为主，说明更常见的切入方式是${agg.hooks[0]?.[0] === '场景式' ? '先给一个具体场景，再抽判断' : agg.hooks[0]?.[0] === '问题式' ? '先抛问题，再给回答' : '先给判断，再补论证'}。

## 发布时机

语料日期覆盖不足，暂不归纳发布节奏。补充每篇的发布日期后，可以按月份统计选题与热点事件的关系。

## 不写什么

本地统计无法判断。建议在写作时回看最近 20 篇，标出「明显没碰」的题，再补进这一节。
`
}

export function localSourceLayer(analyses, agg) {
  const linkHeavy = analyses.filter(row => row.links >= 3).map(row => `《${row.title}》`).slice(0, 5)
  return `# 素材策略

> L4 素材策略分析产物。当前为本地统计版本。

## 素材来源

- 每篇平均链接 ${agg.linksPerArticle} 个，引用 ${agg.quotesPerArticle} 处，数字 ${agg.digitsPer1000} 个/千字。
- 图片 ${agg.imagesPerArticle} 张/篇，每千字 ${agg.imagesPer1000} 张；${agg.imageBeforeHeading}% 的文章把第一张图放在第一个小标题之前。
- ${linkHeavy.length ? `引用较多的文章：${linkHeavy.join('、')}。` : '语料中外部链接很少，素材更可能来自个人观察与转述。'}

## 图片作为素材

本地统计只能数图片，不能判断图片是证据、演示还是情绪。需要逐张查看后补齐：截图在论证里承担什么角色、精确数据是否只存在于图中。

## 引用与权威

暂无足够信息判断权威对象的选择标准。建议人工标注每篇的引用对象（论文 / 官方 / 创始人 / 一线从业者 / 亲历）。
`
}

export function localCognitionLayer(analyses, agg) {
  const headings = analyses.flatMap(row => row.headingTexts).filter(text => /[。！？]|不是|而是|本质|真正|应该|必须/.test(text)).slice(0, 12)
  return `# 认知框架

> L5 认知框架分析产物。当前为本地统计版本，只列出候选命题，未做深度阅读归纳。

## 高频判断句（候选命题）

${headings.length ? headings.map(text => `- ${text}`).join('\n') : '- 语料中的小标题以名词短语为主，没有足够的判断句可供提取。'}

## 作者反复处理的问题

${agg.topWords.slice(0, 10).map(row => `- ${row.word}（出现 ${row.count} 次，覆盖 ${row.docs} 篇）`).join('\n')}

## 需要人工完成的部分

- 这些主题背后反复出现的 3-5 条核心假设；
- 作者认为什么是「好对象」「好作品」；
- 哪些结论是他真正原创、而非转述行业共识。

以上三点无法用词频替代，必须逐篇精读后填写。
`
}

export function localVisualLayer(analyses, agg) {
  const styles = agg.styles
  const list = (rows, fallback) => rows.length ? rows.map(row => `${row.value}（${row.count} 次）`).join('、') : fallback
  return `# 视觉风格指南

> L6 视觉风格分析产物。基于 ${agg.articles} 篇语料，其中 ${styles.htmlSources} 篇带原始 HTML，可以提取内联样式。

## 配图策略

- 平均每篇 ${agg.imagesPerArticle} 张图，每千字 ${agg.imagesPer1000} 张。
- ${agg.imageBeforeHeading}% 的文章在第一个小标题前放图；封面与正文图的功能需要逐张查看后区分。
- 图片类型无法仅凭 Markdown 判断。若有截图型素材，应标注「证据型 / 演示型 / 数据型 / 叙事推进型 / 情绪型」。

## 排版格式

- 正文字号：${list(styles.fontSizes, '语料未提供 HTML，无法提取')}。
- 行高：${list(styles.lineHeights, '未提供')}；字间距：${list(styles.letterSpacing, '未提供')}。
- 加粗标记 ${agg.boldPer1000} 处/千字；列表 ${agg.listsPerArticle} 个/篇；引用 ${agg.quotesPerArticle} 处/篇。
- 小标题中位 ${agg.headings} 个/篇；段落中位 ${agg.avgParagraph} 字。

## 色彩与强调

- 文字颜色：${list(styles.colors, '未提供')}。
- 背景色：${list(styles.backgrounds, '未提供')}。
- 对齐方式：${list(styles.textAlign, '未提供')}。

> 结论边界：字号与颜色来自 ${styles.htmlSources} 篇原始 HTML 的内联样式统计，可能只代表其中一部分文章的排版；导入公众号原始 HTML 后重新分析会更准确。
`
}

export function buildLocalLayers(sources, analyses, agg) {
  return {
    l1: localLanguageLayer(analyses, agg),
    l2: localStructureLayer(agg),
    l3: localTopicLayer(analyses, agg),
    l4: localSourceLayer(analyses, agg),
    l5: localCognitionLayer(analyses, agg),
    l6: localVisualLayer(analyses, agg),
  }
}

/** 本地兜底的整合文档，严格控制在 4000 字以内。 */
export function localWritingLayer(layers, agg) {
  const compact = (text, max) => {
    const body = String(text ?? '')
      .replace(/^# .+\n+/, '')
      .replace(/^> .+\n+/m, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    return Array.from(body).length > max ? `${Array.from(body).slice(0, max).join('')}……` : body
  }
  const text = `# Writing-DNA

> 本地统计版整合文档。它记录的是可核对的语言与排版事实；认知框架部分需要接入模型或人工精读后才会完整。

## 语言特征

${compact(layers.l1, 1100)}

## 结构模板

${compact(layers.l2, 800)}

## 选题判断标准

${compact(layers.l3, 600)}

## 素材使用规范

${compact(layers.l4, 500)}

## 核心认知框架

${compact(layers.l5, 500)}

## 视觉风格

${compact(layers.l6, 600)}
`
  return Array.from(text).length > 4000 ? `${Array.from(text).slice(0, 3990).join('')}……` : text
}

export function qualityOf({ sources, analyses, agg, layers, writing, profiles = {}, evidence = null, images = null }) {
  // _meta 的字段：标题、日期、类型、钩子、结构、题材。类型同时看模型标注和本地猜测。
  const covered = sources.filter(row => row.title && row.date && (row.articleType || row.type)).length
  const metaCoverage = sources.length ? Math.round((covered / sources.length) * 100) : 0
  const annotated = sources.filter(row => row.structurePattern && row.hookType && (row.topicTags ?? []).length).length
  const annotationCoverage = sources.length ? Math.round((annotated / sources.length) * 100) : 0
  const types = new Set(sources.map(row => row.articleType || row.type).filter(Boolean)).size
  // qualityOf 既接收本地纯字符串层，也接收已包装成 {markdown, engine} 的层。
  const layerText = key => (typeof layers[key] === 'string' ? layers[key] : (layers[key]?.markdown ?? ''))
  const l5 = layerText('l5')
  const propositions = (String(l5).match(/^[-*] .+/gm) || []).length
  const writingChars = charCount(writing)
  const quotes = evidence?.quotes ?? []
  const quotePass = evidence?.passRate ?? 0
  const profileCount = Object.keys(profiles ?? {}).length
  const imageArtifacts = images?.articles ?? 0
  const checks = [
    { id: 'sources', label: '语料至少 20 篇', ok: sources.length >= 20, value: `${sources.length} 篇` },
    { id: 'read', label: '逐篇读完全文', ok: sources.length > 0 && profileCount >= sources.length, value: `${profileCount}/${sources.length} 篇` },
    { id: 'meta', label: '元数据覆盖至少 80%', ok: metaCoverage >= 80, value: `${metaCoverage}%` },
    { id: 'annotate', label: '结构标注覆盖至少 80%', ok: annotationCoverage >= 80, value: `${annotationCoverage}%` },
    { id: 'types', label: '覆盖至少 3 种内容类型', ok: types >= 3, value: `${types} 种` },
    { id: 'propositions', label: '认知框架至少 3 条命题', ok: propositions >= 3, value: `${propositions} 条` },
    { id: 'evidence', label: '原文证据至少 3 句且验证通过率 80%', ok: quotes.length >= 3 && quotePass >= 80, value: `${quotes.length} 句 · ${quotePass}%` },
    { id: 'writing', label: 'Writing-DNA 不超过 4000 字', ok: writingChars <= 4000, value: `${writingChars} 字` },
  ]
  if (imageArtifacts) {
    checks.push({ id: 'images', label: '抽样查看文章配图', ok: imageArtifacts >= Math.min(5, sources.length), value: `${imageArtifacts} 篇` })
  }
  return {
    sourceCount: sources.length,
    metaCoverage,
    annotationCoverage,
    profileCount,
    quoteCount: quotes.length,
    quotePass,
    imageArticles: imageArtifacts,
    types,
    propositions,
    writingChars,
    checks,
    passed: checks.filter(row => row.ok).length,
  }
}

export function statsForClient(agg) {
  return {
    articles: agg.articles,
    totalWords: agg.totalWords,
    charsPerArticle: agg.charsPerArticle,
    avgSentence: agg.avgSentence,
    shortRatio: agg.shortRatio,
    avgParagraph: agg.avgParagraph,
    headings: agg.headings,
    imagesPerArticle: agg.imagesPerArticle,
    boldPer1000: agg.boldPer1000,
    types: agg.types,
    hooks: agg.hooks,
    topWords: agg.topWords.slice(0, 18),
    adverbs: (agg.adverbs ?? []).slice(0, 12),
    dashParenRatio: agg.dashParenRatio,
    parenPer1000: agg.parenPer1000,
    headingAvgChars: agg.headingAvgChars,
    shortParagraphRatio: agg.shortParagraphRatio,
    titleFeatures: agg.titleFeatures,
  }
}

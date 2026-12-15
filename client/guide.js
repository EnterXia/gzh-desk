import { parseMarkdown } from '../shared/markdown.js'

// 旧版本地总纲把各层原有的小标题也写成了二级标题。
const chapters = new Set(['语言特征','结构模板','选题判断标准','素材使用规范','核心认知框架','视觉风格'])

export function guideSections(markdown, layer = 'writing') {
  const blocks = parseMarkdown(markdown)
  const headings = blocks.filter(block => block.type === 'heading')
  const level = Math.min(...headings.map(block => block.level))
  const local = layer === 'writing' && headings.filter(block => block.level === level && chapters.has(block.text)).length >= 3
  const intro = layer === 'writing' ? '总纲说明' : '分层说明'
  const sections = []
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === level && (!local || chapters.has(block.text))) {
      sections.push({title:block.text.replace(/\*\*|__/g,''), blocks:[]})
    } else {
      if (!sections.length) sections.push({title:headings.length ? intro : '阅读全文', blocks:[]})
      sections.at(-1).blocks.push(block)
    }
  }
  return sections
}

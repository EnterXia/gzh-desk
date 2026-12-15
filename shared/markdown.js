// 公众号工作台共用的 Markdown 解析与渲染。
// 这里刻意不依赖 Node，也不引入第三方库：浏览器预览、微信排版、服务端导出用的是同一份实现，
// 保证「编辑器里看到的」和「复制出去的」是同一套排版。

const SAFE_SCHEMES = /^(https?:|data:image\/|mailto:|#)/i

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeUrl(raw) {
  const url = String(raw ?? '').trim()
  if (!url) return ''
  if (SAFE_SCHEMES.test(url)) return url
  // 相对路径只允许工作台自己的文件目录，避免粘贴进来的奇怪协议
  if (/^(gzh-desk\/|files\/|images\/|\.\/|\.\.\/|demo\/)/.test(url)) return url
  if (/^[\w./-]+\.(?:png|jpe?g|webp|gif|svg|md|html)(?:\?.*)?$/i.test(url)) return url
  return ''
}

function renderInline(raw) {
  const tokens = []
  const hold = (html) => {
    const key = `\u0000${tokens.length}\u0000`
    tokens.push(html)
    return key
  }
  let text = escapeHtml(raw)

  // 代码优先级最高，先摘出来，里面的星号不再参与强调解析
  text = text.replace(/`([^`\n]+)`/g, (_, code) => hold(
    `<code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.88em;background:#f2ede6;border-radius:3px;padding:2px 5px;color:#8a3d2c;">${code}</code>`,
  ))

  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, src, caption) => {
    const url = safeUrl(src)
    if (!url) return alt
    const cap = caption || alt
    return hold(`<img src="${escapeHtml(url)}" alt="${alt}" style="max-width:100%;height:auto;border-radius:2px;display:block;margin:0 auto;" />${cap ? `<span style="display:block;text-align:center;color:#948b82;font-size:12px;line-height:1.6;margin-top:8px;">${cap}</span>` : ''}`)
  })

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const url = safeUrl(href)
    if (!url) return label
    return hold(`<span style="color:#576b95;border-bottom:1px solid rgba(87,107,149,.35);">${label}</span>`)
  })

  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong style="font-weight:600;color:#241f1b;">$1</strong>')
  text = text.replace(/__([^_\n]+)__/g, '<strong style="font-weight:600;color:#241f1b;">$1</strong>')
  text = text.replace(/(^|[\s（(])\*([^*\n]+)\*(?=[\s）)。，,！!？?]|$)/g, '$1<em>$2</em>')

  // eslint-disable-next-line no-control-regex
  return text.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)] ?? '')
}


function splitTableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
}

function isTableSeparator(line) {
  return Boolean(line) && line.includes('-') && /^\s*\|?[\s:|-]+\|?\s*$/.test(line)
}

function renderTable(block, style = '') {
  const head = block.header.map(cell => `<th${style}>${renderInline(cell)}</th>`).join('')
  const rows = block.rows.map(row => `<tr>${block.header.map((_, index) => `<td${style}>${renderInline(row[index] ?? '')}</td>`).join('')}</tr>`).join('')
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`
}

const BLOCK_START = /^(#{1,6}\s|```|>\s?|[-*+]\s+|\d+\.\s+|---+\s*$|!\[[^\]]*\]\([^)]*\)\s*$)/

export function parseMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0

  const paragraph = (buffer) => {
    if (!buffer.length) return
    // 公众号文章里一个换行通常是有意的断行；保留为 <br>，比强行拼成一段更接近作者原稿
    blocks.push({ type: 'paragraph', text: buffer.join('\n') })
  }

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i += 1
      continue
    }

    const fence = /^```\s*(\S*)/.exec(line)
    if (fence) {
      const body = []
      i += 1
      while (i < lines.length && !/^```/.test(lines[i])) {
        body.push(lines[i])
        i += 1
      }
      i += 1
      blocks.push({ type: 'code', lang: fence[1] || '', text: body.join('\n') })
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].replace(/\s+#+\s*$/, '') })
      i += 1
      continue
    }

    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const body = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        body.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocks.push({ type: 'blockquote', blocks: parseMarkdown(body.join('\n')) })
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = splitTableRow(line)
      i += 2
      const rows = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }

    const listItem = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (listItem) {
      const ordered = /\d+\./.test(listItem[2])
      const items = []
      while (i < lines.length) {
        const item = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[i])
        if (!item || /\d+\./.test(item[2]) !== ordered) break
        items.push(item[3])
        i += 1
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    const image = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)\s*$/.exec(line)
    if (image) {
      blocks.push({ type: 'image', alt: image[1], src: image[2], caption: image[3] || image[1] || '' })
      i += 1
      continue
    }

    const buffer = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i])) {
      buffer.push(lines[i])
      i += 1
    }
    paragraph(buffer)
  }
  return blocks
}

const WECHAT = {
  accent: '#b4432f',
  ink: '#2f2a26',
  body: '#3f3a35',
  muted: '#8c8178',
  paper: '#ffffff',
  rule: '#e7e0d7',
  quote: '#f8f4ee',
}

function renderWechatBlocks(blocks) {
  const html = []
  for (const block of blocks) {
    if (block.type === 'heading') {
      const size = block.level <= 1 ? 22 : block.level === 2 ? 19 : 17
      const top = block.level <= 1 ? 0 : 1.9
      html.push(`<h${Math.min(block.level + 1, 4)} style="margin:${top}em 0 .7em;font-size:${size}px;line-height:1.5;font-weight:600;color:${WECHAT.ink};letter-spacing:.2px;">${renderInline(block.text)}</h${Math.min(block.level + 1, 4)}>`)
    } else if (block.type === 'paragraph') {
      html.push(`<p style="margin:0 0 1.25em;font-size:15px;line-height:1.9;letter-spacing:.35px;color:${WECHAT.body};text-align:justify;">${renderInline(block.text).replace(/\n/g, '<br />')}</p>`)
    } else if (block.type === 'blockquote') {
      html.push(`<blockquote style="margin:1.6em 0;padding:14px 16px;background:${WECHAT.quote};border-left:3px solid ${WECHAT.accent};color:#655b52;font-size:14px;line-height:1.85;">${renderWechatBlocks(block.blocks)}</blockquote>`)
    } else if (block.type === 'list') {
      const tag = block.ordered ? 'ol' : 'ul'
      html.push(`<${tag} style="margin:0 0 1.3em;padding-left:1.35em;color:${WECHAT.body};font-size:15px;line-height:1.85;">${block.items.map(item => `<li style="margin:.35em 0;">${renderInline(item)}</li>`).join('')}</${tag}>`)
    } else if (block.type === 'code') {
      html.push(`<pre style="margin:1.4em 0;padding:14px 16px;overflow-x:auto;background:#f6f1e9;border-radius:3px;"><code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.7;color:#4a4038;white-space:pre-wrap;">${escapeHtml(block.text)}</code></pre>`)
    } else if (block.type === 'image') {
      const url = safeUrl(block.src)
      if (!url) continue
      html.push(`<p style="margin:1.8em 0;text-align:center;"><img src="${escapeHtml(url)}" alt="${escapeHtml(block.alt)}" style="max-width:100%;height:auto;border-radius:2px;display:block;margin:0 auto;" />${block.caption ? `<span style="display:block;margin-top:8px;color:${WECHAT.muted};font-size:12px;line-height:1.6;text-align:center;">${escapeHtml(block.caption)}</span>` : ''}</p>`)
    } else if (block.type === 'table') {
      const cell = 'padding:7px 9px;border:1px solid #e7e0d7;font-size:13px;line-height:1.6;text-align:left;'
      html.push(`<table style="width:100%;border-collapse:collapse;margin:1.4em 0;font-size:13px;color:${WECHAT.body};"><thead><tr>${block.header.map(text => `<th style="${cell}background:#f8f4ee;font-weight:600;">${renderInline(text)}</th>`).join('')}</tr></thead><tbody>${block.rows.map(row => `<tr>${block.header.map((_, index) => `<td style="${cell}">${renderInline(row[index] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    } else if (block.type === 'hr') {
      html.push(`<hr style="border:none;border-top:1px solid ${WECHAT.rule};margin:2.2em 0;" />`)
    }
  }
  return html.join('\n')
}

/** 微信正文：所有样式都内联，粘进公众号编辑器后不会丢。 */
export function renderWechatBody(markdown) {
  return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;font-size:15px;line-height:1.9;color:${WECHAT.body};letter-spacing:.35px;">\n${renderWechatBlocks(parseMarkdown(markdown))}\n</section>`
}

/** 完整文章（标题、作者、摘要、封面、正文），用于预览和导出。 */
export function renderWechatArticle({ title = '', author = '', digest = '', body = '', cover = '', publishedAt = '' } = {}) {
  const coverHtml = cover
    ? `<p style="margin:0 0 1.8em;"><img src="${escapeHtml(safeUrl(cover))}" alt="${escapeHtml(title)}" style="width:100%;height:auto;border-radius:2px;display:block;" /></p>`
    : ''
  const meta = [author, publishedAt].filter(Boolean).join(' · ')
  return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;max-width:677px;margin:0 auto;background:#fff;color:${WECHAT.body};">\n${coverHtml}<h1 style="margin:0 0 .5em;font-size:24px;line-height:1.45;font-weight:600;color:#1f1b18;letter-spacing:.2px;">${escapeHtml(title)}</h1>${meta ? `<p style="margin:0 0 1em;font-size:13px;line-height:1.6;color:${WECHAT.muted};">${escapeHtml(meta)}</p>` : ''}${digest ? `<p style="margin:0 0 2em;padding:12px 14px;background:${WECHAT.quote};color:#756b62;font-size:13px;line-height:1.8;">${escapeHtml(digest)}</p>` : ''}${renderWechatBody(body)}\n</section>`
}

const CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f4f0e9; color: #3f3a35; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; }
  .page { max-width: 720px; margin: 0 auto; padding: 56px 32px 96px; background: #fff; min-height: 100vh; }
  .page h1 { font-family: "Songti SC", "STSong", "Noto Serif SC", serif; font-size: 30px; line-height: 1.4; color: #211c18; }
  .note { margin: 0 0 32px; padding: 12px 16px; background: #f8f4ee; color: #7d7268; font-size: 13px; line-height: 1.7; }
  .doc h1, .doc h2, .doc h3 { font-family: "Songti SC", "STSong", "Noto Serif SC", serif; color: #211c18; }
  .doc h1 { font-size: 26px; margin: 0 0 20px; }
  .doc h2 { font-size: 20px; margin: 32px 0 12px; padding-left: 10px; border-left: 3px solid #b4432f; }
  .doc h3 { font-size: 17px; margin: 24px 0 10px; }
  .doc p { font-size: 15px; line-height: 1.9; margin: 0 0 14px; }
  .doc blockquote { margin: 20px 0; padding: 12px 16px; background: #f8f4ee; border-left: 3px solid #b4432f; color: #6d6259; }
  .doc ul, .doc ol { padding-left: 22px; line-height: 1.85; font-size: 15px; }
  .doc img { max-width: 100%; height: auto; display: block; margin: 24px auto; }
  .doc pre { padding: 14px 16px; background: #f6f1e9; overflow-x: auto; border-radius: 3px; }
  .doc hr { border: none; border-top: 1px solid #e7e0d7; margin: 30px 0; }
  .doc table { border-collapse: collapse; width: 100%; font-size: 14px; }
  .doc th, .doc td { border: 1px solid #e7e0d7; padding: 8px 10px; text-align: left; }
`

/** 导出用完整 HTML 页面。 */
export function renderDocument({ title = '未命名', note = '', html = '' }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main class="page">
${note ? `<div class="note">${escapeHtml(note)}</div>` : ''}
<article class="doc">${html}</article>
</main>
</body>
</html>`
}

/** 非微信场景的正文 HTML（不含页面外壳），供导出页和 DNA 资料页复用。 */
export function renderHtmlBody(markdown) {
  return renderHtmlBlocks(parseMarkdown(markdown))
}

export function renderHtmlBlocks(blocks) {
  return blocks.map((block) => {
    if (block.type === 'heading') {
      const tag = `h${Math.min(block.level + 1, 4)}`
      return `<${tag}>${renderInline(block.text)}</${tag}>`
    }
    if (block.type === 'paragraph') return `<p>${renderInline(block.text).replace(/\n/g, '<br />')}</p>`
    if (block.type === 'blockquote') return `<blockquote>${renderMarkdownBlocks(block.blocks)}</blockquote>`
    if (block.type === 'list') {
      const tag = block.ordered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map(item => `<li>${renderInline(item)}</li>`).join('')}</${tag}>`
    }
    if (block.type === 'code') return `<pre><code>${escapeHtml(block.text)}</code></pre>`
    if (block.type === 'image') {
      const url = safeUrl(block.src)
      return url ? `<figure><img src="${escapeHtml(url)}" alt="${escapeHtml(block.alt)}" />${block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : ''}</figure>` : ''
    }
    if (block.type === 'table') return renderTable(block)
    if (block.type === 'hr') return '<hr />'
    return ''
  }).join('\n')
}

/** 非微信场景（DNA 文档、素材说明）的完整 HTML 页面。 */
export function renderMarkdown(markdown, { title = '', note = '' } = {}) {
  return renderDocument({ title, note, html: renderHtmlBody(markdown) })
}

function renderMarkdownBlocks(blocks) {
  return blocks.map((block) => {
    if (block.type === 'paragraph') return `<p>${renderInline(block.text)}</p>`
    if (block.type === 'heading') return `<h${Math.min(block.level + 1, 4)}>${renderInline(block.text)}</h${Math.min(block.level + 1, 4)}>`
    if (block.type === 'list') {
      const tag = block.ordered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map(item => `<li>${renderInline(item)}</li>`).join('')}</${tag}>`
    }
    if (block.type === 'blockquote') return `<blockquote>${renderMarkdownBlocks(block.blocks)}</blockquote>`
    if (block.type === 'table') return renderTable(block)
    return ''
  }).join('')
}

/** 从 Markdown 里提取大纲，编辑器右侧的结构导航用。 */
export function outlineOf(markdown) {
  return parseMarkdown(markdown).filter(block => block.type === 'heading' && block.level >= 2 && block.level <= 3).map(block => ({ level: block.level, text: block.text }))
}

/** 公众号字数：中文按字，英文按词，空白和 Markdown 记号不计。 */
export function wordCount(markdown) {
  const text = String(markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]/g, ' ')
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length
  const words = (text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cjk + words
}

/** 微信标题上限 64 字，摘要 120 字；中文按字符算。 */
export function charCount(text) {
  return Array.from(String(text ?? '')).length
}

export function plainText(markdown) {
  return parseMarkdown(markdown).map((block) => {
    if (block.type === 'paragraph' || block.type === 'heading') return block.text.replace(/[*_`#>[\]]/g, '')
    if (block.type === 'list') return block.items.join('\n')
    if (block.type === 'blockquote') return plainText(block.blocks.map(b => b.text ?? '').join('\n'))
    if (block.type === 'table') return [block.header, ...block.rows].map(row => row.join(' ')).join('\n')
    return ''
  }).filter(Boolean).join('\n')
}

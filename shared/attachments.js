const roles = new Set(['chief','outline','draft','revise','review','voice','fact','decision','research'])
export const REWRITE_DIRECTION = '按当前写作风格改写附件文章，保留原文章节结构、事实、数字和配图。'
export function writingAttachments(task, rows) {
  if (!roles.has(task) || !rows?.length) return {}
  return { attachments: rows }
}

export async function importFiles(files, previous, upload) {
  const byPath = new Map(previous.map(row => [row.path, row]))
  const errors = []
  let chars = previous.reduce((sum,row) => sum + (row.text?.length || 0),0)
  for (const file of files) {
    const path = (file.webkitRelativePath || file.name).normalize()
    if (path.split('/').some(part => part.startsWith('.'))) continue
    try {
      if (byPath.has(path)) throw Error('同名附件已存在，请先移除')
      if (byPath.size >= 60) throw Error('最多 60 个附件')
      if (/\.(md|markdown|txt)$/i.test(path)) {
        if (file.size > 240000) throw Error('文章过长')
        const text = await file.text()
        if (!text.trim() || text.includes('\0') || text.includes('\uFFFD')) throw Error('请使用非空 UTF-8 文本')
        if (chars + text.length > 60000) throw Error('参考文章合计最多 6 万字符')
        chars += text.length
        byPath.set(path,{path,text})
      } else if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
        if (!file.size || file.size > 12000000) throw Error('图片为空或超过 12 MB')
        const {src} = await upload(file)
        byPath.set(path,{path,src})
      } else throw Error('不支持此格式')
    } catch (error) {
      errors.push(path + ' · ' + error.message)
    }
  }
  return { rows:[...byPath.values()], errors }
}

export function referencePacket(rows) {
  const images = rows.filter(row => row.src)
  const paths = new Map(images.map(row => [row.path,row.src]))
  const articles = rows.filter(row => row.text).map(({path,text}) => ({
    文件:path,
    正文:text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (original,alt,link) => {
      if (/^(?:[a-z]+:|\/)/i.test(link)) return original
      let name = link.trim().replace(/\s+"[^"]*"$/, '').replace(/^<|>$/g,'')
      try { name = decodeURIComponent(name).normalize() } catch {}
      const parts = path.split('/').slice(0,-1)
      for (const part of name.split('/')) {
        if (part === '..') parts.pop()
        else if (part && part !== '.') parts.push(part)
      }
      const candidates = images.filter(row => row.path.split('/').at(-1) === parts.at(-1))
      const src = paths.get(parts.join('/')) || (candidates.length === 1 && candidates[0].path === parts.at(-1) && candidates[0].src)
      return src ? '!['+alt+']('+src+')' : '（未导入配图：'+(alt || name)+'）'
    }),
  }))
  return {参考文章:articles,配图:images.map(({path,src})=>({文件:path,地址:src}))}
}

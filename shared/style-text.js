// 只转换旧版档案的展示文字，不改写用户保存的档案或文章。
export function styleText(value) {
  return String(value ?? '')
    .replace(/\s*·\s*写作\s*DNA$/i, '')
    .replace(/写作\s*DNA/gi, '风格档案')
    .replace(/语言\s*DNA/gi, '语言风格')
    .replace(/writing[- ]DNA/gi, '写作总纲')
}

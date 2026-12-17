/** 括号没闭合就补上，字符串没写完就收尾。只补结构，不改内容。 */
function closeJson(text) {
  let inString = false
  let escaped = false
  const stack = []
  for (const char of text) {
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\' && inString) {
      escaped = true
      continue
    }
    if (char === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (char === '{' || char === '[') stack.push(char)
    else if (char === '}' || char === ']') stack.pop()
  }
  let out = text.replace(/[\s,]+$/, '')
  if (inString) out += '"'
  while (stack.length) out += stack.pop() === '{' ? '}' : ']'
  return out
}

function jsonErrorPosition(error) {
  const match = /at position (\d+)/.exec(String(error?.message ?? ''))
  return match ? Number(match[1]) : -1
}

/**
 * 修字符串里没转义的英文双引号：判断一个引号是不是收尾，看它后面第一个非空白字符，
 * 只有是 , } ] : 或到底才算收尾，否则它只是正文内容，补上反斜杠。
 */
export function escapeInnerQuotes(text) {
  const body = String(text ?? '')
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (escaped) {
      out += char
      escaped = false
      continue
    }
    if (char === '\\') {
      out += char
      if (inString) escaped = true
      continue
    }
    if (char === '"') {
      if (!inString) {
        inString = true
        out += char
        continue
      }
      let cursor = index + 1
      while (cursor < body.length && /\s/.test(body[cursor])) cursor += 1
      const rest = body.slice(cursor)
      // 收尾引号后面要么是结构符号，要么直接接下一个键（漏了逗号的常见写法 `"a":"x" "b":"y"`）。
      const closing = rest === ''
        || /^[,}\]:]/.test(rest)
        || /^"(?:[^"\\]|\\.)*"\s*:/.test(rest)
        || /^[A-Za-z_$][\w$-]*"\s*:/.test(rest)
      if (closing) {
        inString = false
        out += char
      } else {
        out += '\\"'
      }
      continue
    }
    out += char
  }
  return out
}

function jsonCandidates(body) {
  const pieces = [closeJson(body)]
  let position = -1
  try {
    JSON.parse(body)
  } catch (error) {
    position = jsonErrorPosition(error)
  }
  if (position > 0) {
    pieces.push(closeJson(`${body.slice(0, position)},${body.slice(position)}`))
    pieces.push(closeJson(body.slice(0, position)))
  }
  let cursor = body.length
  for (let index = 0; index < 6; index += 1) {
    const cut = Math.max(body.lastIndexOf(',', cursor - 1), body.lastIndexOf(':', cursor - 1))
    if (cut <= 0) break
    pieces.push(closeJson(body.slice(0, cut)))
    cursor = cut
  }
  return pieces
}

/**
 * 模型偶尔把 JSON 写坏：少个逗号、字符串没闭合、末尾被截断。
 * 先按报错位置补逗号或砍掉那一段，再退化成一段段丢尾巴，救回多少算多少；救不回来返回 null。
 */
export function repairJson(text) {
  const body = String(text ?? '').trim()
  if (!body) return null
  const fixed = escapeInnerQuotes(body)
  const pieces = fixed === body ? jsonCandidates(body) : [...jsonCandidates(fixed), ...jsonCandidates(body)]
  for (const piece of pieces) {
    try {
      const parsed = JSON.parse(piece)
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) return parsed
    } catch {}
  }
  return null
}

/**
 * 从模型输出里取 JSON，容忍代码块、前后说明文字，以及写坏的结构。
 * repair=false 时只认严格结构：调用方自己有一套更懂的补捞逻辑（比如选题列表）。
 */
export function extractJson(text, { repair = true } = {}) {
  const raw = String(text ?? '').trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
  const body = fenced ? fenced[1] : raw
  try {
    return JSON.parse(body)
  } catch {}
  const start = body.search(/[{[]/)
  if (start >= 0) {
    const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
    const slice = body.slice(start, end >= start ? end + 1 : body.length)
    try {
      return JSON.parse(slice)
    } catch {}
    if (repair) {
      const repaired = repairJson(slice)
      if (repaired) return repaired
    }
  }
  if (repair) {
    const salvaged = repairJson(body)
    if (salvaged) return salvaged
  }
  throw new Error('模型没有返回 JSON')
}

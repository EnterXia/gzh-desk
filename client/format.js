// 工作台里统一的时间、数字和状态文案。
export const STATUS = {
  draft: { label: '草稿', tone: 'neutral' },
  drafting: { label: '写作中', tone: 'amber' },
  ready: { label: '待发布', tone: 'blue' },
  review: { label: '审校中', tone: 'violet' },
  scheduled: { label: '已排期', tone: 'green' },
  published: { label: '已发布', tone: 'ink' },
  open: { label: '待写', tone: 'neutral' },
  writing: { label: '写作中', tone: 'amber' },
  used: { label: '已用', tone: 'green' },
  archived: { label: '归档', tone: 'neutral' },
}

export function statusMeta(status) {
  return STATUS[status] ?? { label: status || '未知', tone: 'neutral' }
}

export function formatNumber(value) {
  const n = Number(value) || 0
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)} 亿`
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万`
  if (n >= 1000) return n.toLocaleString('zh-CN')
  return String(n)
}

export function formatDate(iso, withTime = false) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const base = sameYear ? `${date.getMonth() + 1} 月 ${date.getDate()} 日` : `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
  if (!withTime) return base
  return `${base} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function relativeDate(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return formatDate(iso)
}

export function readingTime(words) {
  return Math.max(1, Math.round((Number(words) || 0) / 420))
}

export function monthMatrix(year, month) {
  const first = new Date(year, month, 1)
  const start = (first.getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < start; i += 1) cells.push(null)
  for (let day = 1; day <= days; day += 1) cells.push(new Date(year, month, day))
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

export function toDateInput(date) {
  const d = new Date(date)
  const offset = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - offset).toISOString().slice(0, 10)
}

export function toDateTimeInput(date) {
  const d = new Date(date)
  const offset = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - offset).toISOString().slice(0, 16)
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

import type { WritingStatus } from '../../../shared/contracts/writing'

// 空闲状态和游标未变化的响应都可以没有 session。
export function readStatus(data: unknown): WritingStatus {
  if (!data || typeof data !== 'object' || !('active' in data) || typeof data.active !== 'boolean') {
    throw new Error('宿主未返回有效的写作任务状态')
  }
  const status = data as WritingStatus
  if (status.session && (status.session.schema !== 1 || !status.session.steps || !status.runId)) {
    throw new Error('协作记录版本不兼容，请更新工作台')
  }
  return status
}

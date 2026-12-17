export type Phase = 'running' | 'saving' | 'done' | 'paused' | 'stopped' | 'error' | 'blocked'
export interface Step {
  started?: number
  ended?: number
  round?: number
  response?: unknown
  failure?: string
  text?: string
  versions?: Step[]
  [key: string]: unknown
}
export type WorkflowEvent = Step & { task: string }
export interface Session {
  schema: 1
  revision: string
  phase?: Phase
  approved: string[]
  checkpoint?: string | null
  error?: string | null
  steps: Record<string, Step>
  mode: 'quick' | 'standard' | 'deep'
  direction: string
  leader?: boolean
  planFirst?: boolean
  round?: number
  keepRound?: number
  runId?: string
}
export interface Article {
  id: string
  title: string
  updatedAt: string
  body: string
  digest?: string
  column?: string
  tags?: string[]
  status?: string
  dnaId?: string | null
  cover?: string | null
  topic?: object | null
}
export type Patch = Partial<Omit<Article, 'id' | 'updatedAt'>>
export type Write = (patch: Patch, version: string, label?: string) => Promise<{ article?: Article }[]>
export interface WritingStatus {
  active: boolean
  cursor?: string
  runId?: string
  session?: Session
  pending?: Article
  warning?: string
}

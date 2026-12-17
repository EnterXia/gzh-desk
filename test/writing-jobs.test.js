import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/store.js'
import { WorkspaceRepository } from '../src/repositories/workspace.js'
import { WritingJobs } from '../src/jobs/writing.js'
import { blankDraft } from '../shared/blank-draft.js'
import { articleDna } from '../shared/writing-style.js'

async function fixture(t, intercept, pending = false) {
  const root = await mkdtemp(join(tmpdir(), 'gzh-writing-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store(join(root, 'state.json'))
  const repository = new WorkspaceRepository(store)
  const state = await store.read()
  const article = pending ? blankDraft({}) : state.articles[0]
  const dna = articleDna(state, article)
  const revision = JSON.stringify([article.updatedAt, dna?.id, dna?.updatedAt])
  const base = { schema: 1, leader: true, direction: '写作测试', mode: 'standard', revision, approved: [], steps: {} }
  const calls = []
  const jobs = new WritingJobs(repository, async (payload, signal) => {
    const { task } = payload
    calls.push(task)
    await intercept?.(task, signal)
    const data = {
      chief: { brief: '直接写', reason: '已有材料' },
      outline: { direction: '方向', thesis: '主张', titles: ['标题'], digest: '摘要', structure: [{ heading: '标题' }] },
      finalize: { titles: ['成稿'], options: ['摘要'] },
    }[task] ?? { summary: '通过', edits: [], blockers: [] }
    return { engine: 'model', data, text: '后台生成的正文' }
  }, root)
  const id = article.id
  const input = { id, base, pending: pending ? article : undefined }
  const finish = async () => { await jobs.active.get(id)?.finished; return jobs.status(id) }
  return { root, store, repository, jobs, id, input, calls, finish }
}

test('后台任务不依赖页面轮询，临时稿只创建一次，重载后可查成稿', async t => {
  const { root, repository, jobs, input, finish, id, calls } = await fixture(t, null, true)
  await jobs.start(input)
  const result = await finish()
  assert.equal(result.session.phase, 'done', result.session.error)
  assert.equal(result.pending, undefined)
  assert.equal((await repository.article(id)).body, '后台生成的正文')
  assert.equal(calls.at(-1), 'fact')
  assert.deepEqual(await new WritingJobs(repository, null, root).status(id), result)
  await jobs.remove(id)
  assert.equal((await jobs.status(id)).session, undefined)
})

test('同稿拒绝并发，旧任务停止请求不影响新任务，取消不写入正文', async t => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const { jobs, repository, input, finish, id } = await fixture(t, () => gate)
  const before = await repository.article(id)
  const job = await jobs.start(input)
  await assert.rejects(jobs.start(input), /已有协作任务/)
  jobs.stop(id, 'old')
  assert.equal(jobs.active.get(id).controller.signal.aborted, false)
  jobs.stop(id, job.runId)
  release()
  assert.equal((await finish()).session.phase, 'stopped')
  assert.deepEqual(await repository.article(id), before)
})

test('分阶段确认恢复时复用已完成方案', async t => {
  const { jobs, input, finish, calls } = await fixture(t)
  input.base.manual = true
  await jobs.start(input)
  const paused = await finish()
  assert.equal(paused.session.checkpoint, 'outline')
  await jobs.start({ ...input, base: paused.session })
  assert.equal((await finish()).session.checkpoint, 'audit0')
  assert.equal(calls.filter(key => key === 'outline').length, 1)
})

test('任务期间发生外部编辑时保留新稿，禁止直接覆盖', async t => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const { repository, jobs, input, finish, id } = await fixture(t, () => gate)
  await jobs.start(input)
  await repository.execute([{ type: 'article.update', id, patch: { body: '作者修订' } }])
  release()
  const result = await finish()
  assert.equal(result.session.phase, 'error')
  assert.match(result.session.error, /已变化/)
  assert.equal((await repository.article(id)).body, '作者修订')
})

test('宿主重启只恢复已完成的检查点，不擅自重发模型请求', async t => {
  let release, entered
  const gate = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { entered = resolve })
  const { root, jobs, repository, input, id, finish } = await fixture(t, task => {
    if (task === 'draft') { entered(); return gate }
  })
  await jobs.start(input)
  await started
  await jobs.active.get(id).writes
  const reader = new WritingJobs(repository, () => assert.fail('读取状态不应调用模型'), root)
  const saved = await reader.status(id)
  assert.equal(saved.active, false)
  assert.equal(saved.session.phase, 'stopped')
  assert.ok(saved.session.steps.outline.ended)
  assert.equal(saved.session.steps.draft, undefined)
  jobs.dispose()
  release()
  await finish()
})

test('过期任务、过期版本及旧游标不能干扰新协作', async t => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const { jobs, input, finish, id, calls } = await fixture(t, () => gate)
  await assert.rejects(jobs.start({ ...input, base: { ...input.base, revision: '旧版本' } }), /已变化/)
  await assert.rejects(jobs.start({ ...input, base: { ...input.base, runId: '旧协作' } }), /已变化/)
  assert.equal(calls.length, 0)
  const first = await jobs.start(input)
  const current = await jobs.status(id)
  assert.equal((await jobs.status(id, current.cursor)).session, undefined)
  assert.equal((await jobs.status(id, '旧游标')).runId, first.runId)
  jobs.stop(id, first.runId)
  release()
  await finish()
  assert.doesNotThrow(() => jobs.stop(id))
})

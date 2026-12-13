import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'gzh-store-'))
process.env.DSH_HOME = home
const { Store } = await import('../src/store.js')
const { Settings, normalizeModels, normalizeDiscovery, SETTINGS_DEFAULTS } = await import('../src/settings.js')

test('Store 持久化、撤销与重做', async () => {
  const store = new Store(join(home, 'state.json'))
  await store.load()
  const original = store.value.articles.length
  await store.mutate('新建文章', state => { state.articles.unshift({ id: 'x', title: '新文章' }) })
  assert.equal(store.value.articles.length, original + 1)
  const undone = await store.undo()
  assert.equal(undone.undone, '新建文章')
  assert.equal(store.value.articles.length, original)
  const redone = await store.redo()
  assert.equal(redone.redone, '新建文章')
  assert.equal(store.value.articles.length, original + 1)

  const second = new Store(join(home, 'state.json'))
  await second.load()
  assert.equal(second.value.articles.length, original + 1)
})

test('Settings 每个用途各存一份模型，互不影响', async () => {
  const settings = new Settings(join(home, 'settings-a.json'))
  const value = await settings.get()
  for (const role of ['writing', 'dna', 'topics', 'images']) assert.equal(value.models[role].provider, '')
  assert.equal(value.models.images.size, '1536x864')

  await settings.save({ models: { writing: { provider: 'deepseek', model: 'deepseek-chat' } } })
  const again = new Settings(join(home, 'settings-a.json'))
  const loaded = await again.get()
  assert.equal(loaded.models.writing.model, 'deepseek-chat')
  assert.equal(loaded.models.dna.model, '')

  await again.save({ models: { dna: { provider: 'zhipu', model: 'glm-4' } } })
  const third = await new Settings(join(home, 'settings-a.json')).get()
  assert.equal(third.models.writing.model, 'deepseek-chat')
  assert.equal(third.models.dna.provider, 'zhipu')
})

test('老版本的 assistant / images 会迁移成按用途的模型', async () => {
  const file = join(home, 'settings-legacy.json')
  await writeFile(file, JSON.stringify({
    assistant: { provider: 'deepseek', model: 'deepseek-v4', reasoningEffort: '' },
    images: { provider: 'deepseek', model: 'vision-1', size: '1024x1024' },
    exportDir: '~/out',
  }))
  const loaded = await new Settings(file).get()
  assert.equal(loaded.models.writing.model, 'deepseek-v4')
  assert.equal(loaded.models.dna.model, 'deepseek-v4')
  assert.equal(loaded.models.topics.model, 'deepseek-v4')
  assert.equal(loaded.models.images.model, 'vision-1')
  assert.equal(loaded.models.images.size, '1024x1024')
  assert.equal(loaded.exportDir, '~/out')
  assert.equal(loaded.assistant, undefined)
})

test('normalizeModels 忽略未知用途并补默认', () => {
  const models = normalizeModels({ writing: { provider: 'a', model: 'b' }, nope: { provider: 'x', model: 'y' } })
  assert.deepEqual(Object.keys(models).sort(), ['dna', 'images', 'topics', 'writing'])
  assert.equal(models.writing.provider, 'a')
  assert.equal(models.nope, undefined)
  assert.equal(models.dna.provider, '')
})

test('normalizeDiscovery 夹紧间隔并保留旧值', () => {
  assert.equal(normalizeDiscovery({ hours: 999 }).hours, 168)
  assert.equal(normalizeDiscovery({ hours: 0 }).hours, 1)
  assert.equal(normalizeDiscovery({}).hours, SETTINGS_DEFAULTS.discovery.hours)
  assert.equal(normalizeDiscovery({ auto: true }, { useWeb: false }).auto, true)
  assert.equal(normalizeDiscovery({}, { useWeb: false }).useWeb, false)
  assert.equal(normalizeDiscovery({ keywords: 'x'.repeat(900) }).keywords.length, 400)
})

test('normalizeDiscovery 记住热点方向和节奏，认不出来就退回默认', () => {
  assert.equal(normalizeDiscovery({}).mode, 'daily')
  assert.equal(normalizeDiscovery({}).direction, 'general')
  assert.equal(normalizeDiscovery({}).count, 6)
  assert.equal(normalizeDiscovery({ mode: 'interval' }).mode, 'interval')
  assert.equal(normalizeDiscovery({ mode: 'nope' }).mode, 'daily')
  assert.equal(normalizeDiscovery({ direction: 'health' }).direction, 'health')
  assert.equal(normalizeDiscovery({ direction: 'nope' }, { direction: 'ai' }).direction, 'general')
  assert.equal(normalizeDiscovery({ count: 99 }).count, 10)
  assert.equal(normalizeDiscovery({ count: 1 }).count, 3)
  assert.equal(normalizeDiscovery({ count: 'x' }).count, 6)
  assert.equal(normalizeDiscovery({}, { direction: 'edu' }).direction, 'edu')
})

test('discovery 里存得下热点源：开关、自定义源、条数上限都过一遍规范化', () => {
  const fresh = normalizeDiscovery({})
  assert.equal(fresh.sources.enabled.baidu, true)
  assert.equal(fresh.sources.enabled.weibo, undefined, '要登录的源已经整条删掉，不是关掉')
  assert.deepEqual(fresh.sources.custom, [])
  assert.equal(fresh.sources.limit, 40)

  const saved = normalizeDiscovery({
    sources: {
      enabled: { baidu: false, toutiao: true, 乱七八糟: true },
      custom: [{ name: '我的榜', url: 'https://list.example/rank', format: 'html', pattern: '<a>(?<title>[^<]+)</a>' }],
      limit: 12,
    },
  })
  assert.equal(saved.sources.enabled.baidu, false)
  assert.equal(saved.sources.enabled.toutiao, true)
  assert.equal(saved.sources.enabled['乱七八糟'], undefined)
  assert.equal(saved.sources.custom.length, 1)
  assert.equal(saved.sources.custom[0].name, '我的榜')
  assert.equal(saved.sources.limit, 12)
})

test('只改方向时不会把热点源配置抹掉', () => {
  const before = normalizeDiscovery({ sources: { enabled: { baidu: false } } })
  const after = normalizeDiscovery({ direction: 'health' }, before)
  assert.equal(after.direction, 'health')
  assert.equal(after.sources.enabled.baidu, false, '没提到的字段沿用旧配置')
})

test.after(async () => { await rm(home, { recursive: true, force: true }) })

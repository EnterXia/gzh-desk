import test from 'node:test'
import assert from 'node:assert/strict'
import { CORPUS_META, dateOf, pickCorpusFiles, readCorpus, skipNote, titleOf } from '../src/corpus.js'
import { LAYER_FILES } from '../src/export.js'

// 假的 File：只实现本模块用到的两个字段
const fake = (name, text) => ({ name, text: async () => text })
const body = word => `${word}\n\n${'正文'.repeat(60)}`

test('整个文件夹进来，只留下文章：图片、说明文档、重复、太短的都挡掉', async () => {
  const files = [
    fake('2026-11-06_这可能是美国AI最魔幻的一天。.md', body('# 这可能是美国AI最魔幻的一天。')),
    fake('2026-11-09_我做了一个监控免费Token的网站。.md', body('# 我做了一个监控免费Token的网站。')),
    fake('README.md', body('# 数字生命卡兹克 · 历史文章存档')),
    fake('语言DNA.md', body('# 语言DNA')),
    fake('01-语言DNA.md', body('# 语言DNA（导出副本）')),
    fake('写作视角与认知框架.md', body('# 写作视角与认知框架')),
    fake('images/cover.png', 'binary'),
    fake('images/photo.jpg', 'binary'),
    fake('太短.md', '# 短'),
    fake('2026-11-06_这可能是美国AI最魔幻的一天。.md', body('# 重复')),
  ]
  const { rows, skipped } = await readCorpus(files)
  assert.deepEqual(rows.map(row => row.name), [
    '2026-11-06_这可能是美国AI最魔幻的一天。.md',
    '2026-11-09_我做了一个监控免费Token的网站。.md',
  ])
  assert.deepEqual(skipped, { meta: 4, other: 2, repeat: 1, thin: 1 })
  assert.equal(skipNote(skipped), '4 个说明文档、2 个非文本文件、1 个重复、1 篇太短')
})

test('已经导出的六层文档，换个序号前缀也认得出来', () => {
  // 导出的文件名带着 01- 这样的序号，回导时不该被当成文章
  for (const file of Object.values(LAYER_FILES)) {
    const { rows, skipped } = pickCorpusFiles([fake(file, body('# x'))])
    assert.equal(rows.length, 0, `${file} 应该被跳过`)
    assert.equal(skipped.meta, 1, `${file} 应该算说明文档`)
  }
  assert.ok(CORPUS_META.includes('Writing-DNA.md'))
})

test('日期认到日，认不出就留空', () => {
  assert.equal(dateOf('2026-11-06_标题.md'), '2026-11-06')
  assert.equal(dateOf('2026-11-06 标题.md'), '2026-11-06')
  assert.equal(dateOf('2026年11月6日_标题.md'), '2026-11-06')
  assert.equal(dateOf('2026-11_标题.md'), '2026-11')
  assert.equal(dateOf('随手记.md'), '')
})

test('标题取正文一级标题，没有就用文件名', () => {
  assert.equal(titleOf('# 这可能是美国AI最魔幻的一天。\n\n正文', '2026-11-06_x.md'), '这可能是美国AI最魔幻的一天。')
  assert.equal(titleOf('没有标题的正文', '2026-11-06_兜底标题.md'), '2026-11-06_兜底标题')
})

test('读语料：标题、日期、字数、html 标记都跟着走', async () => {
  const { rows, skipped } = await readCorpus([
    fake('2026-11-06_这可能是美国AI最魔幻的一天。.md', body('# 这可能是美国AI最魔幻的一天。')),
    fake('2026-11-09_某篇 html.html', body('<h1>网页存档</h1>')),
    fake('短.md', '# 短'),
  ])
  assert.equal(rows.length, 2)
  assert.equal(skipped.thin, 1)
  assert.deepEqual(rows.map(row => row.title), ['这可能是美国AI最魔幻的一天。', '2026-11-09_某篇 html'])
  assert.deepEqual(rows.map(row => row.date), ['2026-11-06', '2026-11-09'])
  assert.equal(rows[0].html, undefined)
  assert.equal(typeof rows[1].html, 'string')
})

test('一个文件读不动，只跳过它，不拖垮整批', async () => {
  const broken = { name: '2026-11-10_读不动的.md', text: async () => { throw new Error('device is gone') } }
  const { rows, skipped } = await readCorpus([broken, fake('2026-11-11_正常.md', body('# 正常'))])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].name, '2026-11-11_正常.md')
  assert.equal(skipped.other, 1)
})

test('不同目录里的同名文件是两篇，不是重复', async () => {
  const a = { name: '文章.md', webkitRelativePath: '甲/文章.md', text: async () => body('# 甲') }
  const b = { name: '文章.md', webkitRelativePath: '乙/文章.md', text: async () => body('# 乙') }
  const { rows, skipped } = await readCorpus([a, b])
  assert.equal(rows.length, 2)
  assert.equal(skipped.repeat, 0)
})

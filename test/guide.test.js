import test from 'node:test'
import assert from 'node:assert/strict'
import { guideSections } from '../client/guide.js'
import { renderHtmlBody, renderHtmlBlocks } from '../shared/markdown.js'

test('总纲保留导语，将本地统计的小标题归入对应章节', () => {
  const sections = guideSections('> 说明\n\n## 语言特征\n## 高频词\n正文\n## 结构模板\n## 共性骨架\n正文\n## 视觉风格\n正文')
  assert.deepEqual(sections.map(s=>s.title), ['总纲说明','语言特征','结构模板','视觉风格'])
  assert.equal(sections[1].blocks[0].text,'高频词')
})

test('模型总纲保留子标题、代码与列表，不把代码中的标题拆成章节', () => {
  const body = '### 示例\n\n```\n## 标题\n```\n\n- 第一条\n- 第二条'
  const sections = guideSections('## 语言\n'+body+'\n\n## 结构\n正文')
  assert.equal(sections.length,2)
  assert.equal(renderHtmlBlocks(sections[0].blocks), renderHtmlBody(body))
})

test('没有章节的旧稿也能展开阅读全文', () => {
  const [section] = guideSections('第一段\n\n第二段')
  assert.equal(section.title,'阅读全文')
  assert.equal(section.blocks.length,2)
})

test('六个分层独立展示二级标题，不套用总纲的章节归并规则', () => {
  const markdown = '> 内容简介\n\n## 语言特征\n## 高频词\n正文\n## 结构模板\n## 视觉风格\n正文'
  for (const layer of ['l1','l2','l3','l4','l5','l6']) {
    const sections = guideSections(markdown, layer)
    assert.deepEqual(sections.map(s=>s.title), ['分层说明','语言特征','高频词','结构模板','视觉风格'])
  }
})

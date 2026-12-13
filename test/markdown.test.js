import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkdown, renderHtmlBody, renderWechatBody, renderDocument, outlineOf, wordCount, charCount } from '../shared/markdown.js'

test('解析标题、段落、列表和引用', () => {
  const blocks = parseMarkdown('# 标题\n\n## 小节\n\n第一段\n第二行\n\n- 一\n- 二\n\n> 引用')
  assert.equal(blocks[0].type, 'heading')
  assert.equal(blocks[1].level, 2)
  assert.equal(blocks[2].type, 'paragraph')
  assert.match(blocks[2].text, /第一段\n第二行/)
  assert.equal(blocks[3].items.length, 2)
  assert.equal(blocks[4].type, 'blockquote')
})

test('解析管道表格并渲染为 table', () => {
  const md = '| 词 | 次数 |\n| --- | --- |\n| 写 | 18 |\n| 问题 | 13 |'
  const blocks = parseMarkdown(md)
  assert.equal(blocks[0].type, 'table')
  assert.deepEqual(blocks[0].header, ['词', '次数'])
  assert.deepEqual(blocks[0].rows[0], ['写', '18'])
  const html = renderHtmlBody(md)
  assert.match(html, /<table>/)
  assert.match(html, /<th>词<\/th>/)
  assert.match(html, /<td>18<\/td>/)
})

test('微信正文使用内联样式，并过滤危险链接', () => {
  const html = renderWechatBody('## 标题\n\n**重点** [坏链接](javascript:alert(1)) [好链接](https://example.com)\n\n![图](https://example.com/a.png)')
  assert.match(html, /font-size:19px/)
  assert.match(html, /<strong[^>]*>重点<\/strong>/)
  assert.match(html, /https:\/\/example.com/)
  assert.doesNotMatch(html, /javascript:/)
  assert.match(html, /<img[^>]+src="https:\/\/example.com\/a.png"/)
})

test('导出页面包含标题、说明和正文', () => {
  const html = renderDocument({ title: '测试文档', note: '本地生成', html: '<p>正文</p>' })
  assert.match(html, /<title>测试文档<\/title>/)
  assert.match(html, /本地生成/)
  assert.match(html, /<p>正文<\/p>/)
})

test('大纲、字数与字符数', () => {
  const md = '## 第一节\n\n内容\n\n### 第二节\n\n中文 English 123'
  assert.deepEqual(outlineOf(md), [{ level: 2, text: '第一节' }, { level: 3, text: '第二节' }])
  assert.ok(wordCount(md) >= 7)
  assert.equal(charCount('你好🙂'), 3)
})

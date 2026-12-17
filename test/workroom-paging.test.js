import test from 'node:test'
import assert from 'node:assert/strict'

const { WORKROOM_PAGE_SIZE, pageForActive, pageWindow } = await import('../client/workroom-paging.js')

const nodes = count => Array.from({ length: count }, (_, index) => ({ id: `node-${index}` }))

test('启用第七个热源时七个站点同页显示，不再只剩当前站', () => {
  const list = nodes(7)
  const page = pageForActive(list, 'node-6')
  const view = pageWindow(list, page)
  assert.equal(WORKROOM_PAGE_SIZE, 8)
  assert.equal(page, 0)
  assert.equal(view.pages, 1)
  assert.deepEqual(view.items.map(node => node.id), list.map(node => node.id))
})

test('超过八页容量时分页并定位当前站点所在页', () => {
  const list = nodes(10)
  assert.equal(pageForActive(list, 'node-8'), 1)
  assert.deepEqual(pageWindow(list, 1).items.map(node => node.id), ['node-8', 'node-9'])
  assert.equal(pageWindow(list, 10).pages, 2)
  assert.equal(pageWindow(list, 99).page, 1)
  assert.equal(pageWindow(list, -1).page, 0)
  assert.equal(pageWindow([], 0).items.length, 0)
})

test('没有选中节点时停在第一页', () => {
  assert.equal(pageForActive(nodes(9), null), 0)
  assert.equal(pageForActive(undefined, 'node-0'), 0)
})

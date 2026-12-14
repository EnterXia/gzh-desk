import test from 'node:test'
import assert from 'node:assert/strict'
import { extractJson, repairJson } from '../src/ai.js'

test('extractJson：代码块与前后说明文字都能剥掉', () => {
  assert.deepEqual(extractJson('好的，结果如下：\n```json\n{"a":1}\n```\n以上。'), { a: 1 })
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 })
})

test('extractJson：少一个逗号也能救回来（真实踩过）', () => {
  assert.deepEqual(extractJson('{"title":"a" "genre":"b"}'), { title: 'a', genre: 'b' })
})

test('extractJson：字符串没闭合、末尾被截断，收尾后照样能读', () => {
  assert.deepEqual(extractJson('{"title":"abcdef","genre":"de'), { title: 'abcdef', genre: 'de' })
})

test('extractJson：引号里有逗号又断在半截时，至少保住前面读出来的键', () => {
  assert.deepEqual(extractJson('{"title":"abc, "genre":"de'), { title: 'abc, ' })
})

test('extractJson：整个对象没闭合时不报错，补上括号读出已有的键', () => {
  assert.deepEqual(extractJson('说明：{"a":1,"b":2'), { a: 1, b: 2 })
})

test('extractJson：根本不像 JSON 时仍然报错', () => {
  assert.throws(() => extractJson('我看不出这段在写什么。'), /没有返回 JSON/)
})

test('repairJson：救不出任何键时返回 null，不拿空对象冒充成功', () => {
  assert.equal(repairJson('{}'), null)
  assert.equal(repairJson(''), null)
  assert.equal(repairJson('随便说两句'), null)
})

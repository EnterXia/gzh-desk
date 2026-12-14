import test from 'node:test'
import assert from 'node:assert/strict'
import { callJson, callModel, escapeInnerQuotes, JSON_PURPOSE, repairJson } from '../src/ai.js'

/** DSH 的 llm 接口没有 response_format，要 JSON 只能靠 emit_json 工具；这里盯住请求和取回两条线。 */
function ctxWith(handler) {
  const requests = []
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      if (name !== 'llm') return undefined
      return {
        prepareCall: async () => ({
          config: {},
          stream: async function* (request) {
            requests.push(request)
            yield* handler(request, requests.length)
          },
        }),
      }
    },
  }
  return { ctx, requests }
}

const stop = { type: 'finish', reason: { kind: 'stop' } }

test('json 模式给请求挂上 emit_json 工具和 purpose，并从 tool-call 增量里取回对象', async () => {
  const { ctx, requests } = ctxWith(async function* () {
    yield { type: 'tool-call-delta', id: 'call_1', name: 'emit_json', argumentsDelta: '{"thesis":' }
    yield { type: 'tool-call-delta', id: 'call_1', argumentsDelta: '"把流水线拆开看"}' }
    yield stop
  })
  const result = await callModel(ctx, { role: 'writing', system: 's', user: 'u', json: true })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].tools?.[0]?.name, 'emit_json')
  assert.equal(requests[0].purpose, JSON_PURPOSE)
  assert.equal(result.text, '')
  assert.deepEqual(result.json, { thesis: '把流水线拆开看' })
})

test('完整 tool-call 分片到达时以它为准', async () => {
  const { ctx } = ctxWith(async function* () {
    yield { type: 'tool-call-delta', id: 'call_1', name: 'emit_json', argumentsDelta: '{"a":' }
    yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'call_1', name: 'emit_json', arguments: '{"a":1,"b":2}' } }
    yield stop
  })
  const result = await callModel(ctx, { role: 'writing', system: 's', user: 'u', json: true })
  assert.deepEqual(result.json, { a: 1, b: 2 })
})

test('模型没走工具就从正文里捞，行为与以前一致', async () => {
  const { ctx, requests } = ctxWith(async function* () {
    yield { type: 'text-delta', text: '好的，结果如下：\n```json\n{"thesis":"正文里也能取"}\n```' }
    yield stop
  })
  const result = await callJson(ctx, { role: 'writing', system: 's', user: 'u' })
  assert.deepEqual(result.data, { thesis: '正文里也能取' })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].tools?.[0]?.name, 'emit_json')
})

test('网关不认 tools 参数时退化重来一次，第二次不再带工具', async () => {
  const { ctx, requests } = ctxWith(async function* () {
    if (requests.length === 1) throw new Error('unsupported parameter: tools')
    yield { type: 'text-delta', text: '{"thesis":"退化成功"}' }
    yield stop
  })
  const result = await callJson(ctx, { role: 'writing', system: 's', user: 'u' })
  assert.deepEqual(result.data, { thesis: '退化成功' })
  assert.equal(requests.length, 2)
  assert.equal(requests[0].tools?.[0]?.name, 'emit_json')
  assert.equal(requests[1].tools, undefined)
  assert.equal(requests[1].purpose, undefined)
})

test('工具只回了空壳 {} 不算结果，退回去读正文', async () => {
  const { ctx } = ctxWith(async function* () {
    yield { type: 'tool-call-delta', id: 'call_1', name: 'emit_json', argumentsDelta: '{}' }
    yield { type: 'text-delta', text: '{"thesis":"正文兜底"}' }
    yield stop
  })
  const result = await callJson(ctx, { role: 'writing', system: 's', user: 'u' })
  assert.deepEqual(result.data, { thesis: '正文兜底' })
})

test('跟工具无关的失败不重试，错误原样抛给调用方', async () => {
  const { ctx, requests } = ctxWith(async function* () {
    throw new Error('unauthorized: bad api key')
  })
  await assert.rejects(() => callJson(ctx, { role: 'writing', system: 's', user: 'u' }), /unauthorized/)
  assert.equal(requests.length, 1)
})

test('字符串里漏转义的英文双引号能修回来，结构引号不受影响', () => {
  const broken = '{"summary":"稿中把"加测的算在里面"也算进去了","blockers":["a"],"edits":["b"]}'
  const parsed = repairJson(broken)
  assert.deepEqual(parsed, {
    summary: '稿中把"加测的算在里面"也算进去了',
    blockers: ['a'],
    edits: ['b'],
  })
  // 合法 JSON 原样通过，不会被乱改
  const good = '{"summary":"中文引号「」不用处理","blockers":[],"edits":[]}'
  assert.equal(escapeInnerQuotes(good), good)
  assert.deepEqual(repairJson(good), { summary: '中文引号「」不用处理', blockers: [], edits: [] })
})

test('工具参数被 DSH 判为非法 JSON 时，用攒下的参数文本修复取回', async () => {
  const { ctx } = ctxWith(async function* () {
    yield { type: 'tool-call-delta', id: 'call_1', name: 'emit_json', argumentsDelta: '{"summary":"他说"可以"，所以' }
    throw new Error('Tool call "emit_json": Expected \',\' or \']\' after array element in JSON at position 410 (line 1 column 411)\n\nReceived arguments:\n{"summary":"他说"可以"，所以}')
  })
  const result = await callModel(ctx, { role: 'writing', system: 's', user: 'u', json: true })
  assert.deepEqual(result.json, { summary: '他说"可以"，所以' })
})

test('修不回来的工具参数仍然把原始错误抛出去', async () => {
  const { ctx } = ctxWith(async function* () {
    yield { type: 'tool-call-delta', id: 'call_1', name: 'emit_json', argumentsDelta: '这里压根不是 JSON' }
    throw new Error('Tool call "emit_json": bad')
  })
  await assert.rejects(() => callModel(ctx, { role: 'writing', system: 's', user: 'u', json: true }), /Tool call "emit_json"/)
})

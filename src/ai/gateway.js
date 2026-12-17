import { randomUUID } from 'node:crypto'
import { DEFAULT_ROLE, modelInfo, modelStatusFor, roleLabel } from './models.js'
import { repairJson, extractJson } from './json.js'

export const PLUGIN_SESSION_ID = `dsh-gzh-desk-${randomUUID()}`

/**
 * DSH 的 llm 接口（GenerateOptions）里没有 response_format / json mode 这类格式参数：
 * 请求面只有 provider、model、messages、system、tools、temperature、maxTokens、stop 这几项。
 * 所以想真正约束输出结构，只有两条路：工具调用（模型必须把结果塞进 emit_json 的 arguments），
 * 以及官方 DeepSeek 线路上的请求扩展（见 host.js 注册的 response_format 字段）。
 */
export const JSON_PURPOSE = 'gzh-json'
const JSON_TOOL = {
  name: 'emit_json',
  description: '提交结构化结果。arguments 必须是结果对象本身，不要把它包成字符串或代码块。',
  parameters: { type: 'object', properties: {}, additionalProperties: true },
}
// 模型写中文正文时常把英文双引号直接塞进 JSON 字符串里（`"那"加测"…"`），把结构写坏，
// DSH 的 llm 层会在工具参数校验时直接抛 INVALID_TOOL_ARGUMENTS。提示一句，修复交给 repairJson。
const JSON_SAFE = '\n输出 JSON 时，字符串内部的引号一律用中文引号「」，不要写未转义的英文双引号；换行写成 \\n。必须调用 emit_json 工具提交完整结果对象，不要把 JSON 写在正文或代码块里。'

function parseToolJson(raw) {
  const body = String(raw ?? '').trim()
  if (!body) return null
  let parsed = null
  try {
    parsed = JSON.parse(body)
  } catch {
    parsed = repairJson(body)
  }
  // 模型有时只回一个空壳 {}，那不叫结构化结果：宁可退回去读正文，也不能拿它覆盖。
  if (!parsed || typeof parsed !== 'object') return null
  if (Array.isArray(parsed)) return parsed.length ? parsed : null
  return Object.keys(parsed).length ? parsed : null
}

/**
 * 调一次模型并把流式增量交给调用方。插件在会话之外调用，所以自带 sessionId；
 * 某些网关按会话路由，缺了它会 400。
 * role 决定用哪个模型、以及把调用结果记到哪一份状态上。
 * json=true 时给模型挂一个 emit_json 工具，把结构化结果从 tool-call 里取回来。
 */
export async function callModel(ctx, { role = DEFAULT_ROLE, system, user, images = [], maxTokens = 4000, signal, onText, light = false, json = false, jsonSchema, sessionId = PLUGIN_SESSION_ID }) {
  const info = modelInfo(ctx, role)
  if (!info) {
    throw new Error(role === DEFAULT_ROLE
      ? '当前没有可用的文字模型，请先在设置里选择模型'
      : `「${roleLabel(role)}」还没有可用模型，请先在设置的模型分区里选择`)
  }
  const status = modelStatusFor(role)
  const llm = ctx.get('llm')
  let text = ''
  let toolRaw = ''
  let salvaged = null
  let finish = null
  try {
    const call = await llm.prepareCall(
      { provider: info.provider, model: info.model, maxTokens },
      signal,
      (controls, model) => {
        const effort = light ? model.reasoning?.efforts?.[0]?.id : undefined
        return { ...controls, ...(effort === undefined ? {} : { reasoningEffort: effort }) }
      },
    )
    // 图片只用于读稿阶段的配图判断；文字调用保持原来的纯文本消息结构。
    const content = [
      ...images.map(image => ({ type: 'image', mediaType: image.mediaType, data: image.data, name: image.name })),
      { type: 'text', text: user },
    ]
    try {
      for await (const chunk of call.stream({
        ...call.config,
        system: json ? system + JSON_SAFE : system,
        messages: [{ role: 'user', content, source: { kind: 'dsh-gzh-desk' } }],
        // purpose 会透传给适配器；官方 DeepSeek 线路据此给这一请求补 response_format。
        ...(json ? { tools: [jsonSchema ? { ...JSON_TOOL, parameters:jsonSchema } : JSON_TOOL], purpose: JSON_PURPOSE } : {}),
        sessionId,
        signal,
      })) {
        if (chunk.type === 'text-delta') {
          text += chunk.text
          onText?.(chunk.text)
        } else if (chunk.type === 'tool-call-delta' && (chunk.name === undefined || chunk.name === JSON_TOOL.name)) {
          toolRaw += chunk.argumentsDelta ?? ''
        } else if (chunk.type === 'block-end' && chunk.block?.type === 'tool-call' && chunk.block.name === JSON_TOOL.name && chunk.block.arguments) {
          // 完整分片到达时以它为准，比增量拼接更可靠。
          toolRaw = typeof chunk.block.arguments === 'string' ? chunk.block.arguments : JSON.stringify(chunk.block.arguments)
        } else if (chunk.type === 'finish') {
          finish = chunk.reason?.kind ?? null
          if (['error', 'aborted'].includes(finish)) throw new Error(chunk.reason.failure?.message || '模型调用失败')
        }
      }
    } catch (error) {
      // 参数不是合法 JSON 时 DSH 的 llm 层会直接抛 INVALID_TOOL_ARGUMENTS，流在这里就断了，
      // 但参数文本已经攒在 toolRaw 里：能修就用，修不了再把原错误抛回去。
      const repaired = json ? parseToolJson(toolRaw) : null
      if (!repaired) throw error
      salvaged = repaired
    }
    Object.assign(status, { ok: true, error: null, at: new Date().toISOString(), model: info.label })
    return { text, json: json ? (salvaged ?? parseToolJson(toolRaw)) : null, model: info.label, role, finish, ...(toolRaw ? { toolRaw } : {}) }
  } catch (error) {
    Object.assign(status, { ok: false, error: error.message, at: new Date().toISOString(), model: info.label })
    throw error
  }
}

/**
 * 要 JSON 的调用。先让模型用 emit_json 工具交结果，模型没走工具就从正文里捞。
 * 个别网关不认 tools 参数，报错里点到工具名/工具参数时退化重来一次，保证不会比原来更差。
 */
export async function callJson(ctx, request) {
  let result
  try {
    result = await callModel(ctx, { ...request, json: true })
  } catch (error) {
    if (!/tool|function.?(call|参数)|工具|response_format/i.test(String(error?.message ?? ''))) throw error
    result = await callModel(ctx, request)
  }
  const { text, json, model } = result
  return { data: json ?? extractJson(text), text, model }
}

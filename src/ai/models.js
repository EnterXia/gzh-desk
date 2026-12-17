import { MODEL_ROLES } from '../settings.js'

/** 写作是默认用途：老调用方不传 role 时仍然落在「写作与改写」上。 */
export const DEFAULT_ROLE = 'writing'

const ROLE_LABELS = Object.fromEntries(MODEL_ROLES.map(role => [role.id, role.label]))

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? role
}

const overrides = new Map()

/**
 * 每个用途各存一份覆盖。留空即跟随 DSH 默认模型，
 * 所以「不配置」和「配成同一个模型」的行为一致。
 */
export function configureModels(settings) {
  overrides.clear()
  for (const role of MODEL_ROLES) {
    const selection = settings?.models?.[role.id]
    if (selection?.provider && selection?.model) {
      overrides.set(role.id, { provider: selection.provider, model: selection.model })
    }
  }
  return modelOverrides()
}

/** 兼容旧名字：以前只有一个「助手模型」，等价于写作用途。 */
export function configureAssistant(settings) {
  return configureModels(settings)
}

export function modelOverrides() {
  return Object.fromEntries(overrides)
}

export function modelSelection(role = DEFAULT_ROLE) {
  return overrides.get(role) ?? null
}

export function defaultSelection(ctx) {
  try {
    const selection = ctx.get('agentDefaultModel')?.currentSelection()
    return selection?.provider && selection?.model
      ? { provider: selection.provider, model: selection.model }
      : null
  } catch {
    return null
  }
}

export function modelInfo(ctx, role = DEFAULT_ROLE) {
  if (!ctx.get('llm')) return null
  const own = overrides.get(role) ?? null
  const route = own ?? defaultSelection(ctx)
  if (!route) return null
  return { provider: route.provider, model: route.model, label: route.model, role, followed: !own }
}

const statuses = new Map()

export function modelStatusFor(role = DEFAULT_ROLE) {
  if (!statuses.has(role)) statuses.set(role, { ok: null, error: null, at: null, model: null, role })
  return statuses.get(role)
}

/** 兼容旧导出：以前只有一份状态，就是写作这一份。 */
export const modelStatus = modelStatusFor(DEFAULT_ROLE)

export function resetModelStatus(role) {
  for (const id of role ? [role] : MODEL_ROLES.map(row => row.id)) {
    Object.assign(modelStatusFor(id), { ok: null, error: null, at: null, model: null })
  }
}

/** 设置页要一次看到四个用途各自最近一次调用是否成功。 */
export function modelStatusSnapshot(ctx) {
  return MODEL_ROLES.map(role => {
    const info = modelInfo(ctx, role.id)
    const status = modelStatusFor(role.id)
    return {
      role: role.id,
      label: role.label,
      model: info ? `${info.provider} / ${info.model}` : null,
      followed: info?.followed ?? true,
      ok: status.ok,
      error: status.error,
      at: status.at,
    }
  })
}

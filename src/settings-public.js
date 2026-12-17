// 设置里可以安全发给前端的部分：不包含任何密钥，只说明当前生效的选择。
import { modelInfo } from './ai.js'
import { DISCOVERY_DEFAULTS, MODEL_ROLES } from './settings.js'

export function publicSettings(settings) {
  return {
    feedback: settings.feedback ?? [],
    models: structuredCloneSafe(settings.models),
    discovery: { ...DISCOVERY_DEFAULTS, ...(settings.discovery ?? {}) },
    exportDir: settings.exportDir ?? '',
    updatedAt: settings.updatedAt ?? '',
  }
}

function structuredCloneSafe(value) {
  try {
    return structuredClone(value ?? {})
  } catch {
    return JSON.parse(JSON.stringify(value ?? {}))
  }
}

/** 某个用途最终会用哪个模型：工作台里选过就用选的，否则跟随 DSH 默认。 */
export function resolveRoleModel(ctx, settings, role = 'writing') {
  const saved = settings?.models?.[role]
  const picked = saved?.provider && saved?.model ? `${saved.provider} / ${saved.model}` : null
  const info = modelInfo(ctx, role)
  return {
    role,
    picked,
    effective: picked ?? (info ? `${info.provider} / ${info.model}` : null),
    followed: !picked,
  }
}

/** 旧接口：写作这一用途现在用哪个模型。 */
export function resolveModelLabel(ctx, settings) {
  return resolveRoleModel(ctx, settings, 'writing').effective ?? '跟随 DSH 默认模型'
}

/** 设置页要把四个用途一次列出来。 */
export function resolveAllRoles(ctx, settings) {
  return MODEL_ROLES.map(role => ({
    id: role.id,
    label: role.label,
    hint: role.hint,
    saved: { ...(settings?.models?.[role.id] ?? { provider: '', model: '' }) },
    ...resolveRoleModel(ctx, settings, role.id),
  }))
}

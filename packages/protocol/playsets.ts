import type { Extension, Manifest, Model, Playset } from './index'

// A stable ID lets existing libraries acquire the starter without renaming user playsets.
export const defaultSet: Playset = {
  id: '00000000-0000-4000-8000-000000000001',
  name: '默认播放集',
  items: []
}

export function playsetTarget(set: Playset) {
  return set.items.some((item) => item.enabled) ? '@' + set.id : ''
}

export function findModel(models: Model[], id: string) {
  return models.find((m) => m.id === id || m.workshopId === id)
}
export type Collision = { key: string; owner: string; hidden: string }
// Shared by the UI and the scheduler. Never reorder a user's priority list to
// satisfy dependencies. Presence and precedence are independent constraints.
export function resolveSet<T extends Extension>(p: Playset, installed: T[], models: Model[]) {
  const apps = installed.filter((a) => a.current)
  const rows = p.items.filter((x) => x.enabled)
  const issues: string[] = [],
    collisions: Collision[] = []
  const providers: Record<string, string> = Object.create(null)
  const slots: Record<string, string> = Object.create(null)
  const resources: Record<string, string | boolean | number> = Object.create(null)
  const fields: Manifest['fields'] = []
  const permissions = new Set<Manifest['permissions'][number]>()
  const mods: T[] = []
  const active = new Set(rows.map((x) => x.id))
  const claim = (key: string, owner: string) => {
    if (Object.hasOwn(providers, key)) {
      collisions.push({ key, owner: providers[key], hidden: owner })
      return false
    }
    providers[key] = owner
    return true
  }
  if (!rows.length && p.id !== defaultSet.id) issues.push('至少启用一个 Mod 或模型')
  for (const { id } of rows) {
    const model = models.find((m) => m.workshopId === id)
    if (model) {
      if (claim('模型/default', id)) slots.default = model.id
      continue
    }
    const a = apps.find((x) => x.workshopId === id)
    if (!a) {
      issues.push('缺少作品 #' + id)
      continue
    }
    const meta = a.meta
    if (!a.enabled) issues.push(meta.name + ' 已全局停用，请在我的应用中启用')
    for (const need of meta.requires || [])
      if (!active.has(need)) issues.push(meta.name + ' 需要启用 #' + need)
    for (const conflict of meta.conflicts || [])
      if (active.has(conflict)) issues.push(meta.name + ' 与 #' + conflict + ' 不兼容')
    for (const dep of meta.models) if (!findModel(models, dep)) issues.push(meta.name + ' 缺少模型 ' + dep)
    for (const [name, value] of Object.entries(meta.resources || {})) {
      if (claim('资源/' + name, id)) resources[name] = value
    }
    for (const [name, ref] of Object.entries(meta.slots || {})) {
      if (!claim('模型/' + name, id)) continue
      const target = findModel(models, ref)
      if (!target || !meta.models.some((m) => findModel(models, m)?.id === target.id)) {
        issues.push(meta.name + ' 的模型槽位 ' + name + ' 需要已声明的模型 ' + ref)
      } else slots[name] = target.id
    }
    for (const field of meta.fields) if (claim('参数/' + field.key, id)) fields.push(field)
    for (const grant of meta.permissions) permissions.add(grant)
    mods.push(a)
  }
  const meta: Manifest = {
    id: '@' + p.id,
    version: '1.0.0',
    name: p.name,
    mode: 'workspace',
    author: '',
    description: mods.map((m) => m.meta.name).join(' → '),
    license: '',
    sdkVersion: 1,
    fields,
    models: [],
    permissions: [...permissions]
  }
  return { meta, mods, slots, resources, providers, collisions, issues, order: rows.map((r) => r.id) }
}

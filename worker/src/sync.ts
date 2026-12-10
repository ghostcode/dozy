import type { AuthContext, CategoryPayload, Env, TodoPayload } from './types'
import { error, json } from './http'

const MAX_BATCH = 500

function isTodo(v: unknown): v is TodoPayload {
  return !!v && typeof v === 'object' && typeof (v as TodoPayload).id === 'string' && typeof (v as TodoPayload).title === 'string'
}

function isCategory(v: unknown): v is CategoryPayload {
  return !!v && typeof v === 'object' && typeof (v as CategoryPayload).id === 'string' && typeof (v as CategoryPayload).name === 'string'
}

/**
 * 游客数据迁移（MVP 1.1 最关键流程）
 * - 授权依据只有已验证的会话 ctx.user，绝不信任客户端传来的 guest_id
 * - 按 UUID 去重：账号中已有同 id 的不覆盖
 * - 保留原始创建时间
 * - 单条失败不影响整体，返回 skipped 数量
 */
export async function handleMigrate(request: Request, env: Env, ctx: AuthContext): Promise<Response> {
  let body: { todos?: unknown; categories?: unknown; settings?: unknown }
  try {
    body = await request.json()
  } catch {
    return error('请求格式不正确')
  }
  const todos = Array.isArray(body.todos) ? body.todos.filter(isTodo).slice(0, MAX_BATCH) : []
  const categories = Array.isArray(body.categories) ? body.categories.filter(isCategory).slice(0, MAX_BATCH) : []
  const uid = ctx.user.id
  const now = Date.now()

  // 先查账号中已存在的 id，按 UUID 去重（不覆盖账号已有数据）
  const existingTodoIds = new Set<string>()
  const existingCategoryIds = new Set<string>()
  const todoIdRows = await env.DB.prepare('SELECT id FROM todos WHERE user_id = ?').bind(uid).all<{ id: string }>()
  const categoryIdRows = await env.DB.prepare('SELECT id FROM categories WHERE user_id = ?').bind(uid).all<{ id: string }>()
  for (const row of todoIdRows.results ?? []) existingTodoIds.add(row.id)
  for (const row of categoryIdRows.results ?? []) existingCategoryIds.add(row.id)

  const newTodos = todos.filter((t) => !existingTodoIds.has(t.id))
  const newCategories = categories.filter((c) => !existingCategoryIds.has(c.id))

  // INSERT OR IGNORE 作为并发兜底，双保险
  for (const todo of newTodos) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO todos
        (id, user_id, title, notes, completed, category_id, priority, due_date, created_at, updated_at, completed_at, sort_order, deleted_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        todo.id, uid, todo.title, todo.notes ?? '', todo.completed ? 1 : 0,
        todo.categoryId ?? null, todo.priority ?? 'none', todo.dueDate ?? null,
        todo.createdAt ?? now, todo.updatedAt ?? now, todo.completedAt ?? null,
        todo.order ?? 0, todo.deletedAt ?? null, todo.version ?? 1,
      )
      .run()
  }

  for (const category of newCategories) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO categories
        (id, user_id, name, color, sort_order, created_at, updated_at, deleted_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        category.id, uid, category.name, category.color ?? 'mint', category.order ?? 0,
        category.createdAt ?? now, category.updatedAt ?? now, category.deletedAt ?? null, category.version ?? 1,
      )
      .run()
  }

  const todosInserted = newTodos.length
  const categoriesInserted = newCategories.length

  if (body.settings && typeof body.settings === 'object') {
    await env.DB.prepare(
      'INSERT INTO user_settings (user_id, settings, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING',
    )
      .bind(uid, JSON.stringify(body.settings), now)
      .run()
  }

  const cursorRow = await env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_changes WHERE user_id = ?')
    .bind(uid)
    .first<{ seq: number }>()

  return json({
    ok: true,
    todosInserted,
    categoriesInserted,
    todosSkipped: todos.length - todosInserted,
    categoriesSkipped: categories.length - categoriesInserted,
    cursor: cursorRow?.seq ?? 0,
  })
}

/** 全量拉取：用于首次登录新设备恢复数据 */
export async function handlePullAll(env: Env, ctx: AuthContext): Promise<Response> {
  const uid = ctx.user.id
  const [todoRows, categoryRows, settingRow, cursorRow] = await Promise.all([
    env.DB.prepare('SELECT * FROM todos WHERE user_id = ?').bind(uid).all(),
    env.DB.prepare('SELECT * FROM categories WHERE user_id = ?').bind(uid).all(),
    env.DB.prepare('SELECT settings FROM user_settings WHERE user_id = ?').bind(uid).first<{ settings: string }>(),
    env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_changes WHERE user_id = ?').bind(uid).first<{ seq: number }>(),
  ])

  const todos = (todoRows.results ?? []).map(toTodoPayload)
  const categories = (categoryRows.results ?? []).map(toCategoryPayload)

  return json({
    todos,
    categories,
    settings: settingRow ? JSON.parse(settingRow.settings) : {},
    cursor: cursorRow?.seq ?? 0,
    serverTime: Date.now(),
  })
}

function rowToObj(row: unknown): Record<string, unknown> {
  return row as Record<string, unknown>
}

function toTodoPayload(row: unknown): TodoPayload {
  const r = rowToObj(row)
  return {
    id: String(r.id), title: String(r.title), notes: String(r.notes ?? ''),
    completed: Boolean(r.completed), categoryId: r.category_id ? String(r.category_id) : null,
    priority: String(r.priority ?? 'none'), dueDate: r.due_date ? String(r.due_date) : null,
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
    completedAt: r.completed_at ? Number(r.completed_at) : null,
    order: Number(r.sort_order ?? 0), deletedAt: r.deleted_at ? Number(r.deleted_at) : null,
    version: Number(r.version ?? 1),
  }
}

function toCategoryPayload(row: unknown): CategoryPayload {
  const r = rowToObj(row)
  return {
    id: String(r.id), name: String(r.name), color: String(r.color ?? 'mint'),
    order: Number(r.sort_order ?? 0), createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at), deletedAt: r.deleted_at ? Number(r.deleted_at) : null,
    version: Number(r.version ?? 1),
  }
}

/**
 * 增量上传：operation id 幂等；version 乐观锁（服务端版本更高则拒绝，返回冲突）
 */
export async function handlePush(request: Request, env: Env, ctx: AuthContext): Promise<Response> {
  let body: { operations?: unknown }
  try {
    body = await request.json()
  } catch {
    return error('请求格式不正确')
  }
  if (!Array.isArray(body.operations)) return error('operations 必须是数组')
  const ops = body.operations.slice(0, MAX_BATCH)
  const uid = ctx.user.id
  const now = Date.now()
  const results: Array<{ opId: string; status: string; version?: number; server?: unknown }> = []

  for (const raw of ops) {
    const op = rowToObj(raw)
    const opId = String(op.id ?? op.opId ?? '')
    const entity = String(op.entity ?? '')
    const entityId = String(op.entityId ?? '')
    const action = String(op.action ?? '')
    if (!opId || !['todo', 'category'].includes(entity) || !entityId) {
      results.push({ opId, status: 'invalid' })
      continue
    }

    // 幂等：该 operation 已处理过则跳过
    const seen = await env.DB.prepare('SELECT 1 FROM sync_changes WHERE op_id = ?').bind(opId).first()
    if (seen) {
      results.push({ opId, status: 'duplicate' })
      continue
    }

    const payload = rowToObj(op.payload ?? {})
    const incomingVersion = Number(payload.version ?? 1)

    // 乐观锁：查服务端当前版本。冲突时把服务端当前记录一并返回，
    // 让客户端能展示「本地 vs 云端」的字段差异，由用户决定保留哪一方。
    const table = entity === 'todo' ? 'todos' : 'categories'
    const current = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`)
      .bind(entityId, uid)
      .first()
    const currentVersion = current ? Number(rowToObj(current).version ?? 1) : 0

    if (current && incomingVersion <= currentVersion) {
      results.push({
        opId,
        status: 'conflict',
        version: currentVersion,
        server: entity === 'todo' ? toTodoPayload(current) : toCategoryPayload(current),
      })
      continue
    }

    if (entity === 'todo') {
      await upsertTodo(env, uid, payload, action, now)
    } else {
      await upsertCategory(env, uid, payload, action, now)
    }

    await env.DB.prepare(
      'INSERT INTO sync_changes (op_id, user_id, entity, entity_id, action, payload, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(opId, uid, entity, entityId, action, JSON.stringify(payload), incomingVersion, now)
      .run()
    results.push({ opId, status: 'ok', version: incomingVersion })
  }

  const cursorRow = await env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_changes WHERE user_id = ?')
    .bind(uid)
    .first<{ seq: number }>()

  return json({ results, cursor: cursorRow?.seq ?? 0 })
}

async function upsertTodo(env: Env, uid: string, p: Record<string, unknown>, action: string, now: number): Promise<void> {
  if (action === 'delete') {
    await env.DB.prepare('UPDATE todos SET deleted_at = ?, updated_at = ?, version = ? WHERE id = ? AND user_id = ?')
      .bind(Number(p.deletedAt ?? now), Number(p.updatedAt ?? now), Number(p.version ?? 1), String(p.id), uid)
      .run()
    return
  }
  await env.DB.prepare(
    `INSERT INTO todos (id, user_id, title, notes, completed, category_id, priority, due_date, created_at, updated_at, completed_at, sort_order, deleted_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id, user_id) DO UPDATE SET
       title=excluded.title, notes=excluded.notes, completed=excluded.completed,
       category_id=excluded.category_id, priority=excluded.priority, due_date=excluded.due_date,
       updated_at=excluded.updated_at, completed_at=excluded.completed_at,
       sort_order=excluded.sort_order, deleted_at=excluded.deleted_at, version=excluded.version`,
  )
    .bind(
      String(p.id), uid, String(p.title ?? ''), String(p.notes ?? ''), p.completed ? 1 : 0,
      p.categoryId ? String(p.categoryId) : null, String(p.priority ?? 'none'), p.dueDate ? String(p.dueDate) : null,
      Number(p.createdAt ?? now), Number(p.updatedAt ?? now), p.completedAt ? Number(p.completedAt) : null,
      Number(p.order ?? 0), p.deletedAt ? Number(p.deletedAt) : null, Number(p.version ?? 1),
    )
    .run()
}

async function upsertCategory(env: Env, uid: string, p: Record<string, unknown>, action: string, now: number): Promise<void> {
  if (action === 'delete') {
    await env.DB.prepare('UPDATE categories SET deleted_at = ?, updated_at = ?, version = ? WHERE id = ? AND user_id = ?')
      .bind(Number(p.deletedAt ?? now), Number(p.updatedAt ?? now), Number(p.version ?? 1), String(p.id), uid)
      .run()
    return
  }
  await env.DB.prepare(
    `INSERT INTO categories (id, user_id, name, color, sort_order, created_at, updated_at, deleted_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id, user_id) DO UPDATE SET
       name=excluded.name, color=excluded.color, sort_order=excluded.sort_order,
       updated_at=excluded.updated_at, deleted_at=excluded.deleted_at, version=excluded.version`,
  )
    .bind(
      String(p.id), uid, String(p.name ?? ''), String(p.color ?? 'mint'), Number(p.order ?? 0),
      Number(p.createdAt ?? now), Number(p.updatedAt ?? now), p.deletedAt ? Number(p.deletedAt) : null, Number(p.version ?? 1),
    )
    .run()
}

/** 增量拉取：返回 cursor 之后的变更 */
export async function handlePull(request: Request, env: Env, ctx: AuthContext): Promise<Response> {
  const url = new URL(request.url)
  const cursor = Math.max(0, Number(url.searchParams.get('cursor') ?? 0) || 0)
  const uid = ctx.user.id

  const rows = await env.DB.prepare(
    'SELECT seq, op_id AS opId, entity, entity_id AS entityId, action, payload, version, created_at AS createdAt FROM sync_changes WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?',
  )
    .bind(uid, cursor, MAX_BATCH)
    .all()

  const changes = (rows.results ?? []).map((row) => {
    const r = rowToObj(row)
    return {
      seq: Number(r.seq), opId: String(r.opId), entity: String(r.entity),
      entityId: String(r.entityId), action: String(r.action),
      payload: r.payload ? JSON.parse(String(r.payload)) : {},
      version: Number(r.version), createdAt: Number(r.createdAt),
    }
  })
  const nextCursor = changes.length ? changes[changes.length - 1]!.seq : cursor

  return json({ changes, cursor: nextCursor, hasMore: changes.length === MAX_BATCH })
}

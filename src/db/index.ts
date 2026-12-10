import Dexie, { type EntityTable } from 'dexie'
import type {
  Category,
  CategoryInput,
  Metadata,
  Setting,
  SyncOperation,
  Todo,
  TodoInput,
} from './types'
import { uuid } from '@/utils/id'

class DozyDB extends Dexie {
  todos!: EntityTable<Todo, 'id'>
  categories!: EntityTable<Category, 'id'>
  settings!: EntityTable<Setting, 'key'>
  syncQueue!: EntityTable<SyncOperation, 'id'>
  metadata!: EntityTable<Metadata, 'key'>

  constructor() {
    super('dozy')
    this.version(1).stores({
      todos: 'id, createdAt, updatedAt, dueDate, categoryId, completed, order, deletedAt',
      categories: 'id, order, deletedAt',
      settings: 'key',
      syncQueue: 'id, entityId, syncedAt, createdAt',
      metadata: 'key',
    })
  }
}

export const db = new DozyDB()

// ---------- 本地写操作信号 ----------

type LocalChangeListener = () => void
const localChangeListeners = new Set<LocalChangeListener>()

/**
 * 订阅本地写操作（入队即视为一次变更），供自动同步调度器防抖触发。
 * 注意：同步内部写库（mergeRemote* / resolve* / replaceLocalWithCloud / importBackup）
 * 都直接操作表，不走 enqueue，因此不会误触发、不会自激循环。
 */
export function onLocalChange(listener: LocalChangeListener): () => void {
  localChangeListeners.add(listener)
  return () => {
    localChangeListeners.delete(listener)
  }
}

function notifyLocalChange(): void {
  for (const listener of localChangeListeners) listener()
}

/** 每次写操作都记录一条带唯一 id 的变更，供 MVP 1.1 增量同步消费（幂等） */
function enqueue(
  entity: SyncOperation['entity'],
  entityId: string,
  action: SyncOperation['action'],
  payload: unknown,
): void {
  void db.syncQueue.add({
    id: uuid(),
    entity,
    entityId,
    action,
    payload,
    createdAt: Date.now(),
    syncedAt: null,
  })
  notifyLocalChange()
}

// ---------- 本地身份 ----------

export async function getMetadata(key: string): Promise<string | undefined> {
  const row = await db.metadata.get(key)
  return row?.value
}

export async function setMetadata(key: string, value: string): Promise<void> {
  await db.metadata.put({ key, value })
}

/** 游客匿名设备标识，仅用于本地识别，不是认证凭证 */
export async function ensureGuestIdentity(): Promise<string> {
  let id = await getMetadata('local_device_id')
  if (!id) {
    id = uuid()
    await setMetadata('local_device_id', id)
  }
  return id
}

// ---------- 设置 ----------

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key)
  return row ? (row.value as T) : fallback
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await db.settings.put({ key, value })
}

// ---------- 任务 ----------

export async function listTodos(): Promise<Todo[]> {
  const all = await db.todos.toArray()
  return all.filter((todo) => todo.deletedAt === null)
}

export async function createTodo(input: TodoInput): Promise<Todo> {
  const now = Date.now()
  const existing = await listTodos()
  const order = existing.reduce((max, todo) => Math.max(max, todo.order), -1) + 1
  const todo: Todo = {
    id: uuid(),
    title: input.title.trim(),
    notes: input.notes ?? '',
    completed: false,
    categoryId: input.categoryId ?? null,
    priority: input.priority ?? 'none',
    dueDate: input.dueDate ?? null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    order,
    deletedAt: null,
    version: 1,
  }
  await db.todos.add(todo)
  enqueue('todo', todo.id, 'create', todo)
  return todo
}

export async function updateTodo(
  id: string,
  patch: Partial<TodoInput> & Partial<Pick<Todo, 'completed' | 'order'>>,
): Promise<void> {
  const current = await db.todos.get(id)
  if (!current || current.deletedAt !== null) return
  const next: Todo = {
    ...current,
    ...patch,
    title: patch.title === undefined ? current.title : patch.title.trim(),
    updatedAt: Date.now(),
    version: current.version + 1,
  }
  if (patch.completed !== undefined && patch.completed !== current.completed) {
    next.completedAt = patch.completed ? Date.now() : null
  }
  await db.todos.put(next)
  enqueue('todo', id, 'update', next)
}

/** 软删除：保留墓碑记录，避免同步时把已删除任务重新拉回 */
export async function deleteTodo(id: string): Promise<void> {
  const current = await db.todos.get(id)
  if (!current || current.deletedAt !== null) return
  const now = Date.now()
  const tombstone: Todo = {
    ...current,
    deletedAt: now,
    updatedAt: now,
    version: current.version + 1,
  }
  await db.todos.put(tombstone)
  // 必须入队完整墓碑：服务端按 payload.version 做乐观锁，且 pull 的 isTodo
  // 类型守卫要求 title/dueDate 字段，残缺 payload 会导致删除被判冲突且无法同步到其他设备。
  enqueue('todo', id, 'delete', tombstone)
}

/** 撤销删除：把墓碑记录恢复为正常任务 */
export async function restoreTodo(id: string): Promise<void> {
  const current = await db.todos.get(id)
  if (!current || current.deletedAt === null) return
  const next: Todo = {
    ...current,
    deletedAt: null,
    updatedAt: Date.now(),
    version: current.version + 1,
  }
  await db.todos.put(next)
  enqueue('todo', id, 'update', next)
}

// ---------- 分类 ----------

export async function listCategories(): Promise<Category[]> {
  const all = await db.categories.toArray()
  return all.filter((category) => category.deletedAt === null)
}

export async function createCategory(input: CategoryInput): Promise<Category> {
  const now = Date.now()
  const existing = await listCategories()
  const category: Category = {
    id: uuid(),
    name: input.name.trim(),
    color: input.color ?? 'mint',
    order: existing.reduce((max, item) => Math.max(max, item.order), -1) + 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  }
  await db.categories.add(category)
  enqueue('category', category.id, 'create', category)
  return category
}

export async function updateCategory(
  id: string,
  patch: Partial<CategoryInput>,
): Promise<void> {
  const current = await db.categories.get(id)
  if (!current || current.deletedAt !== null) return
  const next: Category = {
    ...current,
    ...patch,
    name: patch.name === undefined ? current.name : patch.name.trim(),
    updatedAt: Date.now(),
    version: current.version + 1,
  }
  await db.categories.put(next)
  enqueue('category', id, 'update', next)
}

export async function deleteCategory(id: string): Promise<void> {
  const current = await db.categories.get(id)
  if (!current || current.deletedAt !== null) return
  const now = Date.now()
  const tombstone: Category = {
    ...current,
    deletedAt: now,
    updatedAt: now,
    version: current.version + 1,
  }
  await db.categories.put(tombstone)
  // 同 deleteTodo：完整墓碑保证 version 乐观锁与 pull 类型守卫都能正常工作
  enqueue('category', id, 'delete', tombstone)

  const todos = await listTodos()
  await Promise.all(
    todos
      .filter((todo) => todo.categoryId === id)
      .map((todo) => updateTodo(todo.id, { categoryId: null })),
  )
}

// ---------- 数据管理 ----------

export interface BackupData {
  app: 'dozy'
  version: 1
  exportedAt: string
  todos: Todo[]
  categories: Category[]
  settings: Setting[]
  metadata: Metadata[]
}

export async function exportBackup(): Promise<BackupData> {
  const [todos, categories, settings, metadata] = await Promise.all([
    db.todos.toArray(),
    db.categories.toArray(),
    db.settings.toArray(),
    db.metadata.toArray(),
  ])
  return {
    app: 'dozy',
    version: 1,
    exportedAt: new Date().toISOString(),
    todos,
    categories,
    settings,
    metadata,
  }
}

/** 按 UUID 合并导入：同 id 保留较新的一条，不重复创建，不改原始创建时间 */
export async function importBackup(data: BackupData): Promise<{ todos: number; categories: number }> {
  if (data.app !== 'dozy' || !Array.isArray(data.todos) || !Array.isArray(data.categories)) {
    throw new Error('文件格式不正确，请选择 Dozy 导出的 JSON 备份。')
  }

  const localTodos = await db.todos.toArray()
  const localCategories = await db.categories.toArray()
  const todoMap = new Map(localTodos.map((todo) => [todo.id, todo]))
  const categoryMap = new Map(localCategories.map((category) => [category.id, category]))

  for (const todo of data.todos) {
    const existing = todoMap.get(todo.id)
    if (!existing || (existing.updatedAt ?? 0) < (todo.updatedAt ?? 0)) {
      todoMap.set(todo.id, todo)
    }
  }
  for (const category of data.categories) {
    const existing = categoryMap.get(category.id)
    if (!existing || (existing.updatedAt ?? 0) < (category.updatedAt ?? 0)) {
      categoryMap.set(category.id, category)
    }
  }

  await db.transaction('rw', db.todos, db.categories, db.settings, async () => {
    await db.todos.bulkPut([...todoMap.values()])
    await db.categories.bulkPut([...categoryMap.values()])
    if (Array.isArray(data.settings)) {
      for (const setting of data.settings) {
        const existing = await db.settings.get(setting.key)
        if (!existing) await db.settings.put(setting)
      }
    }
  })

  return {
    todos: [...todoMap.values()].filter((todo) => todo.deletedAt === null).length,
    categories: [...categoryMap.values()].filter((c) => c.deletedAt === null).length,
  }
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.todos, db.categories, db.settings, db.syncQueue, db.metadata, async () => {
    await Promise.all([
      db.todos.clear(),
      db.categories.clear(),
      db.settings.clear(),
      db.syncQueue.clear(),
      db.metadata.clear(),
    ])
  })
  await ensureGuestIdentity()
}

export async function pendingOperationCount(): Promise<number> {
  return db.syncQueue.filter((op) => op.syncedAt === null).count()
}

// ---------- 云端同步支持 ----------

/** 迁移/备份用：包含软删除墓碑的全部记录 */
export async function allTodosIncludingDeleted(): Promise<Todo[]> {
  return db.todos.toArray()
}

export async function allCategoriesIncludingDeleted(): Promise<Category[]> {
  return db.categories.toArray()
}

export async function allSettings(): Promise<Setting[]> {
  return db.settings.toArray()
}

/** 未同步的操作队列（按创建顺序，含 payload 快照） */
export async function pendingOperations(): Promise<SyncOperation[]> {
  return db.syncQueue.filter((op) => op.syncedAt === null).sortBy('createdAt')
}

/** 标记指定 operation id 已成功同步；幂等/冲突的也标记，避免无限重试 */
export async function markOperationsSynced(ids: string[]): Promise<void> {
  if (!ids.length) return
  const now = Date.now()
  await db.syncQueue.where('id').anyOf(ids).modify({ syncedAt: now })
}

/**
 * 合并远端变更到本地：按 updatedAt 取较新者（冲突时不静默覆盖本地）。
 * 返回实际变更条数，供 UI 提示。
 */
export async function mergeRemoteTodos(remote: Todo[]): Promise<number> {
  if (!remote.length) return 0
  const local = await db.todos.toArray()
  const map = new Map(local.map((t) => [t.id, t]))
  let changed = 0
  for (const todo of remote) {
    const existing = map.get(todo.id)
    if (!existing || existing.updatedAt < todo.updatedAt) {
      map.set(todo.id, todo)
      changed++
    }
  }
  if (changed) await db.todos.bulkPut([...map.values()])
  return changed
}

export async function mergeRemoteCategories(remote: Category[]): Promise<number> {
  if (!remote.length) return 0
  const local = await db.categories.toArray()
  const map = new Map(local.map((c) => [c.id, c]))
  let changed = 0
  for (const category of remote) {
    const existing = map.get(category.id)
    if (!existing || existing.updatedAt < category.updatedAt) {
      map.set(category.id, category)
      changed++
    }
  }
  if (changed) await db.categories.bulkPut([...map.values()])
  return changed
}

/**
 * 一键恢复：用云端数据原子覆盖本地（含分类与用户偏好），并清空同步队列。
 * metadata（本地身份、游标）不在此事务内，由调用方恢复后单独写入。
 */
export async function replaceLocalWithCloud(
  todos: Todo[],
  categories: Category[],
  settings?: Record<string, unknown>,
): Promise<void> {
  await db.transaction('rw', db.todos, db.categories, db.settings, db.syncQueue, async () => {
    await db.todos.clear()
    await db.categories.clear()
    await db.syncQueue.clear()
    if (todos.length) await db.todos.bulkPut(todos)
    if (categories.length) await db.categories.bulkPut(categories)
    if (settings) {
      await db.settings.clear()
      for (const [key, value] of Object.entries(settings)) {
        await db.settings.put({ key, value })
      }
    }
  })
}

/** 恢复前预览用：本地有效记录数、待同步操作数与最近更新时间 */
export async function localCounts(): Promise<{
  todos: number
  categories: number
  pending: number
  updatedAt: number
}> {
  const [allTodos, allCategories, pending] = await Promise.all([
    db.todos.toArray(),
    db.categories.toArray(),
    pendingOperationCount(),
  ])
  const liveTodos = allTodos.filter((t) => t.deletedAt === null)
  const liveCategories = allCategories.filter((c) => c.deletedAt === null)
  const updatedAt = Math.max(
    0,
    ...liveTodos.map((t) => t.updatedAt ?? 0),
    ...liveCategories.map((c) => c.updatedAt ?? 0),
  )
  return { todos: liveTodos.length, categories: liveCategories.length, pending, updatedAt }
}

// ---------- 冲突解决（MVP 1.2） ----------

/** 采用云端版本：覆盖本地记录，并移除那条冲突操作 */
export async function resolveKeepRemote(
  entity: 'todo' | 'category',
  remote: Todo | Category,
  opId: string,
): Promise<void> {
  if (entity === 'todo') {
    await db.transaction('rw', db.todos, db.syncQueue, async () => {
      await db.todos.put(remote as Todo)
      await db.syncQueue.delete(opId)
    })
  } else {
    await db.transaction('rw', db.categories, db.syncQueue, async () => {
      await db.categories.put(remote as Category)
      await db.syncQueue.delete(opId)
    })
  }
}

/**
 * 采用本地版本：把 version 提升到云端版本 +1 后重新入队。
 * 原 opId 已留在服务端幂等记录里，必须用新 opId 重推；本地记录也同步升版，
 * 避免后续编辑再次落后。
 */
export async function resolveKeepLocal(opId: string, remoteVersion: number): Promise<void> {
  const op = await db.syncQueue.get(opId)
  if (!op) return
  const nextVersion = remoteVersion + 1
  const nextUpdatedAt = Date.now()
  const payload = { ...(op.payload as Record<string, unknown>), version: nextVersion, updatedAt: nextUpdatedAt }
  await db.transaction('rw', db.todos, db.categories, db.syncQueue, async () => {
    if (op.entity === 'todo') {
      await db.todos.update(op.entityId, { version: nextVersion, updatedAt: nextUpdatedAt })
    } else {
      await db.categories.update(op.entityId, { version: nextVersion, updatedAt: nextUpdatedAt })
    }
    await db.syncQueue.delete(opId)
    await db.syncQueue.add({
      ...op,
      id: uuid(),
      payload,
      createdAt: nextUpdatedAt,
      syncedAt: null,
    })
  })
}


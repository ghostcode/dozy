import { get, post } from './client'
import type { Category, Todo } from '@/db/types'

export interface MigrateResult {
  ok: boolean
  todosInserted: number
  categoriesInserted: number
  todosSkipped: number
  categoriesSkipped: number
  cursor: number
}

export interface PullAllResult {
  todos: Todo[]
  categories: Category[]
  settings: Record<string, unknown>
  cursor: number
  serverTime: number
}

/** 一键恢复执行结果（有效记录数，不含软删除墓碑） */
export interface RecoveryOutcome {
  todos: number
  categories: number
  cursor: number
  serverTime: number
}

export interface PushResultItem {
  opId: string
  status: 'ok' | 'duplicate' | 'conflict' | 'invalid'
  version?: number
  /** 冲突时服务端当前记录，供 UI 展示字段差异 */
  server?: Todo | Category
}

/** 一条待用户裁决的同步冲突 */
export interface SyncConflict {
  opId: string
  entity: 'todo' | 'category'
  entityId: string
  /** 展示用的任务/分类名称 */
  title: string
  local: Todo | Category
  remote: Todo | Category | null
  localVersion: number
  remoteVersion: number
  localUpdatedAt: number
  remoteUpdatedAt: number
  /** 示例预览：不写入任何数据 */
  demo?: boolean
}

export interface PushResult {
  results: PushResultItem[]
  cursor: number
}

export interface SyncChange {
  seq: number
  opId: string
  entity: 'todo' | 'category'
  entityId: string
  action: 'create' | 'update' | 'delete'
  payload: unknown
  version: number
  createdAt: number
}

function isTodo(value: unknown): value is Todo {
  return !!value && typeof value === 'object' && 'title' in value && 'dueDate' in value
}

function isCategory(value: unknown): value is Category {
  return !!value && typeof value === 'object' && 'name' in value && 'color' in value
}

/** 从远端变更中安全提取任务（类型守卫，不用 cast） */
export function todosFromChanges(changes: SyncChange[]): Todo[] {
  return changes.filter((c) => c.entity === 'todo').map((c) => c.payload).filter(isTodo)
}

/** 从远端变更中安全提取分类 */
export function categoriesFromChanges(changes: SyncChange[]): Category[] {
  return changes.filter((c) => c.entity === 'category').map((c) => c.payload).filter(isCategory)
}

export interface PullResult {
  changes: SyncChange[]
  cursor: number
  hasMore: boolean
}

export function migrate(data: {
  todos: Todo[]
  categories: Category[]
  settings: unknown
}): Promise<MigrateResult> {
  return post('/sync/migrate', data)
}

export function pullAll(): Promise<PullAllResult> {
  return get('/todos')
}

export function push(operations: unknown[]): Promise<PushResult> {
  return post('/sync/push', { operations })
}

export function pull(cursor: number): Promise<PullResult> {
  return get(`/sync/pull?cursor=${cursor}`)
}

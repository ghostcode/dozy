export type Priority = 'none' | 'low' | 'medium' | 'high'

export type CategoryColor = 'mint' | 'peach' | 'butter' | 'lilac' | 'sky'

export interface Todo {
  id: string
  title: string
  notes: string
  completed: boolean
  categoryId: string | null
  priority: Priority
  dueDate: string | null
  createdAt: number
  updatedAt: number
  completedAt: number | null
  order: number
  deletedAt: number | null
  version: number
}

export interface Category {
  id: string
  name: string
  color: CategoryColor
  order: number
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  version: number
}

export interface Setting {
  key: string
  value: unknown
}

/** 待上传操作：MVP 1.1 的同步引擎会消费它，operation id 保证幂等 */
export interface SyncOperation {
  id: string
  entity: 'todo' | 'category'
  entityId: string
  action: 'create' | 'update' | 'delete'
  payload: unknown
  createdAt: number
  syncedAt: number | null
}

export interface Metadata {
  key: string
  value: string
}

export type TodoInput = Pick<Todo, 'title'> &
  Partial<Pick<Todo, 'notes' | 'categoryId' | 'priority' | 'dueDate'>>

export type CategoryInput = Pick<Category, 'name'> & Partial<Pick<Category, 'color'>>

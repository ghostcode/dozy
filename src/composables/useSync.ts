import { ref, type Ref } from 'vue'
import * as syncApi from '@/api/sync'
import type { RecoveryOutcome, SyncConflict } from '@/api/sync'
import * as store from '@/db'
import { getMetadata, setMetadata } from '@/db'
import type { Category, Todo } from '@/db/types'

const syncing = ref(false)
const lastSyncedAt = ref<number | null>(null)
const lastError = ref('')
const migrated = ref(false)
/** 待用户裁决的冲突；非空时 UI 会弹出冲突处理面板 */
const conflicts: Ref<SyncConflict[]> = ref([])

async function cursor(): Promise<number> {
  return Number((await getMetadata('sync_cursor')) ?? '0') || 0
}

/**
 * 登录后首次同步：把本地游客数据迁移到云端（按 UUID 去重、不覆盖账号已有数据），
 * 随后拉取云端全量数据合并到本地。迁移失败保留本地数据，可重试。
 */
async function migrateAndSync(): Promise<syncApi.MigrateResult> {
  syncing.value = true
  lastError.value = ''
  try {
    const [todos, categories, settings] = await Promise.all([
      store.allTodosIncludingDeleted(),
      store.allCategoriesIncludingDeleted(),
      store.allSettings(),
    ])
    const result = await syncApi.migrate({
      todos,
      categories,
      settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
    })
    migrated.value = true
    await setMetadata('migrated_at', String(Date.now()))

    // 拉取云端合并（不覆盖本地更新的数据）
    const remote = await syncApi.pullAll()
    await store.mergeRemoteTodos(remote.todos)
    await store.mergeRemoteCategories(remote.categories)
    await setMetadata('sync_cursor', String(remote.cursor ?? 0))
    lastSyncedAt.value = Date.now()

    // 迁移已完成，本地队列中的操作云端已有，清空避免重复推送
    const pending = await store.pendingOperations()
    await store.markOperationsSynced(pending.map((op) => op.id))
    return result
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : '同步失败'
    throw err
  } finally {
    syncing.value = false
  }
}

/** 增量同步：先推本地队列，再拉远端变更 */
async function syncNow(): Promise<{ pushed: number; pulled: number }> {
  if (syncing.value) return { pushed: 0, pulled: 0 }
  syncing.value = true
  lastError.value = ''
  conflicts.value = []
  try {
    // 1) push：本地未同步操作
    let pushed = 0
    const pending = await store.pendingOperations()
    if (pending.length) {
      const operations = pending.map((op) => ({
        id: op.id,
        entity: op.entity,
        entityId: op.entityId,
        action: op.action,
        payload: op.payload,
      }))
      const result = await syncApi.push(operations)
      const doneIds = result.results.filter((r) => r.status !== 'conflict').map((r) => r.opId)
      await store.markOperationsSynced(doneIds)
      pushed = doneIds.length

      // 冲突操作保留在本地队列里，交给用户裁决后重新入队推送
      const conflictResults = result.results.filter((r) => r.status === 'conflict')
      conflicts.value = conflictResults.map((r) => {
        const op = pending.find((p) => p.id === r.opId)!
        const local = op.payload as Todo | Category
        const remote = r.server ?? null
        const title = op.entity === 'todo'
          ? (local as Todo).title ?? '未命名任务'
          : (local as Category).name ?? '未命名分类'
        const localVersion = Number((local as { version?: number }).version ?? 1)
        return {
          opId: r.opId,
          entity: op.entity,
          entityId: op.entityId,
          title,
          local,
          remote,
          localVersion,
          remoteVersion: r.version ?? localVersion,
          localUpdatedAt: Number((local as { updatedAt?: number }).updatedAt ?? 0),
          remoteUpdatedAt: Number((remote as { updatedAt?: number } | null)?.updatedAt ?? 0),
        }
      })
    }

    // 2) pull：远端变更按 updatedAt 合并
    let pulled = 0
    let hasMore = true
    let cur = await cursor()
    while (hasMore) {
      const result = await syncApi.pull(cur)
      pulled += await store.mergeRemoteTodos(syncApi.todosFromChanges(result.changes))
      pulled += await store.mergeRemoteCategories(syncApi.categoriesFromChanges(result.changes))
      cur = result.cursor
      hasMore = result.hasMore
    }
    await setMetadata('sync_cursor', String(cur))
    lastSyncedAt.value = Date.now()
    return { pushed, pulled }
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : '同步失败'
    throw err
  } finally {
    syncing.value = false
  }
}

/**
 * 应用用户对冲突的选择，然后需要再跑一次 syncNow 把本地胜出的版本推上去。
 * 选择「云端」会覆盖本地；选择「本地」会提升 version 重新入队。
 */
async function resolveConflicts(choices: Record<string, 'local' | 'remote'>): Promise<number> {
  const items = [...conflicts.value]
  for (const item of items) {
    if (choices[item.opId] === 'remote' && item.remote) {
      await store.resolveKeepRemote(item.entity, item.remote, item.opId)
    } else {
      await store.resolveKeepLocal(item.opId, item.remoteVersion)
    }
  }
  conflicts.value = []
  return items.length
}

function clearConflicts(): void {
  conflicts.value = []
}

/**
 * 一键数据恢复：用云端账号的完整快照替换此设备的数据。
 * 关键：恢复后把游标指向云端最新 seq、清空本地队列与冲突状态，
 * 否则旧操作会被重新 push 上去覆盖刚恢复的数据。
 */
async function recoverFromCloud(): Promise<RecoveryOutcome> {
  if (syncing.value) throw new Error('同步正在进行，请稍后再试')
  syncing.value = true
  lastError.value = ''
  try {
    const remote = await syncApi.pullAll()
    await store.replaceLocalWithCloud(remote.todos, remote.categories, remote.settings)
    await setMetadata('sync_cursor', String(remote.cursor ?? 0))
    await setMetadata('migrated_at', String(Date.now()))
    conflicts.value = []
    migrated.value = true
    lastSyncedAt.value = Date.now()
    return {
      todos: remote.todos.filter((t) => t.deletedAt === null).length,
      categories: remote.categories.filter((c) => c.deletedAt === null).length,
      cursor: remote.cursor ?? 0,
      serverTime: remote.serverTime ?? Date.now(),
    }
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : '恢复失败'
    throw err
  } finally {
    syncing.value = false
  }
}

/** 退出登录：重置同步状态，防止下一个账号误用游标 */
async function reset(): Promise<void> {
  await setMetadata('sync_cursor', '0')
  await setMetadata('migrated_at', '')
  migrated.value = false
  lastSyncedAt.value = null
  lastError.value = ''
  conflicts.value = []
}

export function useSync() {
  return {
    syncing, lastSyncedAt, lastError, migrated, conflicts,
    migrateAndSync, syncNow, resolveConflicts, clearConflicts, recoverFromCloud, reset,
  }
}

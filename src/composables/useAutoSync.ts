import { watch } from 'vue'
import { onLocalChange } from '@/db'
import { useAuth } from './useAuth'
import { useSync } from './useSync'

/** 写操作后的防抖延迟：连续编辑只触发一次同步 */
const WRITE_DEBOUNCE_MS = 2000
/** 切回前台 / 窗口聚焦 / 网络恢复的最小间隔，避免频繁切换窗口重复请求 */
const WAKE_THROTTLE_MS = 5000

export interface AutoSyncOptions {
  /** 同步拉到远端变更后刷新界面（merge 写的是 IndexedDB，todos ref 需要重新读取） */
  onSynced: () => void | Promise<void>
  /** 发现一批新的同步冲突时打开冲突裁决面板 */
  onConflicts: () => void
}

/**
 * 方案 A 自动同步：写操作后防抖 2s 自动 push+pull；启动 / 切回前台 / 网络恢复立即同步。
 *
 * 约束（保持 Local-first 语义）：
 * - 仅已登录时发请求；游客态只入本地队列，登录时由 migrateAndSync 统一迁移。
 * - 离线跳过、失败静默：错误已由 useSync 记入 lastError，本地队列原样保留，下次触发或联网后自动重试。
 * - 同步内部写库（mergeRemote* / resolve* / replaceLocalWithCloud）不走 enqueue，不会自激循环。
 * - 冲突按 opId 集合去重只提示一次：不反复弹窗，也不会因用户关掉弹窗而卡死自动同步。
 *
 * 返回 stop()，用于移除监听与定时器。
 */
export function startAutoSync(options: AutoSyncOptions): () => void {
  const { user } = useAuth()
  const { syncing, conflicts, syncNow } = useSync()

  let timer: number | undefined
  let disposed = false
  let pendingWhileBusy = false
  let lastWakeSyncAt = 0
  let notifiedConflictKey = ''

  function schedule(delay: number): void {
    if (disposed) return
    if (timer !== undefined) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = undefined
      void runSync()
    }, delay)
  }

  async function runSync(): Promise<void> {
    if (disposed) return
    // 游客态：不发请求，本地队列保留，登录时由 migrateAndSync 迁移
    if (!user.value) return
    // 已有同步在跑（手动 / 迁移 / 恢复）：标记稍后重试，避免丢触发
    if (syncing.value) {
      pendingWhileBusy = true
      return
    }
    try {
      const result = await syncNow()
      // push 本身不改变本地数据；pull 合并写的是 IndexedDB，需要刷新界面 ref
      if (result.pulled > 0) await options.onSynced()
    } catch {
      // 失败静默：lastError 已记录，队列未清空，下次触发 / online 自动重试
    }
  }

  // 同步结束后补跑被抑制的触发
  const stopBusyWatch = watch(syncing, (busy) => {
    if (!busy && pendingWhileBusy) {
      pendingWhileBusy = false
      schedule(300)
    }
  })

  // 冲突按 opId 集合去重：同一批冲突只弹一次窗；裁决后出现新一批冲突仍会提示。
  // 不能「conflicts 非空就暂停同步」——用户直接关掉弹窗时 conflicts 不清空，会永久卡住。
  const stopConflictWatch = watch(conflicts, (list) => {
    const key = list.map((item) => item.opId).sort().join(',')
    if (key && key !== notifiedConflictKey) {
      notifiedConflictKey = key
      options.onConflicts()
    }
  })

  // 1) 本地写操作 → 防抖 2s
  const offLocalChange = onLocalChange(() => schedule(WRITE_DEBOUNCE_MS))

  // 2) 启动 / 切回前台 / 窗口聚焦 / 网络恢复 → 立即同步（带节流）
  function onWake(): void {
    if (disposed || !user.value) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const now = Date.now()
    if (now - lastWakeSyncAt < WAKE_THROTTLE_MS) return
    lastWakeSyncAt = now
    schedule(0)
  }

  function onVisibility(): void {
    if (document.visibilityState === 'visible') onWake()
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', onWake)
  window.addEventListener('online', onWake)

  // 在 initAuth() 之后调用本函数：会话已恢复则启动时立即拉一次云端变更
  if (user.value) {
    lastWakeSyncAt = Date.now()
    schedule(0)
  }

  return () => {
    disposed = true
    if (timer !== undefined) window.clearTimeout(timer)
    stopBusyWatch()
    stopConflictWatch()
    offLocalChange()
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', onWake)
    window.removeEventListener('online', onWake)
  }
}

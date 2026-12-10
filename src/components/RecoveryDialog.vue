<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import * as syncApi from '@/api/sync'
import * as store from '@/db'
import { useAuth } from '@/composables/useAuth'
import { useSync } from '@/composables/useSync'
import { dateKey } from '@/utils/date'
import { saveBackupFile } from '@/utils/saveFile'

const props = withDefaults(defineProps<{ visible: boolean; demo?: boolean }>(), { demo: false })
const emit = defineEmits<{ (e: 'close'): void; (e: 'recovered'): void }>()

const { user } = useAuth()
const { recoverFromCloud } = useSync()

type Step = 'confirm' | 'running' | 'done'
interface Snapshot {
  todos: number
  categories: number
  pending: number
  updatedAt: number
}
interface Outcome {
  todos: number
  categories: number
  backupDownloaded: boolean
  filename: string
}

const step = ref<Step>('confirm')
const confirming = ref(false)
const backup = ref(true)
const busy = ref(false)
const errorMsg = ref('')
const cloud = ref<Snapshot | null>(null)
const local = ref<Snapshot | null>(null)
const outcome = ref<Outcome | null>(null)

const email = computed(() => (props.demo ? 'you@dozy.app' : user.value?.email ?? '当前账号'))

watch(() => props.visible, (open) => {
  if (!open) return
  step.value = 'confirm'
  confirming.value = false
  backup.value = true
  errorMsg.value = ''
  outcome.value = null
  void loadSnapshot()
})

async function loadSnapshot(): Promise<void> {
  errorMsg.value = ''
  if (props.demo) {
    const now = Date.now()
    cloud.value = { todos: 12, categories: 3, pending: 0, updatedAt: now - 5 * 60000 }
    local.value = { todos: 2, categories: 1, pending: 3, updatedAt: now - 2 * 3600000 }
    return
  }
  try {
    const [remote, counts] = await Promise.all([syncApi.pullAll(), store.localCounts()])
    cloud.value = {
      todos: remote.todos.filter((t) => t.deletedAt === null).length,
      categories: remote.categories.filter((c) => c.deletedAt === null).length,
      pending: 0,
      updatedAt: Math.max(
        0,
        ...remote.todos.map((t) => t.updatedAt ?? 0),
        ...remote.categories.map((c) => c.updatedAt ?? 0),
      ),
    }
    local.value = counts
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '无法读取云端数据，请确认已登录后重试'
  }
}

function timeOf(ts: number): string {
  if (!ts) return '—'
  const diff = Date.now() - ts
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
  return `${Math.floor(diff / 86400000)} 天前`
}

function close(): void {
  if (busy.value || step.value === 'running') return
  emit('close')
}

/** 恢复前导出本地快照；桌面端会弹原生保存对话框，并返回明确的三态结果 */
async function backupLocalData(filename: string) {
  const data = await store.exportBackup()
  return saveBackupFile(filename, JSON.stringify(data, null, 2))
}

async function execute(): Promise<void> {
  // 真实模式两步确认，避免误触覆盖本地数据
  if (!props.demo && !confirming.value) {
    confirming.value = true
    return
  }
  busy.value = true
  errorMsg.value = ''
  step.value = 'running'
  try {
    let backupDownloaded = false
    let filename = ''

    if (props.demo) {
      await new Promise((resolve) => setTimeout(resolve, 650))
      filename = `dozy-backup-before-restore-${dateKey()}.json`
      backupDownloaded = backup.value
      outcome.value = {
        todos: cloud.value?.todos ?? 0,
        categories: cloud.value?.categories ?? 0,
        backupDownloaded,
        filename,
      }
    } else {
      if (backup.value) {
        filename = `dozy-backup-before-restore-${dateKey()}.json`
        const saved = await backupLocalData(filename)
        // 关键：备份未确认成功绝不允许覆盖本地数据，否则用户无法回滚
        if (!saved.saved) {
          errorMsg.value = saved.cancelled
            ? '已取消保存备份，恢复已中止（本地数据未改动）'
            : `备份保存失败，恢复已中止：${saved.error ?? '未知错误'}`
          step.value = 'confirm'
          confirming.value = false
          return
        }
        filename = saved.filename
        backupDownloaded = true
      }
      const result = await recoverFromCloud()
      outcome.value = {
        todos: result.todos,
        categories: result.categories,
        backupDownloaded,
        filename,
      }
      emit('recovered')
    }
    step.value = 'done'
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '恢复失败，请重试'
    step.value = 'confirm'
    confirming.value = false
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="props.visible"
      class="fixed inset-0 z-[70] flex items-end justify-center bg-ink/30 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="close"
    >
      <div class="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-cream-200 bg-cream-50 p-5 shadow-lift sm:rounded-3xl sm:p-6">
        <div class="mb-4 flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-start gap-3">
            <span
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              :class="step === 'done' ? 'bg-mint-50 text-mint-600' : 'bg-sky-50 text-sky-600'"
            >
              <AppIcon :name="step === 'done' ? 'check' : 'download'" :size="20" />
            </span>
            <div>
              <h2 class="text-base font-semibold text-ink sm:text-lg">
                {{ step === 'done' ? '恢复完成' : '从云端恢复数据' }}
              </h2>
              <p class="mt-1 text-xs leading-5 text-ink-soft">
                {{ step === 'done'
                  ? props.demo ? '样式预览已完成，未改动任何真实数据。' : '此设备的数据已与云端账号保持一致。'
                  : '用云端账号的完整快照替换此设备上的数据。适合换设备、清理本地数据后找回任务。' }}
              </p>
            </div>
          </div>
          <button v-if="step !== 'running'" class="icon-btn" aria-label="关闭" @click="close">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <div v-if="props.demo" class="mb-4 rounded-xl bg-butter-50 px-3 py-2 text-[11px] text-ink-soft">
          样式预览 · 下面是示例数据，不会读写或修改任何真实内容。
        </div>
        <p v-if="errorMsg" class="mb-4 rounded-xl bg-peach-50 px-3 py-2 text-center text-xs text-peach-600">
          {{ errorMsg }}
        </p>

        <template v-if="step === 'confirm'">
          <div class="grid gap-2.5 sm:grid-cols-2">
            <div class="rounded-2xl border border-mint-100 bg-mint-50 p-3.5">
              <div class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-mint-600">
                <AppIcon name="cloud" :size="14" />
                云端备份
              </div>
              <p class="truncate text-[11px] text-ink-soft">{{ email }}</p>
              <div class="mt-3 flex items-baseline gap-1">
                <span class="text-2xl font-semibold text-ink">{{ cloud?.todos ?? '—' }}</span>
                <span class="text-xs text-ink-soft">条任务</span>
                <span class="ml-1.5 text-xs text-ink-faint">· {{ cloud?.categories ?? '—' }} 个分类</span>
              </div>
              <p class="mt-2 text-[11px] text-ink-faint">最近更新 {{ timeOf(cloud?.updatedAt ?? 0) }}</p>
            </div>

            <div class="rounded-2xl border border-cream-200 bg-white/70 p-3.5">
              <div class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
                <AppIcon name="layers" :size="14" />
                此设备
              </div>
              <p class="truncate text-[11px] text-ink-faint">此设备</p>
              <div class="mt-3 flex items-baseline gap-1">
                <span class="text-2xl font-semibold text-ink">{{ local?.todos ?? '—' }}</span>
                <span class="text-xs text-ink-soft">条任务</span>
                <span class="ml-1.5 text-xs text-ink-faint">· {{ local?.categories ?? '—' }} 个分类</span>
              </div>
              <p v-if="local?.pending" class="mt-2 text-[11px] font-medium text-peach-600">
                {{ local.pending }} 项改动尚未同步
              </p>
              <p v-else class="mt-2 text-[11px] text-ink-faint">最近更新 {{ timeOf(local?.updatedAt ?? 0) }}</p>
            </div>
          </div>

          <div class="mt-3 rounded-xl bg-peach-50 px-3.5 py-3 text-[11px] leading-5 text-ink-soft">
            此设备上的 {{ local?.todos ?? 0 }} 条任务、{{ local?.categories ?? 0 }} 个分类会被
            <span class="font-semibold text-peach-600">完全替换</span>，不会与云端合并。
            <template v-if="local?.pending">
              还有 {{ local.pending }} 项未同步的改动，恢复后将被丢弃。
            </template>
          </div>

          <label class="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-cream-200 bg-white/60 px-3.5 py-3">
            <input
              v-model="backup"
              type="checkbox"
              class="mt-0.5 h-4 w-4 shrink-0 rounded border-cream-300 accent-mint-500"
            />
            <span class="text-xs leading-5 text-ink-soft">
              恢复前自动下载一份本地备份
              <span class="text-ink-faint">（推荐，可随时用「导入备份」还原）</span>
            </span>
          </label>

          <div class="mt-5 flex flex-col gap-2 border-t border-cream-200 pt-4 sm:flex-row sm:justify-end">
            <button class="soft-btn justify-center" @click="close">取消</button>
            <button
              class="rounded-xl px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50"
              :class="confirming && !props.demo ? 'bg-peach-500 hover:bg-peach-600' : 'bg-mint-500 hover:bg-mint-600'"
              :disabled="busy || !!errorMsg"
              @click="execute"
            >
              {{ props.demo
                ? '开始恢复（示例）'
                : confirming
                  ? '再点一次确认恢复'
                  : '从云端恢复' }}
            </button>
          </div>
        </template>

        <template v-else-if="step === 'running'">
          <div class="flex flex-col items-center py-10 text-center">
            <span class="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-mint-50 text-mint-600">
              <AppIcon name="refresh" :size="24" class="animate-spin" />
            </span>
            <p class="text-sm font-medium text-ink">正在从云端恢复…</p>
            <p class="mt-1 text-xs text-ink-faint">请不要关闭窗口</p>
          </div>
        </template>

        <template v-else>
          <div class="flex flex-col items-center py-5 text-center">
            <span class="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-mint-100 text-mint-600">
              <AppIcon name="check" :size="26" :stroke-width="2.5" />
            </span>
            <p class="text-sm font-medium text-ink">
              已恢复 {{ outcome?.todos ?? 0 }} 条任务、{{ outcome?.categories ?? 0 }} 个分类
            </p>
            <p class="mt-1.5 text-xs leading-5 text-ink-soft">
              {{ props.demo ? '这是示例流程的结束状态。' : '此设备的数据现在与云端账号一致。' }}
            </p>
            <p
              v-if="outcome?.backupDownloaded"
              class="mt-4 w-full rounded-xl bg-butter-50 px-3 py-2 text-[11px] leading-4 text-ink-soft"
            >
              恢复前的本地备份已下载<br />
              <span class="font-medium text-ink">{{ outcome.filename }}</span>
            </p>
            <p v-else class="mt-4 text-[11px] text-ink-faint">恢复前未下载本地备份。</p>
            <button
              class="mt-5 w-full rounded-xl bg-mint-500 py-2.5 text-sm font-medium text-white transition hover:bg-mint-600 sm:w-auto sm:px-8"
              @click="close"
            >
              完成
            </button>
          </div>
        </template>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import * as syncApi from '@/api/sync'
import * as store from '@/db'
import { useAuth } from '@/composables/useAuth'
import { useSync } from '@/composables/useSync'
import { useI18n } from '@/composables/useI18n'
import { dateKey, relativeTime } from '@/utils/date'
import { saveBackupFile } from '@/utils/saveFile'

const props = withDefaults(defineProps<{ visible: boolean; demo?: boolean }>(), { demo: false })
const emit = defineEmits<{ (e: 'close'): void; (e: 'recovered'): void }>()

const { user } = useAuth()
const { recoverFromCloud } = useSync()
const { t, locale, localizeError } = useI18n()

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

const email = computed(() => (props.demo ? 'you@dozy.app' : user.value?.email ?? t('recovery.currentAccount')))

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
      todos: remote.todos.filter((item) => item.deletedAt === null).length,
      categories: remote.categories.filter((item) => item.deletedAt === null).length,
      pending: 0,
      updatedAt: Math.max(
        0,
        ...remote.todos.map((item) => item.updatedAt ?? 0),
        ...remote.categories.map((item) => item.updatedAt ?? 0),
      ),
    }
    local.value = counts
  } catch (err) {
    errorMsg.value = localizeError(err) || t('recovery.loadFail')
  }
}

function timeOf(ts: number): string {
  return relativeTime(ts, locale.value)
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
            ? t('recovery.cancelled')
            : t('recovery.backupFail', { error: saved.error ?? t('settings.unknownError') })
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
    errorMsg.value = localizeError(err) || t('recovery.fail')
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
                {{ step === 'done' ? t('recovery.done') : t('recovery.title') }}
              </h2>
              <p class="mt-1 text-xs leading-5 text-ink-soft">
                {{ step === 'done'
                  ? props.demo ? t('recovery.doneDescDemo') : t('recovery.doneDesc')
                  : t('recovery.confirmDesc') }}
              </p>
            </div>
          </div>
          <button v-if="step !== 'running'" class="icon-btn" :aria-label="t('common.close')" @click="close">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <div v-if="props.demo" class="mb-4 rounded-xl bg-butter-50 px-3 py-2 text-[11px] text-ink-soft">
          {{ t('recovery.demoNote') }}
        </div>
        <p v-if="errorMsg" class="mb-4 rounded-xl bg-peach-50 px-3 py-2 text-center text-xs text-peach-600">
          {{ errorMsg }}
        </p>

        <template v-if="step === 'confirm'">
          <div class="grid gap-2.5 sm:grid-cols-2">
            <div class="rounded-2xl border border-mint-100 bg-mint-50 p-3.5">
              <div class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-mint-600">
                <AppIcon name="cloud" :size="14" />
                {{ t('recovery.cloudBackup') }}
              </div>
              <p class="truncate text-[11px] text-ink-soft">{{ email }}</p>
              <div class="mt-3 flex items-baseline gap-1">
                <span class="text-2xl font-semibold text-ink">{{ cloud?.todos ?? '—' }}</span>
                <span class="text-xs text-ink-soft">{{ t('recovery.tasks') }}</span>
                <span class="ml-1.5 text-xs text-ink-faint">{{ t('recovery.categoriesSuffix', { n: cloud?.categories ?? '—' }) }}</span>
              </div>
              <p class="mt-2 text-[11px] text-ink-faint">{{ t('recovery.lastUpdated', { time: timeOf(cloud?.updatedAt ?? 0) }) }}</p>
            </div>

            <div class="rounded-2xl border border-cream-200 bg-white/70 p-3.5">
              <div class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
                <AppIcon name="layers" :size="14" />
                {{ t('recovery.thisDevice') }}
              </div>
              <p class="truncate text-[11px] text-ink-faint">{{ t('recovery.thisDevice') }}</p>
              <div class="mt-3 flex items-baseline gap-1">
                <span class="text-2xl font-semibold text-ink">{{ local?.todos ?? '—' }}</span>
                <span class="text-xs text-ink-soft">{{ t('recovery.tasks') }}</span>
                <span class="ml-1.5 text-xs text-ink-faint">{{ t('recovery.categoriesSuffix', { n: local?.categories ?? '—' }) }}</span>
              </div>
              <p v-if="local?.pending" class="mt-2 text-[11px] font-medium text-peach-600">
                {{ t('recovery.pending', { n: local.pending }) }}
              </p>
              <p v-else class="mt-2 text-[11px] text-ink-faint">{{ t('recovery.lastUpdated', { time: timeOf(local?.updatedAt ?? 0) }) }}</p>
            </div>
          </div>

          <div class="mt-3 rounded-xl bg-peach-50 px-3.5 py-3 text-[11px] leading-5 text-ink-soft">
            {{ t('recovery.replaceWarn', { todos: local?.todos ?? 0, categories: local?.categories ?? 0 }) }}
            <span class="font-semibold text-peach-600">{{ t('recovery.completelyReplaced') }}</span>{{ t('recovery.notMerged') }}
            <template v-if="local?.pending">
              {{ t('recovery.pendingWarn', { n: local.pending }) }}
            </template>
          </div>

          <label class="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-cream-200 bg-white/60 px-3.5 py-3">
            <input
              v-model="backup"
              type="checkbox"
              class="mt-0.5 h-4 w-4 shrink-0 rounded border-cream-300 accent-mint-500"
            />
            <span class="text-xs leading-5 text-ink-soft">
              {{ t('recovery.backupLabel') }}
              <span class="text-ink-faint">{{ t('recovery.backupHint') }}</span>
            </span>
          </label>

          <div class="mt-5 flex flex-col gap-2 border-t border-cream-200 pt-4 sm:flex-row sm:justify-end">
            <button class="soft-btn justify-center" @click="close">{{ t('recovery.cancel') }}</button>
            <button
              class="rounded-xl px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50"
              :class="confirming && !props.demo ? 'bg-peach-500 hover:bg-peach-600' : 'bg-mint-500 hover:bg-mint-600'"
              :disabled="busy || !!errorMsg"
              @click="execute"
            >
              {{ props.demo
                ? t('recovery.startDemo')
                : confirming
                  ? t('recovery.confirmAgain')
                  : t('recovery.start') }}
            </button>
          </div>
        </template>

        <template v-else-if="step === 'running'">
          <div class="flex flex-col items-center py-10 text-center">
            <span class="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-mint-50 text-mint-600">
              <AppIcon name="refresh" :size="24" class="animate-spin" />
            </span>
            <p class="text-sm font-medium text-ink">{{ t('recovery.running') }}</p>
            <p class="mt-1 text-xs text-ink-faint">{{ t('recovery.keepOpen') }}</p>
          </div>
        </template>

        <template v-else>
          <div class="flex flex-col items-center py-5 text-center">
            <span class="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-mint-100 text-mint-600">
              <AppIcon name="check" :size="26" :stroke-width="2.5" />
            </span>
            <p class="text-sm font-medium text-ink">
              {{ t('recovery.result', { todos: outcome?.todos ?? 0, categories: outcome?.categories ?? 0 }) }}
            </p>
            <p class="mt-1.5 text-xs leading-5 text-ink-soft">
              {{ props.demo ? t('recovery.demoEnd') : t('recovery.deviceInSync') }}
            </p>
            <p
              v-if="outcome?.backupDownloaded"
              class="mt-4 w-full rounded-xl bg-butter-50 px-3 py-2 text-[11px] leading-4 text-ink-soft"
            >
              {{ t('recovery.backupDownloaded') }}<br />
              <span class="font-medium text-ink">{{ outcome.filename }}</span>
            </p>
            <p v-else class="mt-4 text-[11px] text-ink-faint">{{ t('recovery.noBackup') }}</p>
            <button
              class="mt-5 w-full rounded-xl bg-mint-500 py-2.5 text-sm font-medium text-white transition hover:bg-mint-600 sm:w-auto sm:px-8"
              @click="close"
            >
              {{ t('recovery.finish') }}
            </button>
          </div>
        </template>
      </div>
    </div>
  </Transition>
</template>

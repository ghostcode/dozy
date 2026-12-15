<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import type { CategoryColor } from '@/db/types'
import { exportBackup, importBackup, clearAllData, type BackupData } from '@/db'
import { saveBackupFile } from '@/utils/saveFile'
import { useCategories } from '@/composables/useCategories'
import { useSettings, IS_TAURI } from '@/composables/useSettings'
import { useI18n } from '@/composables/useI18n'
import { useTodos } from '@/composables/useTodos'
import { useAuth } from '@/composables/useAuth'
import { useSync } from '@/composables/useSync'
import { dateKey } from '@/utils/date'
import { categoryColors, categoryTheme } from '@/utils/theme'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'open-auth'): void
  (e: 'preview-conflicts'): void
  (e: 'conflicts-found'): void
  (e: 'open-recovery'): void
  (e: 'preview-recovery'): void
}>()

const { categories, refresh: refreshCategories, update: updateCategory, remove: removeCategory } = useCategories()
const {
  showCompleted, sortMode, alwaysOnTop, language,
  setShowCompleted, setSortMode, setAlwaysOnTop, setLanguage,
} = useSettings()
const { t, locale, localizeError } = useI18n()
const { refresh: refreshTodos } = useTodos()
const { user, signOut } = useAuth()
const { syncing, lastSyncedAt, migrated, conflicts, syncNow, reset: resetSync } = useSync()

const notice = ref('')
const confirmingClear = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const sortOptions = [
  { value: 'manual', label: 'settings.sort.manual' },
  { value: 'due', label: 'settings.sort.due' },
  { value: 'priority', label: 'settings.sort.priority' },
] as const

const languageOptions = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'EN' },
] as const

const syncStatusText = computed(() => {
  if (lastSyncedAt.value) {
    const time = new Date(lastSyncedAt.value).toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en')
    return t('settings.lastSync', { time })
  }
  return migrated.value ? t('settings.migrated') : t('settings.notSynced')
})

async function doSyncNow(): Promise<void> {
  try {
    const result = await syncNow()
    await Promise.all([refreshTodos(), refreshCategories()])
    if (conflicts.value.length) {
      emit('conflicts-found')
      flash(t('settings.flash.conflicts', { n: conflicts.value.length }))
    } else {
      flash(t('settings.flash.synced', { pushed: result.pushed, pulled: result.pulled }))
    }
  } catch (err) {
    flash(localizeError(err) || t('settings.flash.syncFail'))
  }
}

async function doSignOut(): Promise<void> {
  await signOut()
  await resetSync()
  await Promise.all([refreshTodos(), refreshCategories()])
  flash(t('settings.flash.signedOut'))
}

function flash(message: string): void {
  notice.value = message
  window.setTimeout(() => {
    if (notice.value === message) notice.value = ''
  }, 3500)
}

function nextColor(color: CategoryColor): CategoryColor {
  const index = categoryColors.indexOf(color)
  return categoryColors[(index + 1) % categoryColors.length]!
}

async function renameCategory(id: string, event: Event): Promise<void> {
  const value = (event.target as HTMLInputElement).value.trim()
  if (value) await updateCategory(id, { name: value })
}

async function exportData(): Promise<void> {
  const data = await exportBackup()
  const filename = `dozy-backup-${dateKey()}.json`
  const result = await saveBackupFile(filename, JSON.stringify(data, null, 2))
  if (result.saved) flash(t('settings.flash.saved', { filename: result.filename }))
  else if (result.cancelled) flash(t('settings.flash.cancelled'))
  else flash(t('settings.flash.exportFail', { error: result.error ?? t('settings.unknownError') }))
}

async function importData(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const data = JSON.parse(await file.text()) as BackupData
    const result = await importBackup(data)
    await Promise.all([refreshTodos(), refreshCategories()])
    flash(t('settings.flash.imported', { todos: result.todos, categories: result.categories }))
  } catch (error) {
    flash(localizeError(error) || t('settings.flash.importFail'))
  }
  input.value = ''
}

async function clearData(): Promise<void> {
  if (!confirmingClear.value) {
    confirmingClear.value = true
    return
  }
  await clearAllData()
  await Promise.all([refreshTodos(), refreshCategories()])
  confirmingClear.value = false
  flash(t('settings.flash.cleared'))
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="props.visible"
      class="fixed inset-0 z-50 flex items-end justify-center bg-ink/25 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="emit('close')"
    >
      <div class="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-cream-200 bg-cream-50 shadow-lift sm:rounded-3xl">
        <!-- 固定头部：标题与关闭按钮不随内容滚动 -->
        <div class="flex shrink-0 items-center justify-between gap-3 border-b border-cream-200/80 bg-cream-50 px-6 pb-4 pt-6">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-ink">{{ t('settings.title') }}</h2>
            <p class="mt-1 text-xs text-ink-faint">{{ t('settings.subtitle') }}</p>
          </div>
          <button class="icon-btn -mr-1.5" :aria-label="t('common.close')" @click="emit('close')">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <!-- 只有内容区滚动：底部留白、预留滚动条槽位，避免贴边与圆角处溢出 -->
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-8 pt-5 [scrollbar-gutter:stable]">
          <!-- 云端同步置顶：桌面端 WebView 的滚动条不明显，放在底部会被误认为「没有入口」 -->
          <section class="mb-6 rounded-2xl bg-mint-50 p-4">
            <template v-if="user">
              <div class="flex items-start gap-3">
                <AppIcon name="cloud" :size="18" class="mt-0.5 text-mint-600" />
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium text-ink">{{ t('settings.cloudOn') }}</p>
                  <p class="mt-1 truncate text-xs text-ink-soft">{{ user.email }}</p>
                  <p class="mt-1 text-[11px] text-ink-faint">
                    {{ syncStatusText }} · {{ t('settings.autoSync') }}
                  </p>
                </div>
              </div>
              <div class="mt-4 flex gap-2">
                <button
                  class="soft-btn flex-1 justify-center border border-mint-100 bg-white disabled:opacity-50"
                  :disabled="syncing"
                  @click="doSyncNow"
                >
                  <AppIcon name="refresh" :size="15" />
                  {{ syncing ? t('settings.syncing') : t('settings.syncNow') }}
                </button>
                <button class="soft-btn justify-center border border-cream-200 bg-white/70" @click="doSignOut">
                  {{ t('settings.signOut') }}
                </button>
              </div>
              <button
                class="mt-3 flex w-full items-center justify-center gap-1.5 text-[11px] font-medium text-mint-600 transition hover:text-mint-500"
                @click="emit('open-recovery')"
              >
                <AppIcon name="download" :size="13" />
                {{ t('settings.restore') }}
              </button>
            </template>
            <template v-else>
              <div class="flex items-start gap-3">
                <AppIcon name="cloud" :size="18" class="mt-0.5 text-mint-600" />
                <div>
                  <p class="text-sm font-medium text-ink">{{ t('settings.guestMode') }}</p>
                  <p class="mt-1 text-xs leading-5 text-ink-soft">
                    {{ t('settings.guestDesc') }}
                  </p>
                </div>
              </div>
              <button
                class="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-mint-500 py-2.5 text-sm font-medium text-white transition hover:bg-mint-600"
                @click="emit('open-auth')"
              >
                <AppIcon name="cloud" :size="16" />
                {{ t('settings.enableCloud') }}
              </button>
            </template>
            <div class="mt-3 flex items-center justify-center gap-3 text-[11px] text-ink-faint">
              <button class="flex items-center gap-1.5 transition hover:text-lilac-600" @click="emit('preview-conflicts')">
                <AppIcon name="layers" :size="13" />
                {{ t('settings.conflictDemo') }}
              </button>
              <span class="text-cream-300">·</span>
              <button class="flex items-center gap-1.5 transition hover:text-sky-600" @click="emit('preview-recovery')">
                <AppIcon name="download" :size="13" />
                {{ t('settings.recoveryDemo') }}
              </button>
            </div>
          </section>

          <section class="mb-6">
            <h3 class="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{{ t('settings.preferences') }}</h3>
            <div class="space-y-2 rounded-2xl border border-cream-200 bg-white/70 p-3">
              <div class="flex items-center justify-between gap-3 px-1 py-1.5">
                <div>
                  <p class="text-sm text-ink">{{ t('settings.language') }}</p>
                  <p class="text-xs text-ink-faint">{{ t('settings.languageHint') }}</p>
                </div>
                <div class="flex shrink-0 gap-1 rounded-xl bg-cream-100 p-1">
                  <button
                    v-for="option in languageOptions"
                    :key="option.value"
                    class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
                    :class="language === option.value ? 'bg-white text-ink shadow-sm' : 'text-ink-soft'"
                    :aria-pressed="language === option.value"
                    @click="setLanguage(option.value)"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>
              <div class="flex items-center justify-between gap-3 border-t border-cream-200 px-1 pt-3">
                <div>
                  <p class="text-sm text-ink">{{ t('settings.showCompleted') }}</p>
                  <p class="text-xs text-ink-faint">{{ t('settings.showCompletedHint') }}</p>
                </div>
                <button
                  class="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                  :class="showCompleted ? 'bg-mint-500' : 'bg-cream-300'"
                  role="switch"
                  :aria-checked="showCompleted"
                  @click="setShowCompleted(!showCompleted)"
                >
                  <span
                    class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform"
                    :class="showCompleted ? 'translate-x-[22px]' : 'translate-x-0'"
                  />
                </button>
              </div>
              <div v-if="IS_TAURI" class="flex items-center justify-between gap-3 border-t border-cream-200 px-1 pt-3">
                <div>
                  <p class="text-sm text-ink">{{ t('settings.alwaysOnTop') }}</p>
                  <p class="text-xs text-ink-faint">{{ t('settings.alwaysOnTopHint') }}</p>
                </div>
                <button
                  class="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                  :class="alwaysOnTop ? 'bg-mint-500' : 'bg-cream-300'"
                  role="switch"
                  :aria-checked="alwaysOnTop"
                  @click="setAlwaysOnTop(!alwaysOnTop)"
                >
                  <span
                    class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform"
                    :class="alwaysOnTop ? 'translate-x-[22px]' : 'translate-x-0'"
                  />
                </button>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 border-t border-cream-200 px-1 pt-3">
                <p class="text-sm text-ink">{{ t('settings.sortMode') }}</p>
                <div class="flex gap-1 rounded-xl bg-cream-100 p-1">
                  <button
                    v-for="option in sortOptions"
                    :key="option.value"
                    class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
                    :class="sortMode === option.value ? 'bg-white text-ink shadow-sm' : 'text-ink-soft'"
                    @click="setSortMode(option.value)"
                  >
                    {{ t(option.label) }}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section class="mb-6">
            <h3 class="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{{ t('settings.categories') }}</h3>
            <div class="space-y-2">
              <div
                v-for="category in categories"
                :key="category.id"
                class="flex items-center gap-2 rounded-xl border border-cream-200 bg-white/70 px-2 py-1.5"
              >
                <button
                  class="h-3 w-3 shrink-0 rounded-full transition-transform hover:scale-125"
                  :class="categoryTheme[category.color].dot"
                  :aria-label="t('settings.changeColor', { name: category.name })"
                  @click="updateCategory(category.id, { color: nextColor(category.color) })"
                />
                <input
                  class="min-w-0 flex-1 bg-transparent py-1 text-sm text-ink outline-none"
                  :value="category.name"
                  maxlength="24"
                  @blur="renameCategory(category.id, $event)"
                  @keydown.enter="($event.target as HTMLInputElement).blur()"
                />
                <button class="icon-btn h-7 w-7 hover:bg-peach-50 hover:text-peach-600" :aria-label="t('common.deleteCategory')" @click="removeCategory(category.id)">
                  <AppIcon name="trash" :size="15" />
                </button>
              </div>
              <p v-if="!categories.length" class="px-1 text-xs text-ink-faint">{{ t('settings.noCategories') }}</p>
            </div>
          </section>

          <section>
            <h3 class="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{{ t('settings.data') }}</h3>
            <div class="grid grid-cols-2 gap-2">
              <button class="soft-btn justify-center border border-cream-200 bg-white/70" @click="exportData">
                <AppIcon name="download" :size="16" />
                {{ t('settings.export') }}
              </button>
              <button class="soft-btn justify-center border border-cream-200 bg-white/70" @click="fileInput?.click()">
                <AppIcon name="upload" :size="16" />
                {{ t('settings.import') }}
              </button>
              <input ref="fileInput" type="file" accept="application/json,.json" class="hidden" @change="importData" />
            </div>
            <p class="mt-2.5 px-1 text-xs leading-5 text-ink-faint">
              {{ t('settings.importHint') }}
            </p>
            <button
              class="mt-3 text-xs transition"
              :class="confirmingClear ? 'font-medium text-peach-600' : 'text-ink-faint hover:text-peach-600'"
              @click="clearData"
            >
              {{ confirmingClear ? t('settings.clearConfirm') : t('settings.clearAll') }}
            </button>
          </section>

          <p v-if="notice" class="mt-4 rounded-xl bg-cream-200 px-3 py-2 text-center text-xs text-ink-soft">
            {{ notice }}
          </p>
        </div>
      </div>
    </div>
  </Transition>
</template>

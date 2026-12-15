<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { useSync } from '@/composables/useSync'
import { useI18n } from '@/composables/useI18n'
import { relativeTime } from '@/utils/date'
import type { SyncConflict } from '@/api/sync'
import type { Category, Todo } from '@/db/types'

const props = withDefaults(defineProps<{ visible: boolean; demo?: boolean }>(), { demo: false })
const emit = defineEmits<{ (e: 'close'): void; (e: 'resolved'): void }>()

const { conflicts, resolveConflicts } = useSync()
const { t, locale, localizeError, priorityShortLabel, colorLabel } = useI18n()
const choices = ref<Record<string, 'local' | 'remote'>>({})
const busy = ref(false)
const errorMsg = ref('')
const demoList = ref<SyncConflict[]>([])

const shown = computed(() => (props.demo ? demoList.value : conflicts.value))

watch(() => props.visible, (open) => {
  if (!open) return
  errorMsg.value = ''
  if (props.demo) demoList.value = makeDemoConflicts()
  choices.value = Object.fromEntries(shown.value.map((c) => [c.opId, 'local']))
})

type Side = 'local' | 'remote'
interface FieldRow { label: string; value: string; changed: boolean }

function fieldsOf(version: Todo | Category, entity: 'todo' | 'category'): FieldRow[] {
  const deleted = Boolean((version as { deletedAt?: number | null }).deletedAt)
  if (entity === 'category') {
    const c = version as Category
    return [
      { label: t('conflict.field.name'), value: c.name || '—', changed: false },
      { label: t('conflict.field.color'), value: colorLabel(c.color), changed: false },
      { label: t('conflict.field.status'), value: deleted ? t('conflict.status.deleted') : t('conflict.status.normal'), changed: false },
    ]
  }
  const todo = version as Todo
  return [
    { label: t('conflict.field.title'), value: todo.title || '—', changed: false },
    { label: t('conflict.field.notes'), value: todo.notes || '—', changed: false },
    {
      label: t('conflict.field.status'),
      value: deleted
        ? t('conflict.status.deleted')
        : todo.completed ? t('conflict.status.completed') : t('conflict.status.inProgress'),
      changed: false,
    },
    { label: t('conflict.field.priority'), value: priorityShortLabel(todo.priority), changed: false },
    { label: t('conflict.field.due'), value: todo.dueDate || t('common.none'), changed: false },
  ]
}

/** 同一字段两边值不一致时高亮，让用户一眼看到改了什么 */
function rowsFor(item: SyncConflict, side: Side): FieldRow[] {
  const version = item[side]
  if (!version) return []
  const mine = fieldsOf(version, item.entity)
  const otherVersion = side === 'local' ? item.remote : item.local
  const other = otherVersion ? fieldsOf(otherVersion, item.entity) : []
  return mine.map((row) => {
    const counterpart = other.find((f) => f.label === row.label)
    return { ...row, changed: !!counterpart && counterpart.value !== row.value }
  })
}

function choice(item: SyncConflict, side: Side): boolean {
  return choices.value[item.opId] === side
}

function select(item: SyncConflict, side: Side): void {
  choices.value[item.opId] = side
}

function timeOf(ts: number): string {
  return relativeTime(ts, locale.value)
}

function close(): void {
  if (busy.value) return
  emit('close')
}

async function apply(): Promise<void> {
  if (props.demo) {
    close()
    return
  }
  busy.value = true
  errorMsg.value = ''
  try {
    await resolveConflicts(choices.value)
    emit('resolved')
    emit('close')
  } catch (err) {
    errorMsg.value = localizeError(err) || t('conflict.fail')
  } finally {
    busy.value = false
  }
}

/** 样式预览用的示例冲突，完全独立于真实数据 */
function makeDemoConflicts(): SyncConflict[] {
  const now = Date.now()
  const baseTodo = {
    id: 'preview-todo', notes: '', completed: false, categoryId: null,
    createdAt: now - 86400000, completedAt: null, order: 0, deletedAt: null,
  } as Todo
  const baseCategory = {
    id: 'preview-cat', order: 0, createdAt: now - 172800000, deletedAt: null,
  } as Category
  return [
    {
      opId: 'preview-op-1', entity: 'todo', entityId: baseTodo.id,
      title: t('conflict.demo.title1'),
      local: {
        ...baseTodo, title: t('conflict.demo.title1'), notes: t('conflict.demo.notes1'),
        priority: 'high', dueDate: '2026-12-12', version: 3, updatedAt: now - 12 * 60000,
      },
      remote: {
        ...baseTodo, title: t('conflict.demo.title1Remote'), notes: t('conflict.demo.notes1Remote'),
        priority: 'medium', dueDate: '2026-12-15', version: 4, updatedAt: now - 5 * 60000,
      },
      localVersion: 3, remoteVersion: 4,
      localUpdatedAt: now - 12 * 60000, remoteUpdatedAt: now - 5 * 60000,
      demo: true,
    },
    {
      opId: 'preview-op-2', entity: 'category', entityId: baseCategory.id,
      title: t('conflict.demo.title2'),
      local: { ...baseCategory, name: t('conflict.demo.name2'), color: 'mint', version: 2, updatedAt: now - 3600000 },
      remote: { ...baseCategory, name: t('conflict.demo.name2Remote'), color: 'sky', version: 3, updatedAt: now - 1800000 },
      localVersion: 2, remoteVersion: 3,
      localUpdatedAt: now - 3600000, remoteUpdatedAt: now - 1800000,
      demo: true,
    },
  ]
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="props.visible"
      class="fixed inset-0 z-[70] flex items-end justify-center bg-ink/30 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="close"
    >
      <div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-cream-200 bg-cream-50 p-5 shadow-lift sm:rounded-3xl sm:p-6">
        <div class="mb-4 flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-start gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lilac-50 text-lilac-600">
              <AppIcon name="layers" :size="20" />
            </span>
            <div>
              <h2 class="text-base font-semibold text-ink sm:text-lg">{{ t('conflict.title', { n: shown.length }) }}</h2>
              <p class="mt-1 text-xs leading-5 text-ink-soft">
                {{ t('conflict.desc') }}
              </p>
            </div>
          </div>
          <button class="icon-btn" :aria-label="t('common.close')" @click="close">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <div v-if="props.demo" class="mb-4 rounded-xl bg-butter-50 px-3 py-2 text-[11px] text-ink-soft">
          {{ t('conflict.demoNote') }}
        </div>
        <p v-if="errorMsg" class="mb-4 rounded-xl bg-peach-50 px-3 py-2 text-center text-xs text-peach-600">
          {{ errorMsg }}
        </p>

        <div class="space-y-3">
          <section
            v-for="item in shown"
            :key="item.opId"
            class="rounded-2xl border border-cream-200 bg-white/70 p-3.5 sm:p-4"
          >
            <div class="mb-3 flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-2">
                <span
                  class="chip"
                  :class="item.entity === 'todo' ? 'bg-mint-50 text-mint-600' : 'bg-butter-50 text-butter-600'"
                >
                  {{ t(item.entity === 'todo' ? 'conflict.todo' : 'conflict.category') }}
                </span>
                <h3 class="truncate text-sm font-medium text-ink">{{ item.title }}</h3>
              </div>
              <span class="shrink-0 text-[11px] text-ink-faint">v{{ item.localVersion }} → v{{ item.remoteVersion }}</span>
            </div>

            <div class="grid gap-2.5 sm:grid-cols-2">
              <button
                v-for="side in (['local', 'remote'] as Side[])"
                :key="side"
                type="button"
                class="rounded-xl border p-3 text-left transition active:scale-[0.99]"
                :class="choice(item, side)
                  ? side === 'local'
                    ? 'border-mint-300 bg-mint-50 ring-2 ring-mint-100'
                    : 'border-lilac-300 bg-lilac-50 ring-2 ring-lilac-100'
                  : 'border-cream-200 bg-cream-50/60 hover:border-cream-300'"
                :aria-pressed="choice(item, side)"
                @click="select(item, side)"
              >
                <div class="mb-2.5 flex items-center justify-between gap-2">
                  <span
                    class="flex items-center gap-1.5 text-xs font-semibold"
                    :class="side === 'local' ? 'text-mint-600' : 'text-lilac-600'"
                  >
                    <AppIcon :name="side === 'local' ? 'layers' : 'cloud'" :size="14" />
                    {{ t(side === 'local' ? 'conflict.local' : 'conflict.cloud') }}
                  </span>
                  <span class="flex items-center gap-1.5 text-[10px] text-ink-faint">
                    {{ timeOf(side === 'local' ? item.localUpdatedAt : item.remoteUpdatedAt) }}
                    <span
                      v-if="choice(item, side)"
                      class="flex h-4 w-4 items-center justify-center rounded-full text-white"
                      :class="side === 'local' ? 'bg-mint-500' : 'bg-lilac-500'"
                    >
                      <AppIcon name="check" :size="10" :stroke-width="3" />
                    </span>
                  </span>
                </div>
                <dl class="space-y-1.5">
                  <div
                    v-for="field in rowsFor(item, side)"
                    :key="field.label"
                    class="flex items-start gap-2 text-[11px] leading-4"
                  >
                    <dt class="w-14 shrink-0 text-ink-faint">{{ field.label }}</dt>
                    <dd
                      class="min-w-0 flex-1 break-words"
                      :class="field.changed ? 'font-medium text-ink' : 'text-ink-soft'"
                    >
                      <span
                        v-if="field.changed"
                        class="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-peach-500 align-middle"
                      />
                      {{ field.value }}
                    </dd>
                  </div>
                </dl>
              </button>
            </div>
          </section>
        </div>

        <div class="mt-5 flex flex-col gap-3 border-t border-cream-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p class="text-[11px] leading-4 text-ink-faint">
            {{ t('conflict.notice') }}
          </p>
          <div class="flex shrink-0 gap-2">
            <button class="soft-btn" @click="close">{{ props.demo ? t('conflict.closePreview') : t('conflict.later') }}</button>
            <button
              class="rounded-xl bg-mint-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-mint-600 disabled:opacity-50"
              :disabled="busy || !shown.length"
              @click="apply"
            >
              {{ props.demo ? t('conflict.applyDemo') : busy ? t('conflict.applying') : t('conflict.apply') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

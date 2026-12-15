<script setup lang="ts">
import { nextTick, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import type { Category } from '@/db/types'
import { categoryTheme } from '@/utils/theme'
import { useI18n } from '@/composables/useI18n'

const props = defineProps<{
  view: string
  categories: Category[]
  counts: Record<string, number>
}>()

const emit = defineEmits<{
  (e: 'select', key: string): void
  (e: 'add-category', name: string): void
  (e: 'remove-category', id: string): void
  (e: 'open-settings'): void
}>()

const { t } = useI18n()

const views = [
  { key: 'today', label: 'view.today', icon: 'sun' },
  { key: 'upcoming', label: 'view.upcoming', icon: 'clock' },
  { key: 'all', label: 'view.all', icon: 'layers' },
  { key: 'done', label: 'view.done', icon: 'done' },
] as const

const adding = ref(false)
const newName = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

async function startAdd(): Promise<void> {
  adding.value = true
  await nextTick()
  inputEl.value?.focus()
}

function submitAdd(): void {
  const value = newName.value.trim()
  if (!value) {
    adding.value = false
    return
  }
  emit('add-category', value)
  newName.value = ''
  void nextTick(() => inputEl.value?.focus())
}
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden px-4 pb-5 pt-7">
    <!-- 上半部分独立滚动：窗口偏矮或分类较多时，不会把底部设置入口挤出视口 -->
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div class="mb-8 px-2">
        <div class="flex items-center gap-2.5">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-mint-500 text-white shadow-sm">
            <AppIcon name="check" :size="19" :stroke-width="2.5" />
          </div>
          <div>
            <p class="text-xl font-semibold leading-none tracking-tight text-ink">Dozy<span class="text-mint-500">.</span></p>
            <p class="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Do less. Do easy.</p>
          </div>
        </div>
      </div>

      <nav class="space-y-1">
        <button
          v-for="item in views"
          :key="item.key"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition"
          :class="props.view === item.key ? 'bg-white font-medium text-ink shadow-soft' : 'text-ink-soft hover:bg-cream-100'"
          @click="emit('select', item.key)"
        >
          <AppIcon :name="item.icon" :size="17" :class="props.view === item.key ? 'text-mint-600' : ''" />
          <span class="flex-1">{{ t(item.label) }}</span>
          <span v-if="props.counts[item.key]" class="text-xs tabular-nums text-ink-faint">
            {{ props.counts[item.key] }}
          </span>
        </button>
      </nav>

      <div class="mt-7 flex items-center justify-between px-3">
        <span class="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{{ t('sidebar.categories') }}</span>
        <button class="icon-btn h-7 w-7" :aria-label="t('sidebar.addCategory')" @click="startAdd">
          <AppIcon name="plus" :size="15" />
        </button>
      </div>

      <div class="mt-1.5 space-y-0.5">
        <div
          v-for="category in props.categories"
          :key="category.id"
          class="group flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition"
          :class="props.view === `cat:${category.id}` ? 'bg-white font-medium text-ink shadow-soft' : 'text-ink-soft hover:bg-cream-100'"
        >
          <button class="flex min-w-0 flex-1 items-center gap-2.5 text-left" @click="emit('select', `cat:${category.id}`)">
            <span class="h-2 w-2 shrink-0 rounded-full" :class="categoryTheme[category.color].dot" />
            <span class="truncate">{{ category.name }}</span>
          </button>
          <span v-if="props.counts[`cat:${category.id}`]" class="text-xs tabular-nums text-ink-faint">
            {{ props.counts[`cat:${category.id}`] }}
          </span>
          <button
            class="text-ink-faint opacity-0 transition hover:text-peach-600 group-hover:opacity-100"
            :aria-label="t('common.deleteCategory')"
            @click="emit('remove-category', category.id)"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </div>

        <div v-if="adding" class="px-1 pt-1">
          <input
            ref="inputEl"
            v-model="newName"
            class="field py-2 text-sm"
            maxlength="24"
            :placeholder="t('sidebar.categoryName')"
            @keydown.enter.prevent="submitAdd"
            @keydown.esc.prevent="adding = false"
            @blur="submitAdd"
          />
        </div>
        <p v-else-if="!props.categories.length" class="px-3 py-2 text-xs text-ink-faint">{{ t('sidebar.noCategories') }}</p>
      </div>
    </div>

    <!-- 底部常驻：设置入口始终完整可见，不随上方列表滚动；云端同步统一收敛到设置弹窗内 -->
    <div class="shrink-0 pt-6">
      <button class="soft-btn w-full" @click="emit('open-settings')">
        <AppIcon name="settings" :size="17" />
        {{ t('sidebar.settings') }}
      </button>
    </div>
  </div>
</template>

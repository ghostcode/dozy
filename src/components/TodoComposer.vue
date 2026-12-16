<script setup lang="ts">
import { nextTick, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import type { Category, Priority, TodoInput } from '@/db/types'
import { useI18n } from '@/composables/useI18n'

const props = defineProps<{ categories: Category[] }>()
const emit = defineEmits<{ (e: 'add', input: TodoInput): void }>()

const { t } = useI18n()

const expanded = ref(false)
const title = ref('')
const notes = ref('')
const categoryId = ref('')
const priority = ref<Priority>('none')
const dueDate = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

const priorityOptions = [
  { value: 'none', label: 'common.normal' },
  { value: 'low', label: 'common.low' },
  { value: 'medium', label: 'common.medium' },
  { value: 'high', label: 'common.high' },
] as const

function expand(): void {
  expanded.value = true
}

function submit(): void {
  const value = title.value.trim()
  if (!value) {
    inputEl.value?.focus()
    return
  }
  emit('add', {
    title: value,
    notes: notes.value.trim(),
    categoryId: categoryId.value || null,
    priority: priority.value,
    dueDate: dueDate.value || null,
  })
  title.value = ''
  notes.value = ''
  categoryId.value = ''
  priority.value = 'none'
  dueDate.value = ''
  nextTick(() => inputEl.value?.focus())
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    submit()
  } else if (event.key === 'Escape') {
    title.value = ''
    expanded.value = false
    inputEl.value?.blur()
  }
}

function cancel(): void {
  title.value = ''
  notes.value = ''
  categoryId.value = ''
  priority.value = 'none'
  dueDate.value = ''
  expanded.value = false
}

/**
 * 焦点移出整个添加面板时自动收起（只收起、不清空已填内容）。
 * 用 relatedTarget / activeElement 判断焦点是否仍在面板内部——
 * 否则从标题框点到备注、下拉框、日期框时会误收起。
 * setTimeout 兜底：原生日期选择器等场景 relatedTarget 可能为 null。
 */
function onFocusOut(event: FocusEvent): void {
  const root = event.currentTarget as HTMLElement
  const next = event.relatedTarget as Node | null
  if (next && root.contains(next)) return
  window.setTimeout(() => {
    if (root.contains(document.activeElement)) return
    expanded.value = false
  }, 0)
}
</script>

<template>
  <div
    class="panel overflow-hidden transition-shadow duration-300"
    :class="expanded ? 'shadow-lift ring-2 ring-mint-100' : ''"
    @focusout="onFocusOut"
  >
    <div class="flex items-center gap-3 px-4 py-3 sm:px-5">
      <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mint-100 text-mint-600">
        <AppIcon name="plus" :size="18" :stroke-width="2.2" />
      </div>
      <input
        ref="inputEl"
        v-model="title"
        type="text"
        maxlength="200"
        :placeholder="t('composer.placeholder')"
        class="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] text-ink outline-none placeholder:text-ink-faint"
        @focus="expand"
        @keydown="onKeydown"
      />
      <button
        v-if="expanded && title.trim()"
        class="rounded-xl bg-mint-500 px-3.5 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-mint-600 active:scale-95"
        @click="submit"
      >
        {{ t('composer.add') }}
      </button>
    </div>

    <Transition name="fade">
      <div v-if="expanded" class="border-t border-cream-200 px-4 pb-4 pt-3 sm:px-5">
        <textarea
          v-model="notes"
          rows="2"
          maxlength="1000"
          :placeholder="t('composer.notes')"
          class="field mb-3 resize-none"
          @keydown.esc.prevent="cancel"
        />
        <div class="flex flex-wrap items-center gap-2">
          <select v-model="categoryId" class="field w-auto min-w-[110px] py-2" :aria-label="t('common.category')">
            <option value="">{{ t('common.noCategory') }}</option>
            <option v-for="category in props.categories" :key="category.id" :value="category.id">
              {{ category.name }}
            </option>
          </select>
          <select v-model="priority" class="field w-auto py-2" :aria-label="t('common.priority')">
            <option v-for="option in priorityOptions" :key="option.value" :value="option.value">
              {{ t(option.label) }}
            </option>
          </select>
          <div class="flex items-center gap-1.5">
            <input v-model="dueDate" type="date" class="field w-auto py-2" :aria-label="t('common.dueDate')" />
            <!-- 移动端 WebView 的原生日期控件没有清除入口，选中后给一个显式按钮 -->
            <button
              v-if="dueDate"
              class="soft-btn shrink-0 px-2.5 py-2 text-xs"
              :aria-label="t('common.clearDueDate')"
              @click="dueDate = ''"
            >
              {{ t('common.clear') }}
            </button>
          </div>
          <button class="soft-btn ml-auto text-xs" @click="cancel">{{ t('composer.collapse') }}</button>
        </div>
      </div>
    </Transition>
  </div>
</template>

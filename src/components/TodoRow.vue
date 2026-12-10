<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import type { Category, Priority, Todo, TodoInput } from '@/db/types'
import { formatDue } from '@/utils/date'
import { categoryTheme, priorityTheme } from '@/utils/theme'

const props = defineProps<{ todo: Todo; categories: Category[]; category?: Category }>()
const emit = defineEmits<{
  (e: 'toggle', id: string): void
  (e: 'remove', id: string): void
  (e: 'update', id: string, patch: Partial<TodoInput>): void
}>()

const editing = ref(false)
const editTitle = ref('')
const editNotes = ref('')
const editCategory = ref('')
const editPriority = ref<Priority>('none')
const editDue = ref('')

const due = computed(() => formatDue(props.todo.dueDate))
const dueClass = computed(() => {
  if (!due.value) return ''
  return {
    overdue: 'bg-peach-50 text-peach-600',
    today: 'bg-butter-50 text-butter-600',
    tomorrow: 'bg-sky-50 text-sky-600',
    normal: 'bg-cream-100 text-ink-soft',
  }[due.value.tone]
})
const priority = computed(() => priorityTheme[props.todo.priority])

function startEdit(): void {
  editTitle.value = props.todo.title
  editNotes.value = props.todo.notes
  editCategory.value = props.todo.categoryId ?? ''
  editPriority.value = props.todo.priority
  editDue.value = props.todo.dueDate ?? ''
  editing.value = true
}

function saveEdit(): void {
  const value = editTitle.value.trim()
  if (!value) return
  emit('update', props.todo.id, {
    title: value,
    notes: editNotes.value.trim(),
    categoryId: editCategory.value || null,
    priority: editPriority.value,
    dueDate: editDue.value || null,
  })
  editing.value = false
}

function cancelEdit(): void {
  editing.value = false
}
</script>

<template>
  <div class="group rounded-2xl px-3 py-2.5 transition-colors hover:bg-white/80">
    <div class="flex items-start gap-3">
      <button
        class="mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-all duration-200"
        :class="
          props.todo.completed
            ? 'border-mint-500 bg-mint-500 text-white'
            : 'border-cream-300 text-transparent hover:border-mint-500 hover:bg-mint-50'
        "
        :aria-label="props.todo.completed ? '标记为未完成' : '标记为完成'"
        @click="emit('toggle', props.todo.id)"
      >
        <AppIcon name="check" :size="13" :stroke-width="2.8" />
      </button>

      <div class="min-w-0 flex-1 pt-0.5">
        <p
          class="break-words text-[15px] leading-6 transition-colors"
          :class="props.todo.completed ? 'text-ink-faint line-through' : 'text-ink'"
        >
          {{ props.todo.title }}
        </p>
        <p v-if="props.todo.notes && !props.todo.completed" class="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-faint">
          {{ props.todo.notes }}
        </p>

        <div v-if="!props.todo.completed" class="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span v-if="props.category" class="chip" :class="categoryTheme[props.category.color].chip">
            <span class="h-1.5 w-1.5 rounded-full" :class="categoryTheme[props.category.color].dot" />
            {{ props.category.name }}
          </span>
          <span v-if="due" class="chip" :class="dueClass">
            <AppIcon name="calendar" :size="12" />
            {{ due.text }}
          </span>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <span v-if="props.todo.priority !== 'none' && !props.todo.completed" class="chip" :class="priority.chip">
          <span class="h-1.5 w-1.5 rounded-full" :class="priority.dot" />
          {{ priority.label }}优先
        </span>
        <div class="flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button class="icon-btn h-8 w-8" aria-label="编辑" @click="startEdit">
            <AppIcon name="edit" :size="16" />
          </button>
          <button
            class="icon-btn h-8 w-8 hover:bg-peach-50 hover:text-peach-600"
            aria-label="删除"
            @click="emit('remove', props.todo.id)"
          >
            <AppIcon name="trash" :size="16" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="editing" class="mt-3 border-t border-cream-200 pt-3">
      <input v-model="editTitle" class="field mb-2" maxlength="200" placeholder="任务标题" @keydown.enter.prevent="saveEdit" />
      <textarea v-model="editNotes" rows="2" class="field mb-2 resize-none" maxlength="1000" placeholder="备注" />
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="editCategory" class="field w-auto min-w-[104px] py-2" aria-label="分类">
          <option value="">无分类</option>
          <option v-for="item in props.categories" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
        <select v-model="editPriority" class="field w-auto py-2" aria-label="优先级">
          <option value="none">普通</option>
          <option value="low">低优先</option>
          <option value="medium">中优先</option>
          <option value="high">高优先</option>
        </select>
        <input v-model="editDue" type="date" class="field w-auto py-2" aria-label="截止日期" />
        <div class="ml-auto flex items-center gap-1">
          <button class="soft-btn text-xs" @click="cancelEdit">取消</button>
          <button
            class="rounded-xl bg-mint-500 px-3 py-2 text-xs font-medium text-white transition hover:bg-mint-600 active:scale-95"
            @click="saveEdit"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

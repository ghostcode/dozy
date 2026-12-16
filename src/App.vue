<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from './components/AppIcon.vue'
import Sidebar from './components/Sidebar.vue'
import TodoComposer from './components/TodoComposer.vue'
import TodoRow from './components/TodoRow.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import AuthDialog from './components/AuthDialog.vue'
import ConflictDialog from './components/ConflictDialog.vue'
import RecoveryDialog from './components/RecoveryDialog.vue'
import type { Todo, TodoInput } from './db/types'
import { useCategories } from './composables/useCategories'
import { useSettings } from './composables/useSettings'
import { useI18n } from './composables/useI18n'
import { useTodos } from './composables/useTodos'
import { useAuth } from './composables/useAuth'
import { useSync } from './composables/useSync'
import { startAutoSync } from './composables/useAutoSync'
import { dateKey, greeting, todayText } from './utils/date'
import { categoryTheme, priorityOrder } from './utils/theme'

const { todos, loading, init, refresh: refreshTodos, add: addTodo, update: updateTodo, remove: removeTodo, restore: restoreTodo } = useTodos()
const { categories, refresh: refreshCategories, add: addCategory, remove: removeCategory } = useCategories()
const { showCompleted, sortMode, load: loadSettings } = useSettings()
const { t, locale } = useI18n()
const { init: initAuth } = useAuth()
const { syncNow } = useSync()

const view = ref('today')
const query = ref('')
const searchOpen = ref(false)
const settingsOpen = ref(false)
const authOpen = ref(false)
const conflictsOpen = ref(false)
const conflictDemo = ref(false)
const recoveryOpen = ref(false)
const recoveryDemo = ref(false)
const categorySheetOpen = ref(false)
const deleted = ref<{ id: string; title: string } | null>(null)
let deleteTimer: number | undefined

const mobileNav = [
  { key: 'today', label: 'app.nav.today', icon: 'sun' },
  { key: 'upcoming', label: 'app.nav.upcoming', icon: 'clock' },
  { key: 'all', label: 'app.nav.all', icon: 'layers' },
  { key: 'done', label: 'app.nav.done', icon: 'done' },
] as const

let stopAutoSync: (() => void) | undefined

onMounted(async () => {
  await Promise.all([init(), loadSettings(), initAuth()])
  await refreshCategories()
  // 会话恢复完成后再启动自动同步；游客态不发请求，登录态变化由内部响应式判断
  stopAutoSync = startAutoSync({
    onSynced: async () => {
      await Promise.all([refreshTodos(), refreshCategories()])
    },
    onConflicts: () => showConflicts(),
  })
})

onUnmounted(() => stopAutoSync?.())

function openConflictPreview(): void {
  settingsOpen.value = false
  conflictDemo.value = true
  conflictsOpen.value = true
}

function showConflicts(): void {
  settingsOpen.value = false
  conflictDemo.value = false
  conflictsOpen.value = true
}

async function onConflictsResolved(): Promise<void> {
  await syncNow()
  await Promise.all([refreshTodos(), refreshCategories()])
}

function openRecoveryPreview(): void {
  settingsOpen.value = false
  recoveryDemo.value = true
  recoveryOpen.value = true
}

function showRecovery(): void {
  settingsOpen.value = false
  recoveryDemo.value = false
  recoveryOpen.value = true
}

async function onRecovered(): Promise<void> {
  await Promise.all([refreshTodos(), refreshCategories(), loadSettings()])
}

function selectView(key: string): void {
  view.value = key
  categorySheetOpen.value = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

const headerDate = computed(() => `${todayText(locale.value)} · ${greeting(locale.value)}`)

const viewMeta = computed(() => {
  switch (view.value) {
    case 'today':
      return { title: t('view.today'), subtitle: t('view.sub.today') }
    case 'upcoming':
      return { title: t('view.upcoming'), subtitle: t('view.sub.upcoming') }
    case 'done':
      return { title: t('view.done'), subtitle: t('view.sub.done') }
    case 'all':
      return { title: t('view.all'), subtitle: t('view.sub.all') }
    default: {
      const category = categories.value.find((item) => `cat:${item.id}` === view.value)
      return { title: category?.name ?? t('view.category'), subtitle: t('view.sub.category') }
    }
  }
})

const counts = computed<Record<string, number>>(() => {
  const today = dateKey()
  const pending = todos.value.filter((todo) => !todo.completed)
  const result: Record<string, number> = {
    today: pending.filter((todo) => !todo.dueDate || todo.dueDate <= today).length,
    upcoming: pending.filter((todo) => todo.dueDate && todo.dueDate > today).length,
    all: pending.length,
    done: todos.value.filter((todo) => todo.completed).length,
  }
  for (const category of categories.value) {
    result[`cat:${category.id}`] = pending.filter((todo) => todo.categoryId === category.id).length
  }
  return result
})

// order 由 createTodo 递增分配（越大越新）；同组内按新增时间倒序，最新添加的排最前
const byNewest = (a: Todo, b: Todo): number => b.order - a.order

function sortList(list: Todo[]): Todo[] {
  const mode = sortMode.value
  return list.slice().sort((a, b) => {
    if (mode === 'due') {
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate)
      if (a.dueDate) return -1
      if (b.dueDate) return 1
      return byNewest(a, b)
    }
    if (mode === 'priority') {
      const diff = priorityOrder[a.priority] - priorityOrder[b.priority]
      if (diff) return diff
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate)
      return byNewest(a, b)
    }
    return byNewest(a, b)
  })
}

const visibleTodos = computed(() => {
  const today = dateKey()
  let list = todos.value.slice()

  if (view.value === 'done') {
    list = list.filter((todo) => todo.completed)
  } else {
    list = list.filter((todo) => !todo.completed || showCompleted.value)
    if (view.value === 'today') {
      list = list.filter((todo) => !todo.dueDate || todo.dueDate <= today)
    } else if (view.value === 'upcoming') {
      list = list.filter((todo) => !todo.completed && todo.dueDate && todo.dueDate > today)
    } else if (view.value.startsWith('cat:')) {
      const id = view.value.slice(4)
      list = list.filter((todo) => todo.categoryId === id)
    }
  }

  const keyword = query.value.trim().toLowerCase()
  if (keyword) {
    list = list.filter(
      (todo) => todo.title.toLowerCase().includes(keyword) || todo.notes.toLowerCase().includes(keyword),
    )
  }
  return sortList(list)
})

const pendingTodos = computed(() => visibleTodos.value.filter((todo) => !todo.completed))
const completedTodos = computed(() => visibleTodos.value.filter((todo) => todo.completed))
const showPending = computed(() => view.value !== 'done')

async function handleAdd(input: TodoInput): Promise<void> {
  await addTodo(input)
}

async function handleRemove(id: string): Promise<void> {
  const target = todos.value.find((todo) => todo.id === id)
  await removeTodo(id)
  if (!target) return
  deleted.value = { id, title: target.title }
  window.clearTimeout(deleteTimer)
  deleteTimer = window.setTimeout(() => {
    deleted.value = null
  }, 5000)
}

async function undoDelete(): Promise<void> {
  if (!deleted.value) return
  await restoreTodo(deleted.value.id)
  deleted.value = null
  window.clearTimeout(deleteTimer)
}

function categoryOf(id: string | null) {
  return id ? categories.value.find((category) => category.id === id) : undefined
}

const newCategoryName = ref('')

async function submitCategory(): Promise<void> {
  const name = newCategoryName.value.trim()
  if (!name) return
  await addCategory({ name })
  newCategoryName.value = ''
}
</script>

<template>
  <div class="min-h-screen bg-cream-50">
    <div class="mx-auto flex min-h-screen max-w-6xl">
      <aside class="hidden w-[248px] shrink-0 border-r border-cream-200 lg:block">
        <div class="sticky top-0 h-screen">
          <Sidebar
            :view="view"
            :categories="categories"
            :counts="counts"
            @select="selectView"
            @add-category="(name) => addCategory({ name })"
            @remove-category="removeCategory"
            @open-settings="settingsOpen = true"
          />
        </div>
      </aside>

      <main class="min-w-0 flex-1 px-5 pb-32 pt-8 sm:px-9 lg:px-12 lg:pb-16 lg:pt-11">
        <header class="mb-7">
          <p class="text-xs font-medium tracking-wide text-ink-faint">
            {{ headerDate }}
          </p>
          <div class="mt-1 flex items-end justify-between gap-4">
            <div>
              <h1 class="text-[27px] font-semibold leading-tight tracking-tight text-ink sm:text-[32px]">
                {{ viewMeta.title }}
              </h1>
              <p class="mt-1.5 text-sm text-ink-faint">{{ viewMeta.subtitle }}</p>
            </div>
            <div class="flex items-center gap-0.5">
              <button class="icon-btn lg:hidden" :aria-label="t('app.aria.category')" @click="categorySheetOpen = true">
                <AppIcon name="tag" :size="19" />
              </button>
              <button class="icon-btn" :aria-label="t('app.aria.search')" @click="searchOpen = !searchOpen">
                <AppIcon name="search" :size="19" />
              </button>
            </div>
          </div>
          <Transition name="fade">
            <input
              v-if="searchOpen"
              v-model="query"
              class="field mt-4"
              type="search"
              :placeholder="t('app.searchPlaceholder')"
              autofocus
            />
          </Transition>
        </header>

        <TodoComposer :categories="categories" @add="handleAdd" />

        <div v-if="loading" class="mt-8 space-y-2">
          <div v-for="i in 3" :key="i" class="h-14 animate-pulse rounded-2xl bg-cream-100" />
        </div>

        <template v-else>
          <div v-if="!visibleTodos.length" class="panel mt-6 flex flex-col items-center px-6 py-14 text-center">
            <div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-mint-50 text-mint-500">
              <AppIcon name="sparkle" :size="26" />
            </div>
            <p class="mt-4 text-sm font-medium text-ink">
              {{ query ? t('app.empty.noMatch') : t('app.empty.blank') }}
            </p>
            <p class="mt-1.5 max-w-xs text-xs leading-5 text-ink-faint">
              {{ query ? t('app.empty.noMatchHint') : t('app.empty.blankHint') }}
            </p>
          </div>

          <div v-if="showPending && pendingTodos.length" class="mt-7">
            <TransitionGroup name="list" tag="div" class="space-y-0.5">
              <TodoRow
                v-for="todo in pendingTodos"
                :key="todo.id"
                :todo="todo"
                :categories="categories"
                :category="categoryOf(todo.categoryId)"
                @toggle="updateTodo(todo.id, { completed: !todo.completed })"
                @update="(id, patch) => updateTodo(id, patch)"
                @remove="handleRemove"
              />
            </TransitionGroup>
          </div>

          <div v-if="completedTodos.length" class="mt-8">
            <div class="mb-2 flex items-center gap-3 px-3">
              <span class="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                {{ t('app.completedSection', { n: completedTodos.length }) }}
              </span>
              <div class="h-px flex-1 bg-cream-200" />
            </div>
            <TransitionGroup name="list" tag="div" class="space-y-0.5">
              <TodoRow
                v-for="todo in completedTodos"
                :key="todo.id"
                :todo="todo"
                :categories="categories"
                :category="categoryOf(todo.categoryId)"
                @toggle="updateTodo(todo.id, { completed: false })"
                @update="(id, patch) => updateTodo(id, patch)"
                @remove="handleRemove"
              />
            </TransitionGroup>
          </div>
        </template>
      </main>
    </div>

    <nav class="fixed bottom-0 left-0 right-0 z-30 flex border-t border-cream-200 bg-cream-50/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <button
        v-for="item in mobileNav"
        :key="item.key"
        class="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition"
        :class="view === item.key ? 'text-mint-600' : 'text-ink-faint'"
        @click="selectView(item.key)"
      >
        <AppIcon :name="item.icon" :size="20" />
        {{ t(item.label) }}
      </button>
      <button
        class="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition"
        :class="settingsOpen ? 'text-mint-600' : 'text-ink-faint'"
        @click="settingsOpen = true"
      >
        <AppIcon name="settings" :size="20" />
        {{ t('app.nav.settings') }}
      </button>
    </nav>

    <Transition name="fade">
      <div
        v-if="categorySheetOpen"
        class="fixed inset-0 z-40 flex items-end bg-ink/20 backdrop-blur-sm lg:hidden"
        @click.self="categorySheetOpen = false"
      >
        <div class="w-full rounded-t-3xl border-t border-cream-200 bg-cream-50 p-5 pb-8">
          <div class="mb-4 flex items-center justify-between">
            <p class="text-sm font-semibold text-ink">{{ t('app.byCategory') }}</p>
            <button class="icon-btn" :aria-label="t('common.close')" @click="categorySheetOpen = false">
              <AppIcon name="close" :size="18" />
            </button>
          </div>
          <div class="space-y-1">
            <button
              class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm"
              :class="view === 'all' ? 'bg-white font-medium shadow-soft' : ''"
              @click="selectView('all')"
            >
              <AppIcon name="layers" :size="17" class="text-ink-soft" />
              {{ t('app.allTasks') }}
            </button>
            <button
              v-for="category in categories"
              :key="category.id"
              class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm"
              :class="view === `cat:${category.id}` ? 'bg-white font-medium shadow-soft' : ''"
              @click="selectView(`cat:${category.id}`)"
            >
              <span class="h-2 w-2 rounded-full" :class="categoryTheme[category.color].dot" />
              {{ category.name }}
            </button>
            <p v-if="!categories.length" class="px-3 py-2 text-xs text-ink-faint">{{ t('app.noCategoriesSheet') }}</p>
          </div>
          <div class="mt-4 flex items-center gap-2 border-t border-cream-200 pt-4">
            <input
              v-model="newCategoryName"
              class="field flex-1 py-2 text-sm"
              maxlength="24"
              :placeholder="t('app.newCategoryName')"
              @keydown.enter.prevent="submitCategory"
            />
            <button
              class="shrink-0 rounded-xl bg-mint-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-mint-600 disabled:opacity-40"
              :disabled="!newCategoryName.trim()"
              @click="submitCategory"
            >
              {{ t('app.add') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div
        v-if="deleted"
        class="fixed bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 whitespace-nowrap rounded-2xl bg-ink px-4 py-3 text-xs text-white shadow-lift lg:bottom-7"
      >
        <span class="max-w-[180px] truncate">{{ t('app.deleted', { title: deleted.title }) }}</span>
        <button class="font-semibold text-mint-300" @click="undoDelete">{{ t('app.undo') }}</button>
      </div>
    </Transition>

    <SettingsPanel
      :visible="settingsOpen"
      @close="settingsOpen = false"
      @open-auth="settingsOpen = false; authOpen = true"
      @preview-conflicts="openConflictPreview"
      @conflicts-found="showConflicts"
      @open-recovery="showRecovery"
      @preview-recovery="openRecoveryPreview"
    />
    <AuthDialog
      :visible="authOpen"
      @close="authOpen = false"
      @signed-in="refreshTodos(); refreshCategories()"
    />
    <ConflictDialog
      :visible="conflictsOpen"
      :demo="conflictDemo"
      @close="conflictsOpen = false"
      @resolved="onConflictsResolved"
    />
    <RecoveryDialog
      :visible="recoveryOpen"
      :demo="recoveryDemo"
      @close="recoveryOpen = false"
      @recovered="onRecovered"
    />
  </div>
</template>

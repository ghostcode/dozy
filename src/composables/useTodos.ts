import { ref } from 'vue'
import * as store from '@/db'
import type { Todo, TodoInput } from '@/db/types'

const todos = ref<Todo[]>([])
const loading = ref(true)

async function refresh(): Promise<void> {
  todos.value = await store.listTodos()
}

async function init(): Promise<void> {
  loading.value = true
  await store.ensureGuestIdentity()
  await refresh()
  loading.value = false
}

async function add(input: TodoInput): Promise<Todo> {
  const todo = await store.createTodo(input)
  await refresh()
  return todo
}

async function update(
  id: string,
  patch: Partial<TodoInput> & Partial<Pick<Todo, 'completed' | 'order'>>,
): Promise<void> {
  await store.updateTodo(id, patch)
  await refresh()
}

async function remove(id: string): Promise<void> {
  await store.deleteTodo(id)
  await refresh()
}

async function restore(id: string): Promise<void> {
  await store.restoreTodo(id)
  await refresh()
}

export function useTodos() {
  return { todos, loading, init, refresh, add, update, remove, restore }
}

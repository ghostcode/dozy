import { ref } from 'vue'
import * as store from '@/db'
import type { Category, CategoryInput } from '@/db/types'

const categories = ref<Category[]>([])

async function refresh(): Promise<void> {
  categories.value = await store.listCategories()
}

async function add(input: CategoryInput): Promise<Category> {
  const category = await store.createCategory(input)
  await refresh()
  return category
}

async function update(id: string, patch: Partial<CategoryInput>): Promise<void> {
  await store.updateCategory(id, patch)
  await refresh()
}

async function remove(id: string): Promise<void> {
  await store.deleteCategory(id)
  await refresh()
}

export function useCategories() {
  return { categories, refresh, add, update, remove }
}

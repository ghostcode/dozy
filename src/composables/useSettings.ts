import { ref } from 'vue'
import * as store from '@/db'

export type SortMode = 'manual' | 'due' | 'priority'

const showCompleted = ref(true)
const sortMode = ref<SortMode>('manual')
const ready = ref(false)

async function load(): Promise<void> {
  showCompleted.value = await store.getSetting('showCompleted', true)
  sortMode.value = await store.getSetting<SortMode>('sortMode', 'manual')
  ready.value = true
}

async function setShowCompleted(value: boolean): Promise<void> {
  showCompleted.value = value
  await store.setSetting('showCompleted', value)
}

async function setSortMode(value: SortMode): Promise<void> {
  sortMode.value = value
  await store.setSetting('sortMode', value)
}

export function useSettings() {
  return { showCompleted, sortMode, ready, load, setShowCompleted, setSortMode }
}

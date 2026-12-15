import { ref } from 'vue'
import * as store from '@/db'
import { locale, setLocale, type Locale } from './useI18n'

export type SortMode = 'manual' | 'due' | 'priority'

/**
 * 是否运行在 Tauri WebView 内。
 * 窗口置顶是纯本地窗口能力，只要跑在桌面 WebView 里就可用（dev/prod 均可），
 * 与 API 客户端的 IS_DESKTOP（依赖 VITE_DESKTOP / 远程 API）判定标准不同，故单独判断。
 */
export const IS_TAURI =
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)

const showCompleted = ref(true)
const sortMode = ref<SortMode>('manual')
const alwaysOnTop = ref(false)
const language = ref<Locale>('zh')
const ready = ref(false)

/** 把置顶状态应用到原生窗口；非桌面端或权限未授予时静默跳过 */
async function applyAlwaysOnTop(value: boolean): Promise<void> {
  if (!IS_TAURI) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().setAlwaysOnTop(value)
  } catch {
    // Web 端、旧版 WebView 或缺少 window 权限时忽略，不影响其它设置
  }
}

async function load(): Promise<void> {
  showCompleted.value = await store.getSetting('showCompleted', true)
  sortMode.value = await store.getSetting<SortMode>('sortMode', 'manual')
  alwaysOnTop.value = await store.getSetting('alwaysOnTop', false)
  // 语言属于设备本地偏好，不进同步队列；缺省值沿用浏览器语言/localStorage 的首屏判断
  language.value = await store.getSetting<Locale>('language', locale.value)
  setLocale(language.value)
  ready.value = true
  // 原生窗口不会跨会话记住置顶状态，每次启动按本地偏好恢复
  await applyAlwaysOnTop(alwaysOnTop.value)
}

async function setShowCompleted(value: boolean): Promise<void> {
  showCompleted.value = value
  await store.setSetting('showCompleted', value)
}

async function setSortMode(value: SortMode): Promise<void> {
  sortMode.value = value
  await store.setSetting('sortMode', value)
}

async function setAlwaysOnTop(value: boolean): Promise<void> {
  alwaysOnTop.value = value
  await store.setSetting('alwaysOnTop', value)
  await applyAlwaysOnTop(value)
}

async function setLanguage(value: Locale): Promise<void> {
  language.value = value
  await store.setSetting('language', value)
  setLocale(value)
}

export function useSettings() {
  return {
    showCompleted,
    sortMode,
    alwaysOnTop,
    language,
    ready,
    load,
    setShowCompleted,
    setSortMode,
    setAlwaysOnTop,
    setLanguage,
  }
}

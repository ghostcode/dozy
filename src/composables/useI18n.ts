import { ref } from 'vue'
import { zh, en, errorCodeEn, messageEn, type MessageKey } from '@/i18n/messages'
import type { CategoryColor, Priority } from '@/db/types'

export type Locale = 'zh' | 'en'

const LANG_KEY = 'dozy-lang'

/**
 * 语言是设备本地偏好，不参与云同步。
 * localStorage 只用于首屏无闪烁（IndexedDB 的 settings 库是权威来源，load 时会再对齐），
 * 首次访问按浏览器语言判断。
 */
function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch {
    /* 存储不可用时走浏览器语言 */
  }
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export const locale = ref<Locale>(initialLocale())

function syncDocument(): void {
  if (typeof document === 'undefined') return
  const isZh = locale.value === 'zh'
  document.documentElement.lang = isZh ? 'zh-CN' : 'en'
  const desc = document.querySelector('meta[name="description"]')
  if (desc) {
    desc.setAttribute(
      'content',
      isZh
        ? 'Dozy — Do less. Do easy. 一个轻松、无负担的轻量 Todo 应用。'
        : 'Dozy — Do less. Do easy. A lightweight, no-pressure to-do app.',
    )
  }
}

syncDocument()

/** 模板里直接调用 t()：内部读取 locale.value，因此切换语言会触发组件重渲染 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let text: string = (locale.value === 'en' ? en : zh)[key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
  }
  return text
}

export function setLocale(next: Locale): void {
  locale.value = next === 'en' ? 'en' : 'zh'
  try {
    localStorage.setItem(LANG_KEY, locale.value)
  } catch {
    /* 存储不可用时本次会话仍生效 */
  }
  syncDocument()
}

export function priorityLabel(value: Priority): string {
  return t(`priority.${value}` as MessageKey)
}

export function priorityShortLabel(value: Priority): string {
  return t(`priorityShort.${value}` as MessageKey)
}

export function colorLabel(value: CategoryColor): string {
  return t(`color.${value}` as MessageKey)
}

/**
 * 底层/后端抛出的错误是中文，英文态在这里翻译：
 * 优先按 ApiFailure.code 精确匹配，再回退到消息全文映射，最后原样返回。
 */
export function localizeError(err: unknown): string {
  const message = err instanceof Error ? err.message : ''
  if (locale.value === 'zh') return message
  const code = (err as { code?: string } | null)?.code
  if (code && errorCodeEn[code]) return errorCodeEn[code]
  return messageEn[message] ?? message
}

export function useI18n() {
  return { t, locale, setLocale, localizeError, priorityLabel, priorityShortLabel, colorLabel }
}

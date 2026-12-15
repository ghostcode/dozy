/** 文案语言标记；utils 层不依赖 i18n composable，避免循环引用 */
export type TextLocale = 'zh' | 'en'

export function dateKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function shiftDateKey(key: string, days: number): string {
  const date = parseDateKey(key)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

export interface DueLabel {
  text: string
  tone: 'overdue' | 'today' | 'tomorrow' | 'normal'
}

export function formatDue(key: string | null, lang: TextLocale = 'zh'): DueLabel | null {
  if (!key) return null
  const today = dateKey()
  if (key === today) return { text: lang === 'zh' ? '今天' : 'Today', tone: 'today' }
  if (key === shiftDateKey(today, 1)) return { text: lang === 'zh' ? '明天' : 'Tomorrow', tone: 'tomorrow' }
  if (key < today) return { text: lang === 'zh' ? '已逾期' : 'Overdue', tone: 'overdue' }
  const date = parseDateKey(key)
  const text =
    lang === 'zh'
      ? `${date.getMonth() + 1}月${date.getDate()}日`
      : new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date)
  return { text, tone: 'normal' }
}

export function isSameWeek(key: string): boolean {
  const today = new Date()
  const target = parseDateKey(key)
  const start = new Date(today)
  start.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(start.getDate() + 7)
  return target >= start && target < end
}

export function greeting(lang: TextLocale = 'zh'): string {
  const hour = new Date().getHours()
  if (lang === 'en') {
    if (hour < 6) return 'Still up?'
    if (hour < 11) return 'Good morning'
    if (hour < 14) return 'Good midday'
    if (hour < 18) return 'Good afternoon'
    if (hour < 23) return 'Good evening'
    return 'Still up?'
  }
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  if (hour < 23) return '晚上好'
  return '夜深了'
}

export function todayText(lang: TextLocale = 'zh'): string {
  const date = new Date()
  if (lang === 'en') {
    const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()]
    const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date)
    return `${day} · ${week}`
  }
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()]
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${week}`
}

/** 相对时间，供冲突/恢复面板展示「多久前更新」 */
export function relativeTime(ts: number, lang: TextLocale = 'zh'): string {
  if (!ts) return '—'
  const diff = Date.now() - ts
  const zh = lang === 'zh'
  if (diff < 60000) return zh ? '刚刚' : 'just now'
  if (diff < 3600000) {
    const n = Math.floor(diff / 60000)
    return zh ? `${n} 分钟前` : `${n} min ago`
  }
  if (diff < 86400000) {
    const n = Math.floor(diff / 3600000)
    return zh ? `${n} 小时前` : `${n} hr ago`
  }
  const n = Math.floor(diff / 86400000)
  return zh ? `${n} 天前` : `${n} days ago`
}

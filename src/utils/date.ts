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

export function formatDue(key: string | null): DueLabel | null {
  if (!key) return null
  const today = dateKey()
  if (key === today) return { text: '今天', tone: 'today' }
  if (key === shiftDateKey(today, 1)) return { text: '明天', tone: 'tomorrow' }
  if (key < today) return { text: '已逾期', tone: 'overdue' }
  const date = parseDateKey(key)
  return { text: `${date.getMonth() + 1}月${date.getDate()}日`, tone: 'normal' }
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

export function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  if (hour < 23) return '晚上好'
  return '夜深了'
}

export function todayText(): string {
  const date = new Date()
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()]
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${week}`
}

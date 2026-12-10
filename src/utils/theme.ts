import type { CategoryColor, Priority } from '@/db/types'

export const categoryTheme: Record<
  CategoryColor,
  { dot: string; chip: string; bar: string; swatch: string }
> = {
  mint: {
    dot: 'bg-mint-500',
    chip: 'bg-mint-50 text-mint-600',
    bar: 'bg-mint-300',
    swatch: '#7FC9A8',
  },
  peach: {
    dot: 'bg-peach-500',
    chip: 'bg-peach-50 text-peach-600',
    bar: 'bg-peach-300',
    swatch: '#EE9E90',
  },
  butter: {
    dot: 'bg-butter-500',
    chip: 'bg-butter-50 text-butter-600',
    bar: 'bg-butter-300',
    swatch: '#E9C96F',
  },
  lilac: {
    dot: 'bg-lilac-500',
    chip: 'bg-lilac-50 text-lilac-600',
    bar: 'bg-lilac-300',
    swatch: '#BBA5DC',
  },
  sky: {
    dot: 'bg-sky-500',
    chip: 'bg-sky-50 text-sky-600',
    bar: 'bg-sky-300',
    swatch: '#90C1DA',
  },
}

export const categoryColors: CategoryColor[] = ['mint', 'peach', 'butter', 'lilac', 'sky']

export const priorityTheme: Record<Priority, { label: string; dot: string; chip: string }> = {
  none: { label: '无', dot: 'bg-transparent', chip: 'text-ink-faint' },
  low: { label: '低', dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-600' },
  medium: { label: '中', dot: 'bg-butter-500', chip: 'bg-butter-50 text-butter-600' },
  high: { label: '高', dot: 'bg-peach-500', chip: 'bg-peach-50 text-peach-600' },
}

export const priorityOrder: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
  none: 3,
}

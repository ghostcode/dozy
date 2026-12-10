<script setup lang="ts">
const paths = {
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  plus: ['M12 5v14', 'M5 12h14'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35'],
  settings: [
    'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
    'M12 2.5v2',
    'M12 19.5v2',
    'M4.3 7 6 8',
    'M18 16l1.7 1',
    'M4.3 17 6 16',
    'M18 8l1.7-1',
    'M2.5 12h2',
    'M19.5 12h2',
  ],
  calendar: ['M7 3v3', 'M17 3v3', 'M4 9h16', 'M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'],
  edit: ['M4 20h4l11-11a2.12 2.12 0 0 0-3-3L5 17v3Z', 'M14.5 6.5l3 3'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  sun: [
    'M12 4v2', 'M12 18v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4',
    'M4 12h2', 'M18 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4',
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  ],
  clock: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z', 'M12 8v4l3 2'],
  done: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z', 'm8.5 12 2.5 2.5 4.5-5'],
  layers: ['m12 3 9 5-9 5-9-5 9-5Z', 'm3 13 9 5 9-5', 'm3 17 9 5 9-5'],
  flag: ['M5 21V4', 'M5 5h11l-2 3 2 3H5'],
  download: ['M12 4v11', 'm7.5 10.5 4.5 4.5 4.5-4.5', 'M4 19h16'],
  upload: ['M12 16V5', 'm7.5 9.5 4.5-4.5 4.5 4.5', 'M4 19h16'],
  cloud: ['M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.6 1.5A3.5 3.5 0 0 1 17.5 18H7Z'],
  chevronDown: ['m6 9 6 6 6-6'],
  chevronRight: ['m9 6 6 6-6 6'],
  sparkle: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z'],
  tag: ['M20.6 13.4 13 21a2 2 0 0 1-2.8 0L3 13.8V4h9.8l7.8 7.8a1.1 1.1 0 0 1 0 1.6Z', 'M7.5 7.5h.01'],
  refresh: ['M20 11a8 8 0 1 0-2.3 6', 'M20 5v6h-6'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  circle: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z'],
} as const

export type IconName = keyof typeof paths

const props = withDefaults(
  defineProps<{ name: IconName; size?: number; strokeWidth?: number }>(),
  { size: 20, strokeWidth: 1.8 },
)
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="props.strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="shrink-0"
  >
    <path v-for="(d, i) in paths[props.name]" :key="i" :d="d" />
  </svg>
</template>

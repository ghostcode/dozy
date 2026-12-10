import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

/** 生产 API 地址：桌面端打包时注入，Web/PWA 构建保持同域 /api */
const DESKTOP_API_BASE = 'https://dozy.ghostcode521.workers.dev/api'

export default defineConfig(({ mode }) => {
  const desktop = mode === 'desktop'
  return {
    // 桌面端构建注入 API 地址与桌面标志；Web/PWA 构建不注入（保持同域）
    define: desktop
      ? {
          'import.meta.env.VITE_API_BASE': JSON.stringify(DESKTOP_API_BASE),
          'import.meta.env.VITE_DESKTOP': JSON.stringify('1'),
        }
      : {},
    plugins: [
      vue(),
      VitePWA({
        // 桌面端不需要 Service Worker：离线能力由本地 IndexedDB 提供，
        // 禁用后也避免 SW 干扰跨域 API 请求。
        disable: desktop,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
        manifest: {
          name: 'Dozy — Do less. Do easy.',
          short_name: 'Dozy',
          description: 'A little space for getting things done.',
          lang: 'zh-CN',
          theme_color: '#FDF8EF',
          background_color: '#FFFCF7',
          display: 'standalone',
          start_url: '/',
          icons: [
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
            {
              src: 'icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          navigateFallback: '/index.html',
          cleanupOutdatedCaches: true,
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: true,
      port: 5173,
      // 本地开发：/api 代理到 wrangler dev（8787），并注入 Origin 供后端 CSRF 校验
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: false,
          headers: { Origin: 'http://localhost:5173' },
        },
      },
    },
  }
})

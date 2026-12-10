import type { Env } from './types'
import { authenticate, error, isAllowedOrigin, json, originAllowed } from './http'
import { handleLogout, handleMe, handleSendCode, handleVerify } from './auth'
import { handleMigrate, handlePull, handlePullAll, handlePush } from './sync'

/**
 * CORS / CSRF 允许来源：
 * - 同源（Web 同域部署，生产默认路径）
 * - APP_URL 精确匹配（跨站客户端白名单，如 Tauri 桌面端）
 * - localhost / 127.0.0.1（本地 Vite 代理开发）
 * 不在白名单时不返回 Access-Control-Allow-Origin，浏览器会拒绝该跨站请求；
 * 绝不使用 `*`，它与 allow-credentials: true 是浏览器禁止的组合。
 */
function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin')
  // 白名单内的 Origin 精确回显；绝不使用 `*`，它与 allow-credentials: true 是浏览器禁止的组合。
  const allowOrigin = origin && isAllowedOrigin(origin, request, env) ? origin : null
  const headers: Record<string, string> = {
    'access-control-allow-credentials': 'true',
    // 桌面端用 Bearer Token 而非 Cookie，预检会带上 authorization 头
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
  if (allowOrigin) headers['access-control-allow-origin'] = allowOrigin
  return headers
}

function withCors(response: Response, headers: Record<string, string>): Response {
  const merged = new Headers(response.headers)
  for (const [key, value] of Object.entries(headers)) merged.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    // 静态资源与 SPA 页面交给 assets binding。
    // 生产由 run_worker_first=["/api/*"] 保证只有 API 请求进入 Worker；
    // 此分支作为防御性兜底（本地 dev 或配置变更时也能正常返回前端）。
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    const path = url.pathname.replace(/\/$/, '') || '/'
    const method = request.method

    try {
      let response: Response

      // ---- 认证（不需要会话）----
      if (path === '/api/auth/send-code' && method === 'POST') {
        response = await handleSendCode(request, env)
      } else if (path === '/api/auth/verify' && method === 'POST') {
        response = await handleVerify(request, env)
      } else if (path === '/api/auth/logout' && method === 'POST') {
        response = await handleLogout(request, env)
      } else if (path === '/api/auth/me' && method === 'GET') {
        response = await handleMe(request, env)
      } else {
        // ---- 以下均需会话授权 ----
        if (!originAllowed(request, env)) {
          response = error('请求来源不被允许', 403, 'BAD_ORIGIN')
        } else {
          const ctx = await authenticate(request, env)
          if (!ctx) {
            response = error('请先登录', 401, 'UNAUTHORIZED')
          } else if (path === '/api/sync/migrate' && method === 'POST') {
            response = await handleMigrate(request, env, ctx)
          } else if (path === '/api/todos' && method === 'GET') {
            response = await handlePullAll(env, ctx)
          } else if (path === '/api/sync/push' && method === 'POST') {
            response = await handlePush(request, env, ctx)
          } else if (path === '/api/sync/pull' && method === 'GET') {
            response = await handlePull(request, env, ctx)
          } else {
            response = error('接口不存在', 404, 'NOT_FOUND')
          }
        }
      }

      return withCors(response, cors)
    } catch (err) {
      console.error('[Dozy API]', err)
      return withCors(error(err instanceof Error ? err.message : '服务器内部错误', 500), cors)
    }
  },
}

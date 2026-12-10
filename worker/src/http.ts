import type { AuthContext, Env, User } from './types'
import { hmacVerify, sha256Hex } from './crypto'

export const SESSION_COOKIE = 'dozy_session'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 天
export type SameSite = 'Lax' | 'None'

/**
 * Tauri 2 的实际 Origin：
 * - Windows(WebView2) / Linux(WebKitGTK)：http://tauri.localhost
 * - macOS(WKWebView)：tauri://localhost
 * 二者与 https://<worker>.workers.dev 跨站，SameSite=Lax 的 Cookie 不会被携带。
 */
export const TAURI_ORIGINS = ['http://tauri.localhost', 'tauri://localhost']

/** 跨站客户端白名单：内置 Tauri Origin + APP_URL（支持逗号分隔多个）。 */
export function allowedClientOrigins(env: Env): string[] {
  const out = [...TAURI_ORIGINS]
  for (const raw of (env.APP_URL ?? '').split(',')) {
    const v = raw.trim().replace(/\/$/, '')
    if (v) out.push(v)
  }
  return out
}

/**
 * 请求来源是否允许：
 * - 同源（Web 同域部署，生产默认路径）
 * - 跨站客户端白名单（Tauri 桌面端 / APP_URL 配置的客户端）
 * - localhost / 127.0.0.1（本地 Vite 代理开发）
 * 不再对任意 *.workers.dev / *.pages.dev 放行 —— 那等于向所有人的 Worker 站点敞开。
 */
export function isAllowedOrigin(origin: string | null, request: Request, env: Env): boolean {
  if (!origin) return true // 非浏览器客户端（如 curl、Tauri 原生 HTTP 客户端）不受此限
  if (origin === new URL(request.url).origin) return true
  if (allowedClientOrigins(env).includes(origin)) return true
  // Tauri 自定义协议（macOS 的 tauri://localhost）在部分 WebView 上会发送 Origin: null。
  // 有意放行：Cookie 为 SameSite=Lax，跨站不会携带；桌面端改用 Bearer Token，CSRF 面可控。
  if (origin === 'null') return true
  try {
    const url = new URL(origin)
    return (
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      (url.protocol === 'http:' || url.protocol === 'https:')
    )
  } catch {
    return false
  }
}

/** 是否为跨站客户端（桌面端）：这些客户端改用 Bearer Token + SameSite=None Cookie。 */
export function isDesktopOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin')
  if (origin === 'null') return true // 自定义协议 WebView 的 null Origin 同样按跨站客户端处理
  if (!origin || origin === new URL(request.url).origin) return false
  return allowedClientOrigins(env).includes(origin)
}

export function originAllowed(request: Request, env: Env): boolean {
  return isAllowedOrigin(request.headers.get('origin'), request, env)
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  })
}

export function error(message: string, status = 400, code?: string): Response {
  return json({ error: message, ...(code ? { code } : {}) }, status)
}

export function secret(env: Env): string {
  return env.JWT_SECRET || 'dozy-local-dev-secret-change-me'
}

/** 会话 token 格式：<userId>.<randomToken>.<hmac>；服务端只存哈希，验证用 HMAC */
export function signSession(env: Env, userId: string, random: string): string {
  // 签名在 auth.ts 中异步生成，这里仅定义格式辅助
  return `${userId}.${random}`
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') ?? ''
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  }
  return out
}

/** 从请求解析并校验会话：Cookie 或 Authorization: Bearer 二选一，签名 + 服务端 session 表双重校验 */
export async function authenticate(request: Request, env: Env): Promise<AuthContext | null> {
  let token = parseCookies(request)[SESSION_COOKIE]
  if (!token) {
    const auth = request.headers.get('authorization') ?? ''
    if (auth.startsWith('Bearer ')) token = auth.slice(7).trim()
  }
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [userId, random, signature] = parts as [string, string, string]

  const valid = await hmacVerify(secret(env), `${userId}.${random}`, signature)
  if (!valid) return null

  const tokenHash = await sha256Hex(token)
  const row = await env.DB.prepare(
    'SELECT s.user_id AS userId, s.expires_at AS expiresAt, u.id, u.email, u.created_at AS createdAt FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
  )
    .bind(tokenHash)
    .first<{ userId: string; expiresAt: number; id: string; email: string; createdAt: number }>()

  if (!row || row.expiresAt < Date.now()) return null

  const user: User = { id: row.id, email: row.email, created_at: row.createdAt }
  return { user, sessionTokenHash: tokenHash }
}

export function sessionCookie(
  token: string,
  maxAge = SESSION_MAX_AGE,
  sameSite: SameSite = 'Lax',
): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=${sameSite}; Path=/; Max-Age=${maxAge}`
}

export function clearSessionCookie(sameSite: SameSite = 'Lax'): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=${sameSite}; Path=/; Max-Age=0`
}

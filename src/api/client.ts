/** 统一 API 客户端：Web 同域用会话 Cookie，Tauri 桌面端用 Bearer Token */

const BASE = import.meta.env.VITE_API_BASE ?? '/api'
const TOKEN_KEY = 'dozy_session_token'

/**
 * 桌面端检测：
 * - 生产桌面构建会注入 VITE_DESKTOP=1（首选，最可控）
 * - 兜底：API 指向远程域名且运行在 Tauri WebView 内（Tauri 2 注入 __TAURI_INTERNALS__，1 为 __TAURI__）
 * 注意：tauri dev 走 Vite 代理同域 /api，不能启用 Token 模式，否则反而破坏本地登录。
 */
const HAS_TAURI_GLOBAL =
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
export const IS_DESKTOP =
  import.meta.env.VITE_DESKTOP === '1' || (/^https?:\/\//.test(BASE) && HAS_TAURI_GLOBAL)

/** 保存登录返回的会话 token（仅桌面端；Web 端使用 HttpOnly Cookie，不暴露 token） */
export function setSessionToken(token: string): void {
  if (!IS_DESKTOP) return
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    /* 存储不可用时忽略，本次会话仍可用内存态 */
  }
}

export function clearSessionToken(): void {
  if (!IS_DESKTOP) return
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 忽略 */
  }
}

function bearerHeader(): Record<string, string> {
  if (!IS_DESKTOP) return {}
  try {
    const token = localStorage.getItem(TOKEN_KEY)
    return token ? { authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

export interface ApiFailure extends Error {
  code?: string
  status: number
}

function fail(message: string, status: number, code?: string): ApiFailure {
  const err = new Error(message) as ApiFailure
  err.status = status
  err.code = code
  return err
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      ...options,
      // Web 同域带 Cookie；桌面端跨站改用 Authorization 头，避免依赖第三方 Cookie
      credentials: IS_DESKTOP ? 'omit' : 'include',
      headers: {
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...bearerHeader(),
        ...options.headers,
      },
    })
  } catch {
    throw fail('无法连接服务器，请检查网络后重试', 0, 'NETWORK')
  }

  let data: unknown = null
  try {
    data = await response.json()
  } catch {
    /* 空响应 */
  }

  if (!response.ok) {
    const body = data as { error?: string; code?: string } | null
    throw fail(body?.error ?? `请求失败（${response.status}）`, response.status, body?.code)
  }
  return data as T
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
}

export function get<T>(path: string): Promise<T> {
  return api<T>(path, { method: 'GET' })
}

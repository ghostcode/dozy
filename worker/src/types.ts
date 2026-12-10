/** Workers Static Assets 绑定：env.ASSETS.fetch(request) 返回静态资源或 SPA fallback */
export interface AssetsFetcher {
  fetch(input: Request | URL | string): Promise<Response>
}

export interface Env {
  DB: D1Database
  ASSETS: AssetsFetcher
  JWT_SECRET?: string
  RESEND_API_KEY?: string
  MAIL_FROM?: string
  APP_URL?: string
  /** 开发环境设为 '1'：验证码打印到 Worker 控制台，并在响应中回显（仅用于本地验证） */
  DEV_MODE?: string
}

export interface User {
  id: string
  email: string
  created_at: number
}

/** 服务端认证后的上下文：以会话授权，绝不信任客户端传来的 guest_id */
export interface AuthContext {
  user: User
  sessionTokenHash: string
}

export interface ApiError {
  error: string
  code?: string
}

// ---- 迁移 / 同步 payload（与前端 src/db/types.ts 对齐）----

export interface TodoPayload {
  id: string
  title: string
  notes: string
  completed: boolean
  categoryId: string | null
  priority: string
  dueDate: string | null
  createdAt: number
  updatedAt: number
  completedAt: number | null
  order: number
  deletedAt: number | null
  version: number
}

export interface CategoryPayload {
  id: string
  name: string
  color: string
  order: number
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  version: number
}

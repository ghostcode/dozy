import { get, post } from './client'

export interface RemoteUser {
  id: string
  email: string
  createdAt: number
}

export function sendCode(email: string): Promise<{ ok: boolean; expiresIn: number; devCode?: string }> {
  return post('/auth/send-code', { email })
}

/** 桌面端（跨站客户端）会额外返回 token，由客户端保存后以 Authorization: Bearer 携带 */
export function verifyCode(
  email: string,
  code: string,
): Promise<{ user: RemoteUser; token?: string }> {
  return post('/auth/verify', { email, code })
}

export function fetchMe(): Promise<{ user: RemoteUser }> {
  return get('/auth/me')
}

export function logout(): Promise<{ ok: boolean }> {
  return post('/auth/logout')
}

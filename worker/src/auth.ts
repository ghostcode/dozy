import type { Env } from './types'
import { generateCode, hmacHex, randomToken, sha256Hex, timingSafeEqual } from './crypto'
import {
  authenticate,
  clearSessionCookie,
  error,
  isDesktopOrigin,
  json,
  originAllowed,
  secret,
  SESSION_MAX_AGE,
  sessionCookie,
} from './http'

const CODE_TTL = 5 * 60 * 1000 // 5 分钟
const RESEND_COOLDOWN = 60 * 1000 // 同邮箱 60 秒重发
const MAX_ATTEMPTS = 5

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254
}

/**
 * 发送验证码。
 * - 本地开发（DEV_MODE=1 且无 Key）：打印到 Worker 控制台。
 * - 生产：走 Resend REST API。from 默认用官方测试地址 onboarding@resend.dev，
 *   正式开放注册前必须通过 MAIL_FROM 换成「已在 Resend 验证过的自有域名」，
 *   否则 Resend 只允许发给账号注册邮箱。
 */
async function deliverCode(env: Env, email: string, code: string): Promise<void> {
  if (env.DEV_MODE === '1' && !env.RESEND_API_KEY) {
    console.log(`[Dozy DEV] 验证码 ${code} -> ${email}`)
    return
  }

  const from = env.MAIL_FROM || 'Dozy <onboarding@resend.dev>'
  let res: Response
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: '你的 Dozy 登录验证码',
        text: `你的验证码是 ${code}，5 分钟内有效。如果不是你本人操作，请忽略这封邮件。`,
      }),
    })
  } catch (err) {
    throw new Error(`无法连接邮件服务：${err instanceof Error ? err.message : '未知错误'}`)
  }

  if (!res.ok) {
    // 详细原因只写进日志（wrangler tail 可查），不暴露给客户端
    const detail = await res.text().catch(() => '')
    console.error(`[Dozy MAIL] Resend ${res.status}: ${detail.slice(0, 500)}`)
    throw new Error('验证码邮件发送失败，请稍后重试或联系管理员')
  }
}

export async function handleSendCode(request: Request, env: Env): Promise<Response> {
  // 生产未配置邮件服务时明确拒绝，避免「返回成功但永远收不到验证码」的静默陷阱
  if (!env.RESEND_API_KEY && env.DEV_MODE !== '1') {
    return error('邮件服务尚未配置，暂时无法登录', 503, 'MAIL_NOT_CONFIGURED')
  }

  let body: { email?: string }
  try {
    body = await request.json()
  } catch {
    return error('请求格式不正确')
  }
  const email = (body.email ?? '').trim().toLowerCase()
  if (!validEmail(email)) return error('请输入有效的邮箱地址')

  const now = Date.now()
  const existing = await env.DB.prepare('SELECT created_at AS createdAt FROM email_codes WHERE email = ?')
    .bind(email)
    .first<{ createdAt: number }>()

  if (existing && now - existing.createdAt < RESEND_COOLDOWN) {
    const wait = Math.ceil((RESEND_COOLDOWN - (now - existing.createdAt)) / 1000)
    return error(`请 ${wait} 秒后再试`, 429, 'TOO_SOON')
  }

  const code = generateCode()
  const codeHash = await hmacHex(secret(env), `${email}:${code}`)
  await env.DB.prepare(
    'INSERT INTO email_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, created_at = excluded.created_at',
  )
    .bind(email, codeHash, now + CODE_TTL, now)
    .run()

  try {
    await deliverCode(env, email, code)
  } catch (err) {
    // 邮件没发出去就撤销刚写的验证码，避免用户被 60 秒重发限流卡住
    await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run()
    return error(err instanceof Error ? err.message : '验证码邮件发送失败', 502, 'MAIL_FAILED')
  }

  const response: Record<string, unknown> = { ok: true, expiresIn: CODE_TTL / 1000 }
  // 开发模式回显验证码，便于本地端到端验证；生产环境绝不回显
  if (env.DEV_MODE === '1' && !env.RESEND_API_KEY) response.devCode = code
  return json(response)
}

export async function handleVerify(request: Request, env: Env): Promise<Response> {
  if (!originAllowed(request, env)) return error('请求来源不被允许', 403, 'BAD_ORIGIN')

  let body: { email?: string; code?: string }
  try {
    body = await request.json()
  } catch {
    return error('请求格式不正确')
  }
  const email = (body.email ?? '').trim().toLowerCase()
  const code = (body.code ?? '').trim()
  if (!validEmail(email) || !/^\d{6}$/.test(code)) return error('邮箱或验证码格式不正确')

  const row = await env.DB.prepare(
    'SELECT code_hash AS codeHash, expires_at AS expiresAt, attempts FROM email_codes WHERE email = ?',
  )
    .bind(email)
    .first<{ codeHash: string; expiresAt: number; attempts: number }>()

  if (!row || row.expiresAt < Date.now()) return error('验证码已过期，请重新发送', 400, 'CODE_EXPIRED')
  if (row.attempts >= MAX_ATTEMPTS) return error('尝试次数过多，请重新发送验证码', 429, 'TOO_MANY_ATTEMPTS')

  const expected = await hmacHex(secret(env), `${email}:${code}`)
  if (!timingSafeEqual(expected, row.codeHash)) {
    await env.DB.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run()
    return error('验证码不正确', 400, 'BAD_CODE')
  }

  // 验证成功，立即作废验证码（防重放）
  await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run()

  // 找已有账号或创建
  let user = await env.DB.prepare('SELECT id, email, created_at AS createdAt FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; email: string; createdAt: number }>()

  if (!user) {
    const id = crypto.randomUUID()
    await env.DB.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)')
      .bind(id, email, Date.now())
      .run()
    user = { id, email, createdAt: Date.now() }
  } else {
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(Date.now(), user.id).run()
  }

  // 签发会话 token：<userId>.<random>.<hmac>，服务端只存哈希
  const random = randomToken()
  const signature = await hmacHex(secret(env), `${user.id}.${random}`)
  const token = `${user.id}.${random}.${signature}`
  const tokenHash = await sha256Hex(token)
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  )
    .bind(tokenHash, user.id, Date.now(), Date.now() + SESSION_MAX_AGE * 1000)
    .run()

  // 桌面端 / 跨站客户端：第三方 Cookie 不可靠，额外把 token 交给客户端保存（Authorization: Bearer），
  // 同时把 Cookie 改为 SameSite=None 作为双保险。Web 同源仍走 HttpOnly + SameSite=Lax，不暴露 token。
  const desktop = isDesktopOrigin(request, env)
  const responseBody: Record<string, unknown> = {
    user: { id: user.id, email: user.email, createdAt: user.createdAt },
  }
  if (desktop) responseBody.token = token
  return json(responseBody, 200, {
    'set-cookie': sessionCookie(token, SESSION_MAX_AGE, desktop ? 'None' : 'Lax'),
  })
}

export async function handleLogout(request: Request, env: Env): Promise<Response> {
  const ctx = await authenticate(request, env)
  if (ctx) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(ctx.sessionTokenHash).run()
  }
  return json({ ok: true }, 200, {
    'set-cookie': clearSessionCookie(isDesktopOrigin(request, env) ? 'None' : 'Lax'),
  })
}

export async function handleMe(request: Request, env: Env): Promise<Response> {
  const ctx = await authenticate(request, env)
  if (!ctx) return error('未登录', 401, 'UNAUTHORIZED')
  return json({
    user: {
      id: ctx.user.id,
      email: ctx.user.email,
      createdAt: ctx.user.created_at,
    },
  })
}

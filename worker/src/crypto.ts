/** Web Crypto 工具：无第三方依赖，适配 Cloudflare Workers */

const enc = new TextEncoder()

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value))
  return toHex(new Uint8Array(digest))
}

export async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await hmacKey(secret)
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(value))
  return toHex(new Uint8Array(sig))
}

export async function hmacVerify(secret: string, value: string, signatureHex: string): Promise<boolean> {
  const key = await hmacKey(secret)
  try {
    return await crypto.subtle.verify('HMAC', key, fromHex(signatureHex), enc.encode(value))
  } catch {
    return false
  }
}

/** 生成 6 位数字验证码 */
export function generateCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]!
  return String(n % 1_000_000).padStart(6, '0')
}

/** 生成随机 token（URL-safe），用于会话凭证 */
export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes))
  return toHex(buf)
}

/** 常量时间比较，避免时序泄露 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

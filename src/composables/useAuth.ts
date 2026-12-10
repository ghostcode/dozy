import { ref } from 'vue'
import { fetchMe, logout, sendCode, verifyCode, type RemoteUser } from '@/api/auth'
import { clearSessionToken, setSessionToken } from '@/api/client'
import { setMetadata } from '@/db'

const user = ref<RemoteUser | null>(null)
const checking = ref(true)
const pendingEmail = ref('')

async function init(): Promise<void> {
  checking.value = true
  try {
    const res = await fetchMe()
    user.value = res.user
    await setMetadata('account_user_id', res.user.id)
  } catch {
    user.value = null
    await setMetadata('account_user_id', '')
  } finally {
    checking.value = false
  }
}

const isLoggedIn = () => user.value !== null

/** 首次获取验证码；开发模式返回 devCode 供本地验证 */
async function requestCode(email: string): Promise<string | undefined> {
  const res = await sendCode(email)
  pendingEmail.value = email.trim().toLowerCase()
  return res.devCode
}

async function signIn(code: string): Promise<RemoteUser> {
  const res = await verifyCode(pendingEmail.value, code)
  // 桌面端把会话 token 存到 localStorage；Web 端只用 HttpOnly Cookie
  if (res.token) setSessionToken(res.token)
  user.value = res.user
  await setMetadata('account_user_id', res.user.id)
  return res.user
}

async function signOut(): Promise<void> {
  try {
    await logout()
  } finally {
    clearSessionToken()
    user.value = null
    await setMetadata('account_user_id', '')
  }
}

/** 账号切换保护：退出时清理本地同步游标，避免误用上一个账号的数据 */
export async function resetSyncState(): Promise<void> {
  await setMetadata('sync_cursor', '0')
}

export function useAuth() {
  return { user, checking, isLoggedIn, init, requestCode, signIn, signOut, resetSyncState }
}

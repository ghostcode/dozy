<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { useAuth } from '@/composables/useAuth'
import { useSync } from '@/composables/useSync'
import { useI18n } from '@/composables/useI18n'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'signed-in'): void }>()

const { requestCode, signIn } = useAuth()
const { migrateAndSync, syncing } = useSync()
const { t, localizeError } = useI18n()

const step = ref<'email' | 'code'>('email')
const email = ref('')
const code = ref('')
const devCode = ref('')
const busy = ref(false)
const errorMsg = ref('')

function reset(): void {
  step.value = 'email'
  code.value = ''
  devCode.value = ''
  errorMsg.value = ''
}

function close(): void {
  if (busy.value) return
  reset()
  emit('close')
}

async function submitEmail(): Promise<void> {
  const value = email.value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    errorMsg.value = t('auth.invalidEmail')
    return
  }
  busy.value = true
  errorMsg.value = ''
  try {
    const dev = await requestCode(value)
    if (dev) devCode.value = dev
    step.value = 'code'
  } catch (err) {
    errorMsg.value = localizeError(err) || t('auth.sendFail')
  } finally {
    busy.value = false
  }
}

async function submitCode(): Promise<void> {
  if (!/^\d{6}$/.test(code.value)) {
    errorMsg.value = t('auth.invalidCode')
    return
  }
  busy.value = true
  errorMsg.value = ''
  try {
    await signIn(code.value)
    // 登录成功后把本地游客数据迁移到云端
    try {
      await migrateAndSync()
    } catch {
      // 迁移失败不阻断登录，本地数据仍完整保留，可在设置里重试
    }
    emit('signed-in')
    emit('close')
    reset()
  } catch (err) {
    errorMsg.value = localizeError(err) || t('auth.verifyFail')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="props.visible"
      class="fixed inset-0 z-[60] flex items-end justify-center bg-ink/25 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="close"
    >
      <div class="w-full max-w-sm rounded-t-3xl border border-cream-200 bg-cream-50 p-6 shadow-lift sm:rounded-3xl">
        <div class="mb-6 flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-mint-50 text-mint-600">
              <AppIcon name="cloud" :size="19" />
            </span>
            <div class="min-w-0">
              <h2 class="truncate text-base font-semibold text-ink">{{ t('auth.title') }}</h2>
              <p class="mt-0.5 truncate text-[11px] text-ink-faint">{{ t('auth.subtitle') }}</p>
            </div>
          </div>
          <button class="icon-btn shrink-0" :aria-label="t('common.close')" @click="close">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <template v-if="step === 'email'">
          <label class="mb-2 block text-xs font-medium text-ink-soft" for="auth-email">{{ t('auth.emailLabel') }}</label>
          <input
            id="auth-email"
            v-model="email"
            class="field"
            type="email"
            autocomplete="email"
            placeholder="you@example.com"
            :disabled="busy"
            @keydown.enter.prevent="submitEmail"
          />
          <button
            class="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-mint-500 py-2.5 text-sm font-medium text-white transition hover:bg-mint-600 disabled:opacity-50"
            :disabled="busy"
            @click="submitEmail"
          >
            {{ busy ? t('auth.sending') : t('auth.sendCode') }}
          </button>
        </template>

        <template v-else>
          <p class="mb-3 text-xs text-ink-soft">{{ t('auth.codeSent') }} <span class="font-medium text-ink">{{ email }}</span></p>
          <input
            v-model="code"
            class="field text-center text-lg tracking-[0.4em]"
            type="text"
            inputmode="numeric"
            maxlength="6"
            autocomplete="one-time-code"
            placeholder="······"
            :disabled="busy"
            autofocus
            @keydown.enter.prevent="submitCode"
          />
          <div v-if="devCode" class="mt-2 rounded-lg bg-butter-50 px-3 py-2 text-center text-xs text-ink-soft">
            {{ t('auth.devCode') }}<span class="font-semibold text-ink">{{ devCode }}</span>
          </div>
          <button
            class="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-mint-500 py-2.5 text-sm font-medium text-white transition hover:bg-mint-600 disabled:opacity-50"
            :disabled="busy || syncing"
            @click="submitCode"
          >
            {{ syncing ? t('auth.migrating') : busy ? t('auth.verifying') : t('auth.signIn') }}
          </button>
          <button class="mt-3 w-full text-center text-xs text-ink-faint hover:text-ink-soft" @click="step = 'email'; errorMsg = ''">
            {{ t('auth.back') }}
          </button>
        </template>

        <p v-if="errorMsg" class="mt-3 rounded-xl bg-peach-50 px-3 py-2 text-center text-xs text-peach-600">
          {{ errorMsg }}
        </p>
        <p class="mt-4 text-center text-[11px] leading-4 text-ink-faint">
          {{ t('auth.noPassword') }}
        </p>
      </div>
    </div>
  </Transition>
</template>

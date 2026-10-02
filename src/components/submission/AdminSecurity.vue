<script setup lang="ts">
import { ref } from 'vue'
import { useMissions } from '../../composables/useMissions'
const { mfa } = useMissions()
const opened = ref(false),
  enabled = ref(false),
  busy = ref(false),
  error = ref(''),
  code = ref('')
const enrollment = ref<{ id: string; qr: string; secret: string }>()
const summary = ref<{ allowed: number; unavailable: number; retentionEnabled: boolean }>()
async function toggle() {
  opened.value = !opened.value
  enrollment.value = undefined
  code.value = ''
  error.value = ''
  if (!opened.value || !mfa) return
  busy.value = true
  try {
    const result = await Promise.all([mfa.status(), mfa.summary()])
    enabled.value = result[0]
    summary.value = result[1]
  } catch {
    error.value = '인증 상태를 확인하지 못했어요.'
  } finally {
    busy.value = false
  }
}
async function enroll() {
  if (!mfa || busy.value) return
  busy.value = true
  error.value = ''
  try {
    enrollment.value = await mfa.enroll()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '등록하지 못했어요.'
  } finally {
    busy.value = false
  }
}
async function verify() {
  if (!mfa || !enrollment.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await mfa.verify(enrollment.value.id, code.value)
    enabled.value = true
    enrollment.value = undefined
    code.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '인증하지 못했어요.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div v-if="mfa" class="security-settings">
    <button class="text-button" :aria-expanded="opened" :disabled="busy" @click="toggle">
      관리자 보안 설정
    </button>
    <div v-if="opened">
      <p v-if="summary">
        최근 24시간 사진 접근 허용 {{ summary.allowed }}회 · 찾을 수 없는 사진 요청
        {{ summary.unavailable }}회
      </p>
      <p v-if="enabled">2단계 인증을 사용 중이에요. 다음 로그인부터 인증 앱 코드가 필요해요.</p>
      <template v-else>
        <p>
          인증 앱을 등록하면 비밀번호와 6자리 코드로 로그인할 수 있어요. 휴대폰을 잃어버린 경우
          프로젝트 운영자에게 계정 복구를 요청해 주세요.
        </p>
        <button v-if="!enrollment" class="button secondary" :disabled="busy" @click="enroll">
          인증 앱 등록
        </button>
        <form v-else @submit.prevent="verify">
          <img
            :src="'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(enrollment.qr)"
            alt="인증 앱 등록 QR 코드"
            width="180"
            height="180"
          />
          <details>
            <summary>직접 입력할 등록 키</summary>
            <code>{{ enrollment.secret }}</code>
          </details>
          <label for="enroll-code">인증 앱의 6자리 코드</label>
          <input
            id="enroll-code"
            v-model="code"
            required
            pattern="[0-9]{6}"
            maxlength="6"
            inputmode="numeric"
            autocomplete="one-time-code"
            :disabled="busy"
          />
          <button class="button primary" :disabled="busy">등록 확인</button>
        </form>
      </template>
      <p class="field-error" role="alert">{{ error }}</p>
    </div>
  </div>
</template>
<style scoped>
.security-settings {
  margin-top: 14px;
  font-size: 13px;
  line-height: 1.8;
}
form {
  display: grid;
  gap: 12px;
  max-width: 320px;
}
input {
  min-height: 44px;
  font: inherit;
}
code {
  overflow-wrap: anywhere;
}
</style>

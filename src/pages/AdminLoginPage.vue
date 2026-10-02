<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useMissions } from '../composables/useMissions'
import { DEMO_ADMIN } from '../domain/admin'
const demoAccount =
  import.meta.env.VITE_REPOSITORY === 'firebase' || import.meta.env.VITE_REPOSITORY === 'supabase'
    ? undefined
    : DEMO_ADMIN
const { loginAdmin } = useMissions()
const router = useRouter()
const supportsMfa = import.meta.env.VITE_REPOSITORY === 'supabase'
const username = ref(''),
  code = ref(''),
  password = ref(''),
  error = ref(''),
  busy = ref(false)
async function login() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await loginAdmin(username.value.trim(), password.value, code.value)
    code.value = ''
    password.value = ''
    await router.replace('/admin')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '로그인하지 못했어요.'
    password.value = ''
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="admin-login">
    <span class="eyebrow">ADMIN</span>
    <h1>관리자 로그인</h1>
    <p>제출된 사진을 확인하고 미션을 승인해 주세요.</p>
    <form @submit.prevent="login">
      <label for="admin-id">아이디</label>
      <input
        id="admin-id"
        v-model="username"
        autocomplete="username"
        required
        maxlength="40"
        :disabled="busy"
      />
      <label for="admin-password">비밀번호</label>
      <input
        id="admin-password"
        v-model="password"
        type="password"
        autocomplete="current-password"
        required
        maxlength="128"
        :disabled="busy"
      />
      <template v-if="supportsMfa">
        <label for="admin-code">인증 앱 코드 (2단계 인증을 등록한 경우)</label>
        <input
          id="admin-code"
          v-model="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          :disabled="busy"
        />
      </template>
      <p class="field-error" role="alert">{{ error }}</p>
      <button class="button primary" :disabled="busy">{{ busy ? '로그인 중…' : '로그인' }}</button>
    </form>
    <details v-if="demoAccount" class="demo-account">
      <summary>시연 계정 안내</summary>
      <p>
        아이디
        <b>{{ demoAccount.username }}</b>
        · 비밀번호
        <b>{{ demoAccount.password }}</b>
      </p>
      <p>로컬·시연 환경에서만 사용하는 계정입니다.</p>
    </details>
    <RouterLink to="/" class="back-link">전체 조 현황으로 돌아가기</RouterLink>
  </section>
</template>
<style scoped>
.admin-login {
  max-width: 440px;
  margin: 54px auto;
}
h1 {
  font-size: 30px;
  margin: 12px 0;
}
.admin-login > p,
.demo-account p {
  color: #626b55;
  font-size: 13px;
  line-height: 1.8;
}
form {
  display: grid;
  gap: 10px;
  margin-top: 28px;
}
label {
  font-size: 14px;
  font-weight: 600;
}
input {
  font: inherit;
  font-size: 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  min-height: 48px;
  padding: 12px;
  background: #fffefa;
  width: 100%;
  margin-bottom: 10px;
}
.demo-account {
  font-size: 13px;
  margin-top: 22px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
summary {
  cursor: pointer;
  min-height: 36px;
}
.back-link {
  margin-top: 24px;
}
@media (max-width: 520px) {
  .admin-login {
    margin-top: 32px;
  }
}
</style>

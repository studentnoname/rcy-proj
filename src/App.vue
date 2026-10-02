<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { repositoryMode } from './repositories'
import { useRoute } from 'vue-router'
import { useMissions } from './composables/useMissions'
import AppIcon from './components/AppIcon.vue'
import { cleanSubmissionDrafts } from './services/submissionDraft'
const { loading, error, notice, syncError, load, dismissNotice, refreshPublic } = useMissions()
const route = useRoute()
const guide = ref<HTMLDialogElement>()
function skipToContent() {
  document.getElementById('main-content')?.focus()
}
let refreshTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  load()
  if (repositoryMode === 'supabase')
    void cleanSubmissionDrafts().catch(() => {
      // The submission page reports a recoverable storage error before sending.
    })
  if (repositoryMode !== 'mock')
    refreshTimer = setInterval(
      () => {
        if (
          document.visibilityState === 'visible' &&
          navigator.onLine &&
          !route.path.startsWith('/admin') &&
          !route.path.startsWith('/submit')
        )
          refreshPublic()
      },
      13_000 + Math.random() * 4_000,
    )
})
onBeforeUnmount(() => clearInterval(refreshTimer))
watch(
  () => route.fullPath,
  async () => {
    guide.value?.close()
    await nextTick()
    document.getElementById('main-content')?.focus({ preventScroll: true })
  },
)
</script>
<template>
  <a href="#main-content" class="skip-link" @click.prevent="skipToContent">본문으로 바로가기</a>
  <header class="site-header">
    <div class="header-inner">
      <RouterLink to="/" class="brand" aria-label="RCY 친바조 미션 홈">
        <span class="brand-symbol">✳</span>
        <span class="brand-name">
          RCY
          <span>친바조 미션</span>
        </span>
      </RouterLink>
      <nav aria-label="주 메뉴">
        <RouterLink
          to="/"
          class="nav-link"
          :class="{ active: route.path === '/' || route.path.startsWith('/teams') }"
        >
          전체 조 현황
        </RouterLink>
        <button class="nav-link guide-nav" @click="guide?.showModal()">미션 안내</button>
        <RouterLink to="/admin" class="admin-nav" :class="{ active: route.path === '/admin' }">
          <AppIcon name="shield" :size="15" />
          <span>관리자</span>
        </RouterLink>
      </nav>
    </div>
  </header>
  <div v-if="repositoryMode === 'mock' || repositoryMode === 'local'" class="demo-bar">
    <span class="demo-label">{{ repositoryMode === 'local' ? 'LOCAL' : 'DEMO' }}</span>
    <p>
      {{
        repositoryMode === 'local'
          ? '로컬 시연 · 사진을 제출하면 관리자 승인 후 점수가 반영돼요.'
          : '체험용 데이터 · 새로고침하면 기록이 초기화돼요.'
      }}
    </p>
  </div>
  <div v-if="notice" class="notice" role="status">
    <AppIcon name="cleared" :size="20" />
    <span>{{ notice }}</span>
    <button class="icon-button" aria-label="알림 닫기" @click="dismissNotice">
      <AppIcon name="close" :size="18" />
    </button>
  </div>
  <main id="main-content" class="page-container" tabindex="-1">
    <p v-if="syncError" class="error-banner" role="status">
      {{ syncError }}
      <button class="text-button" @click="refreshPublic">다시 확인</button>
    </p>
    <div v-if="loading" class="loading-state" role="status">
      <span class="loading-flower">✳</span>
      <p>우리의 활동 기록을 불러오고 있어요…</p>
    </div>
    <div v-else-if="error" class="empty-state" role="alert">
      <AppIcon name="info" :size="30" />
      <h1>기록을 불러오지 못했어요</h1>
      <p>{{ error }}</p>
      <button class="button primary" @click="load">다시 시도</button>
    </div>
    <RouterView v-else :key="route.fullPath" />
  </main>
  <footer class="site-footer">
    <div>
      <RouterLink to="/" class="footer-brand">
        <span>✳</span>
        RCY 친바조 미션
      </RouterLink>
      <p class="footer-contact">
        <span>문의사항</span>
        <a href="mailto:alwaysbesideu@outlook.kr">alwaysbesideu@outlook.kr</a>
      </p>
    </div>
    <button class="footer-guide" @click="guide?.showModal()">
      미션 참여 방법
      <AppIcon name="diagonal" :size="14" />
    </button>
  </footer>
  <dialog ref="guide" class="guide-dialog" aria-labelledby="guide-title">
    <div class="dialog-heading">
      <span class="eyebrow">HOW TO JOIN</span>
      <button class="icon-button" aria-label="미션 안내 닫기" @click="guide?.close()">
        <AppIcon name="close" />
      </button>
    </div>
    <h2 id="guide-title">함께하는 미션, 이렇게 시작해요.</h2>
    <ol>
      <li>
        <b>우리 조 선택</b>
        <p>전체 조 현황에서 우리 조를 찾아 미션을 둘러봐요.</p>
      </li>
      <li>
        <b>활동하고 인증하기</b>
        <p>로그인 없이 우리 조를 선택하고 인증 사진을 제출해요. 설명은 선택이에요.</p>
      </li>
      <li>
        <b>승인 후 점수 확인</b>
        <p>
          점수와 반복 참여 여부는 미션별 안내에서 확인해 주세요. 대기·반려 인증에는 점수가 지급되지
          않아요.
        </p>
      </li>
    </ol>
    <p class="dialog-note">
      조별 일일 제한은 한국 시간의 제출일을 기준으로 해요. 승인 대기 중인 인증도 참여 건수에
      포함하며, 반려되면 다시 제출할 수 있어요.
    </p>
    <button class="button primary" @click="guide?.close()">
      확인했어요
      <AppIcon name="check" :size="17" />
    </button>
  </dialog>
</template>

<style scoped>
.site-footer {
  flex-wrap: wrap;
  row-gap: 8px;
}
.footer-contact {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 8px;
  font-size: 12px;
}
.footer-contact a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>

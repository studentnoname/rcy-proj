<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { Submission } from '../domain/submission'
import type { ReviewCursor } from '../repositories/MissionRepository'
import { useMissions } from '../composables/useMissions'
import { calculateNextAwardPoint } from '../services/scoringService'
import { getMissionProgress } from '../services/progressService'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import SubmissionCard from '../components/submission/SubmissionCard.vue'
import AdminSecurity from '../components/submission/AdminSecurity.vue'
const {
  teams,
  missions,
  submissions,
  reviewSubmission,
  checkAdmin,
  logoutAdmin,
  getReviewPage,
  getProofUrl,
  refreshPublic,
  releaseProofs,
  touchAdmin,
} = useMissions()
const router = useRouter()
const privateSubmissions = ref<Submission[]>([])
const loadingReviews = ref(true)
const pageError = ref('')
const nextCursor = ref<ReviewCursor | null>(null)
const reviewTotal = ref(0)
let queryVersion = 0
let alive = true
let sessionTimer: ReturnType<typeof setInterval> | undefined
let lastTouch = 0
function clearPhotos() {
  releaseProofs()
  for (const item of privateSubmissions.value) item.proofUrl = undefined
}
async function lockAdmin() {
  clearPhotos()
  privateSubmissions.value = []
  try {
    await logoutAdmin()
  } catch {
    /* Local photos are cleared even when offline. */
  }
  if (alive) await router.replace('/admin/login')
}
async function activity(event: Event) {
  if (!event.isTrusted || Date.now() - lastTouch < 60_000) return
  lastTouch = Date.now()
  try {
    if (!(await touchAdmin())) await lockAdmin()
  } catch {
    await lockAdmin()
  }
}
async function loadReviews() {
  clearPhotos()
  const version = ++queryVersion
  pageError.value = ''
  try {
    if (!(await checkAdmin())) {
      privateSubmissions.value = []
      await router.replace('/admin/login')
      return
    }
    await refreshPublic()
    const next = await getReviewPage({
      teamId: teamFilter.value === 'all' ? undefined : teamFilter.value,
      limit: Math.min(limit.value, 50),
    })
    if (alive && version === queryVersion) {
      privateSubmissions.value = next.items
      nextCursor.value = next.next
      reviewTotal.value = next.total
      expandedId.value = null
    }
  } catch (cause) {
    if (alive && version === queryVersion) {
      privateSubmissions.value = []
      pageError.value = cause instanceof Error ? cause.message : '인증을 불러오지 못했어요.'
    }
  } finally {
    loadingReviews.value = false
  }
}
async function logout() {
  clearPhotos()
  privateSubmissions.value = []
  try {
    await logoutAdmin()
    await router.replace('/admin/login')
  } catch {
    pageError.value = '로그아웃하지 못했어요. 연결을 확인하고 다시 시도해 주세요.'
  }
}
onMounted(() => {
  loadReviews()
  document.addEventListener('pointerdown', activity)
  document.addEventListener('keydown', activity)
  sessionTimer = setInterval(async () => {
    try {
      if (!(await checkAdmin())) {
        await lockAdmin()
      }
    } catch {
      await lockAdmin()
    }
  }, 30_000)
})
onBeforeUnmount(() => {
  alive = false
  clearPhotos()
  document.removeEventListener('pointerdown', activity)
  document.removeEventListener('keydown', activity)
  privateSubmissions.value = []
  clearInterval(sessionTimer)
})
const teamFilter = ref('all')
const pending = computed(() =>
  privateSubmissions.value
    .filter((s) => s.status === 'pending')
    .slice()
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)),
)
const cards = computed(() =>
  pending.value
    .filter((s) => teamFilter.value === 'all' || s.teamId === teamFilter.value)
    .flatMap((submission) => {
      const mission = missions.value.find((m) => m.id === submission.missionId)
      if (!mission) return []
      return [
        {
          submission,
          mission,
          teamName: teams.value.find((t) => t.id === submission.teamId)?.name ?? '알 수 없는 조',
          expectedPoint: calculateNextAwardPoint(mission, submission.teamId, submissions.value),
          repeated:
            getMissionProgress(submission.teamId, mission.id, submissions.value).completionCount >
            0,
        },
      ]
    }),
)
const busy = ref(false)
const error = ref('')
const expandedId = ref<string | null>(null)
const pageSize = 6
const limit = ref(pageSize)
const reviewSection = ref<HTMLElement>()
const displayed = computed(() => cards.value.slice(0, limit.value))
watch(teamFilter, () => {
  expandedId.value = null
  error.value = ''
  limit.value = pageSize
  void loadReviews()
})
async function toggle(id: string) {
  if (busy.value) return
  clearPhotos()
  expandedId.value = expandedId.value === id ? null : id
  error.value = ''
  if (expandedId.value === id) {
    const item = privateSubmissions.value.find((s) => s.id === id)
    if (item?.hasProof) {
      try {
        const url = await getProofUrl(id)
        if (alive && expandedId.value === id) item.proofUrl = url
      } catch (cause) {
        if (alive && expandedId.value === id)
          error.value = cause instanceof Error ? cause.message : '사진을 불러오지 못했어요.'
      }
    }
  }
}
function focusReview(index: number) {
  const buttons = reviewSection.value?.querySelectorAll<HTMLButtonElement>('.review-toggle')
  const target =
    buttons?.[Math.min(index, buttons.length - 1)] ?? reviewSection.value?.querySelector('h2')
  if (target) {
    if (target.tagName === 'H2') target.tabIndex = -1
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest' })
  }
}
async function showMore() {
  if (busy.value || !nextCursor.value) return
  const firstNewIndex = displayed.value.length
  const version = queryVersion
  busy.value = true
  try {
    const page = await getReviewPage({
      teamId: teamFilter.value === 'all' ? undefined : teamFilter.value,
      cursor: nextCursor.value,
      limit: pageSize,
    })
    if (alive && version === queryVersion) {
      privateSubmissions.value.push(
        ...page.items.filter((s) => !privateSubmissions.value.some((old) => old.id === s.id)),
      )
      nextCursor.value = page.next
      reviewTotal.value = page.total
      limit.value += pageSize
      busy.value = false
      await nextTick()
      focusReview(firstNewIndex)
    }
  } catch {
    pageError.value = '다음 인증을 불러오지 못했어요. 다시 시도해 주세요.'
  } finally {
    busy.value = false
  }
}
async function review(id: string, action: 'approve' | 'reject', reason = '') {
  if (busy.value || expandedId.value !== id) return
  const index = displayed.value.findIndex((card) => card.submission.id === id)
  busy.value = true
  error.value = ''
  try {
    await reviewSubmission(id, action, reason)
    await loadReviews()
    await refreshPublic()
    expandedId.value = null
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : '심사 결과를 저장하지 못했어요. 다시 시도해 주세요.'
  } finally {
    busy.value = false
  }
  if (!error.value) {
    await nextTick()
    focusReview(index)
  }
}
</script>
<template>
  <header class="review-heading">
    <h1>인증 관리</h1>
    <p>사진과 선택된 조를 확인한 뒤 승인해 주세요.</p>
    <div class="admin-tools">
      <button class="text-button" :disabled="busy" @click="loadReviews">새 인증 불러오기</button>
      <button class="text-button" :disabled="busy" @click="logout">로그아웃</button>
    </div>
    <AdminSecurity />
  </header>
  <p v-if="loadingReviews" role="status">인증을 불러오고 있어요…</p>
  <p v-else-if="pageError" class="field-error" role="alert">{{ pageError }}</p>
  <section v-else ref="reviewSection" class="review-section">
    <div class="section-heading">
      <h2>
        승인 대기
        <span class="count-bubble" aria-live="polite">{{ reviewTotal }}</span>
      </h2>
      <label class="sort-field">
        <span class="sr-only">심사할 조 필터</span>
        <select v-model="teamFilter" :disabled="busy">
          <option value="all">모든 조</option>
          <option v-for="team in teams" :key="team.id" :value="team.id">
            {{ team.name }}
          </option>
        </select>
        <AppIcon name="down" :size="14" />
      </label>
    </div>
    <p class="section-description">먼저 제출된 순 · 승인 시 점수 자동 계산</p>
    <div v-if="cards.length" class="review-list">
      <SubmissionCard
        v-for="card in displayed"
        :key="card.submission.id"
        v-bind="card"
        :busy="busy"
        :expanded="expandedId === card.submission.id"
        :error="expandedId === card.submission.id ? error : ''"
        @toggle="toggle"
        @review="review"
      />
    </div>
    <EmptyState
      v-else
      title="대기 중인 인증이 없어요"
      :description="
        teamFilter === 'all'
          ? '모든 인증을 확인했어요. 다음 활동을 기다려 주세요.'
          : '이 조의 인증을 모두 확인했어요.'
      "
    >
      <button v-if="teamFilter !== 'all'" class="button secondary" @click="teamFilter = 'all'">
        모든 조 보기
      </button>
      <RouterLink v-else to="/" class="button secondary">
        조 현황 보러 가기
        <AppIcon name="arrow" :size="16" />
      </RouterLink>
    </EmptyState>
    <div v-if="reviewTotal > pageSize" class="review-pagination">
      <p role="status">{{ reviewTotal }}건 중 {{ displayed.length }}건 표시</p>
      <button v-if="nextCursor" class="button secondary" :disabled="busy" @click="showMore">
        인증 더 보기
        <AppIcon name="down" :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.admin-tools {
  display: flex;
  justify-content: space-between;
  margin-top: 14px;
}
.admin-tools .text-button {
  min-height: 44px;
  color: #52623f;
}
.review-heading,
.review-section {
  max-width: 900px;
  margin-inline: auto;
}
.review-heading {
  margin-top: 32px;
  margin-bottom: 30px;
}
.review-heading h1 {
  font-size: 32px;
}
.review-heading p {
  font-size: 13px;
  color: #656d5b;
  margin-top: 10px;
  line-height: 1.8;
}
.review-list {
  gap: 12px;
  margin-top: 20px;
}
.review-pagination {
  display: grid;
  justify-items: center;
  gap: 12px;
  margin-top: 24px;
}
.review-pagination p {
  font-size: 12px;
  color: #656d5b;
}
.review-pagination .button {
  min-width: 200px;
}
@media (max-width: 520px) {
  .review-heading {
    margin-top: 26px;
    margin-bottom: 24px;
  }
  .review-heading h1 {
    font-size: 28px;
  }
}
</style>

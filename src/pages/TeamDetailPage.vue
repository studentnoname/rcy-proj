<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useMissions } from '../composables/useMissions'
import { missionCategories } from '../domain/mission'
import { missionRestriction } from '../services/missionRules'
import {
  getMissionProgress,
  getTeamSummary,
  matchesMissionFilter,
  type MissionFilter as Filter,
} from '../services/progressService'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import TeamScore from '../components/team/TeamScore.vue'
import MissionCard from '../components/mission/MissionCard.vue'
import MissionFilter from '../components/mission/MissionFilter.vue'
const route = useRoute()
const { teams, missions, submissions, lastSyncedAt } = useMissions()
const teamId = computed(() => String(route.params.teamId))
const team = computed(() => teams.value.find((t) => t.id === teamId.value))
const summary = computed(() => getTeamSummary(teamId.value, missions.value, submissions.value))
const filter = ref<Filter>('all')
const query = ref(missions.value.find((m) => m.id === route.query.mission)?.title ?? '')
const category = ref('all')
const pageSize = 6
const visibleLimit = ref(pageSize)
const missionList = ref<HTMLElement>()
watch([filter, query, category], () => {
  visibleLimit.value = pageSize
})
const items = computed(() =>
  missions.value.map((mission) => ({
    mission,
    progress: getMissionProgress(teamId.value, mission.id, submissions.value),
    restriction: missionRestriction(mission, teamId.value, submissions.value, missions.value, {
      submittedAt: lastSyncedAt.value ?? undefined,
    }),
  })),
)
const counts = computed(() => ({
  all: items.value.length,
  approved: items.value.filter((i) => i.progress.state === 'approved').length,
  pending: items.value.filter((i) => i.progress.pendingCount > 0).length,
  available: items.value.filter((i) => i.progress.state === 'available' && !i.restriction).length,
}))
const visible = computed(() =>
  items.value.filter(
    ({ mission, progress, restriction }) =>
      matchesMissionFilter(progress, filter.value) &&
      (filter.value !== 'available' || !restriction) &&
      (category.value === 'all' || mission.category === category.value) &&
      mission.title.includes(query.value.trim()),
  ),
)
const history = computed(() =>
  submissions.value
    .filter((s) => s.teamId === teamId.value)
    .slice()
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
)
const displayed = computed(() => visible.value.slice(0, visibleLimit.value))
async function showMore() {
  const firstNewIndex = displayed.value.length
  visibleLimit.value += pageSize
  await nextTick()
  const firstNewHeading = missionList.value?.querySelectorAll('h3')[firstNewIndex]
  if (firstNewHeading) {
    firstNewHeading.tabIndex = -1
    firstNewHeading.focus({ preventScroll: true })
    firstNewHeading.scrollIntoView({ block: 'nearest' })
  }
}
const missionName = (id: string) =>
  missions.value.find((m) => m.id === id)?.title ?? '알 수 없는 미션'
const date = (value: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
function resetFilters() {
  filter.value = 'all'
  query.value = ''
  category.value = 'all'
}
</script>
<template>
  <RouterLink to="/" class="back-link">
    <AppIcon name="back" :size="16" />
    전체 조 현황
  </RouterLink>
  <template v-if="team">
    <section class="team-detail-hero">
      <div>
        <div class="detail-title">
          <span class="team-avatar" :class="`team-color-${Number(team.id.slice(4)) % 6}`">
            <AppIcon name="flower" :size="29" />
          </span>
          <h1>{{ team.name }}</h1>
        </div>
        <p>함께한 활동 {{ summary.activities }}회 · 승인 대기 {{ summary.pending }}건</p>
      </div>
      <div class="detail-score">
        <span>누적 점수</span>
        <TeamScore :score="summary.score" large />
      </div>
    </section>
    <section class="missions-section">
      <div class="section-heading">
        <div>
          <h2>우리 조 미션</h2>
        </div>
        <RouterLink v-if="route.query.mission" :to="route.path" class="button secondary">
          전체 미션 보기
        </RouterLink>
        <span v-else class="subtle-tag">첫 승인 기본 점수 · 반복 +1점</span>
      </div>
      <div class="mission-toolbar">
        <MissionFilter v-model="filter" :counts="counts" />
        <div class="mission-searches">
          <label class="search-field">
            <AppIcon name="search" :size="16" />
            <span class="sr-only">미션 검색</span>
            <input v-model="query" type="search" placeholder="미션 검색" />
          </label>
          <label class="sort-field">
            <span class="sr-only">미션 분류</span>
            <select v-model="category">
              <option value="all">모든 분류</option>
              <option v-for="item in missionCategories" :key="item" :value="item">
                {{ item }}
              </option>
            </select>
            <AppIcon name="down" :size="14" />
          </label>
        </div>
      </div>
      <p v-if="filter === 'pending'" class="pending-help">
        반복 인증을 기다리는 클리어 미션도 포함돼요.
      </p>
      <div v-if="visible.length" ref="missionList" class="mission-grid">
        <MissionCard
          v-for="item in displayed"
          :key="item.mission.id"
          :mission="item.mission"
          :progress="item.progress"
          :restriction="item.restriction"
          :team-id="team.id"
        />
      </div>
      <EmptyState
        v-else
        title="조건에 맞는 미션이 없어요"
        description="다른 상태나 분류를 선택해 보세요."
      >
        <button class="button secondary" @click="resetFilters">필터 초기화</button>
      </EmptyState>
      <div v-if="visible.length" class="mission-pagination">
        <p role="status">{{ visible.length }}개 중 {{ displayed.length }}개 미션</p>
        <button v-if="displayed.length < visible.length" class="button secondary" @click="showMore">
          미션 더 보기
          <AppIcon name="down" :size="16" />
        </button>
      </div>
    </section>
    <details class="history-panel">
      <summary>
        <span>
          <AppIcon name="book" :size="18" />
          우리 조 인증 기록
          <small>{{ history.length }}건</small>
        </span>
        <AppIcon name="down" :size="18" />
      </summary>
      <ul v-if="history.length" class="history-list">
        <li v-for="item in history" :key="item.id">
          <div>
            <strong>{{ missionName(item.missionId) }}</strong>
            <time :datetime="item.submittedAt">{{ date(item.submittedAt) }}</time>
            <p v-if="item.note">{{ item.note }}</p>
            <a
              v-if="item.proofUrl"
              :href="item.proofUrl"
              target="_blank"
              rel="noopener"
              class="text-link"
            >
              인증 사진 보기 ↗
            </a>
          </div>
          <span class="status-badge" :class="item.status">
            {{
              item.status === 'approved'
                ? `승인 +${item.awardedPoint}점`
                : item.status === 'pending'
                  ? '승인 대기'
                  : '반려 · 재제출 가능'
            }}
          </span>
        </li>
      </ul>
      <p v-else class="section-description">아직 인증 기록이 없어요. 첫 미션에 도전해 보세요.</p>
    </details>
  </template>
  <EmptyState
    v-else
    title="조를 찾을 수 없어요"
    description="주소를 확인하거나 전체 조 현황에서 다시 선택해 주세요."
  >
    <RouterLink to="/" class="button primary">전체 조 보기</RouterLink>
  </EmptyState>
</template>

<style scoped>
.team-detail-hero {
  padding: 0 0 24px;
  border-bottom: 1px solid var(--line);
}
.detail-title {
  margin-top: 0;
}
.team-detail-hero p:not(.eyebrow) {
  font-size: 13px;
  max-width: none;
}
.missions-section {
  margin-top: 28px;
}
.mission-toolbar {
  margin-top: 20px;
}
.mission-grid {
  margin-top: 20px;
  align-items: start;
}
.pending-help {
  font-size: 12px;
  color: #656d5e;
  margin-top: 12px;
  line-height: 1.8;
}
.mission-pagination {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  margin-top: 24px;
}
.mission-pagination p {
  font-size: 12px;
  color: #656d5e;
}
.mission-pagination .button {
  min-width: 200px;
}
.history-panel {
  margin-top: 28px;
}
@media (max-width: 520px) {
  .team-detail-hero p:not(.eyebrow) {
    font-size: 12px;
  }
  .team-detail-hero {
    gap: 10px;
  }
  .detail-score {
    min-width: 86px;
    padding-left: 14px;
  }
  .missions-section > .section-heading {
    align-items: flex-start;
  }
}
</style>

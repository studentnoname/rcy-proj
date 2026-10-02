<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { repositoryMode } from '../repositories'
import { submissionDraft, SubmissionError } from '../services/submissionDraft'
import type { CreateSubmissionInput } from '../repositories/MissionRepository'
import { useRoute, useRouter } from 'vue-router'
import { useMissions } from '../composables/useMissions'
import { calculateNextAwardPoint } from '../services/scoringService'
import { getMissionProgress } from '../services/progressService'
import { missionRestriction } from '../services/missionRules'
import AppIcon from '../components/AppIcon.vue'
import EmptyState from '../components/EmptyState.vue'
import SubmissionForm from '../components/submission/SubmissionForm.vue'
const route = useRoute()
const router = useRouter()
const { teams, missions, submissions, createSubmission } = useMissions()
const mission = computed(() => missions.value.find((m) => m.id === route.params.missionId))
const teamId = computed(() => (typeof route.query.teamId === 'string' ? route.query.teamId : ''))
const team = computed(() => teams.value.find((t) => t.id === teamId.value))
const selectedTeam = ref('')
const point = computed(() =>
  mission.value && mission.value.basePoint !== null && team.value
    ? calculateNextAwardPoint(mission.value, team.value.id, submissions.value)
    : 0,
)
const progress = computed(() =>
  getMissionProgress(teamId.value, mission.value?.id ?? '', submissions.value),
)
const restriction = computed(() =>
  mission.value && team.value
    ? missionRestriction(mission.value, team.value.id, submissions.value, missions.value)
    : null,
)
const busy = ref(false)
const error = ref('')
const draft = ref<CreateSubmissionInput>()
const restoring = ref(true)
const draftKey = () => `${repositoryMode}:${teamId.value}:${mission.value?.id}`
onMounted(async () => {
  try {
    draft.value = await submissionDraft(draftKey(), 'read')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '이전 인증을 확인하지 못했어요.'
  } finally {
    restoring.value = false
  }
})
async function submit(input: { proof: File; note?: string }) {
  if (busy.value || !team.value || !mission.value) return
  busy.value = true
  error.value = ''
  try {
    draft.value ??= await submissionDraft(draftKey(), 'save', {
      ...input,
      teamId: team.value.id,
      missionId: mission.value.id,
      requestId: crypto.randomUUID(),
    })
    if (!draft.value) throw new Error('제출 정보를 보관하지 못했어요.')
    await createSubmission(draft.value)
    await submissionDraft(draftKey(), 'remove', draft.value)
    draft.value = undefined
    await router.push({
      path: `/teams/${team.value.id}`,
      query: { mission: mission.value.id },
    })
  } catch (cause) {
    if (cause instanceof SubmissionError && cause.canStartNewRequest) {
      await submissionDraft(draftKey(), 'remove', draft.value)
      draft.value = undefined
    }
    error.value =
      cause instanceof Error ? cause.message : '인증을 제출하지 못했어요. 다시 시도해 주세요.'
  } finally {
    busy.value = false
  }
}
function chooseTeam() {
  if (selectedTeam.value)
    router.replace({ path: route.path, query: { teamId: selectedTeam.value } })
}
</script>
<template>
  <RouterLink :to="team ? `/teams/${team.id}` : '/'" class="back-link">
    <AppIcon name="back" :size="16" />
    {{ team ? `${team.name} 미션 목록` : '전체 조 현황' }}
  </RouterLink>
  <EmptyState
    v-if="!mission"
    title="미션을 찾을 수 없어요"
    description="조 상세 화면에서 미션을 다시 선택해 주세요."
  >
    <RouterLink to="/" class="button primary">전체 조 보기</RouterLink>
  </EmptyState>
  <section v-else-if="!team" class="team-select-page">
    <EmptyState
      :title="teamId ? '존재하지 않는 조예요' : '어느 조의 활동인가요?'"
      :description="`${mission.title} 인증을 제출할 조를 선택해 주세요.`"
    >
      <form class="team-select-form" @submit.prevent="chooseTeam">
        <label for="team-choice" class="sr-only">인증할 조</label>
        <select id="team-choice" v-model="selectedTeam" required>
          <option value="" disabled>조를 선택해 주세요</option>
          <option v-for="item in teams" :key="item.id" :value="item.id">
            {{ item.name }}
          </option>
        </select>
        <button class="button primary" :disabled="!selectedTeam">
          이 조로 인증하기
          <AppIcon name="arrow" :size="16" />
        </button>
      </form>
    </EmptyState>
  </section>
  <template v-else>
    <header class="submission-heading">
      <h1>함께한 순간을 남겨요.</h1>
    </header>
    <div class="submission-workspace">
      <section class="submission-context" aria-label="인증할 미션">
        <div class="submission-context-top">
          <span class="team-pill">
            <AppIcon name="users" :size="15" />
            {{ team.name }}
          </span>
          <span v-if="mission.basePoint !== null" class="submission-estimate">
            승인 시 예상
            <strong>+{{ point }}점</strong>
          </span>
        </div>
        <h2>{{ mission.title }}</h2>
        <p v-if="mission.basePoint !== null" class="submission-rule">
          {{ mission.oneTime ? '조별 1회' : '첫 승인' }} {{ mission.basePoint }}점
          <template v-if="!mission.oneTime">· 반복 +{{ mission.repeatPoint }}점</template>
        </p>
        <details class="submission-mission-guide">
          <summary>
            미션 안내
            <AppIcon name="down" :size="16" />
          </summary>
          <p>{{ mission.description }}</p>
          <p v-if="mission.categoryDailyLimit">
            {{ mission.category }}은 조별 하루 {{ mission.categoryDailyLimit }}건까지예요. 한국 시간
            제출일을 기준으로 대기·승인 인증을 함께 계산해요.
          </p>
          <p v-if="mission.dailyLimit">이 미션은 조별 하루 {{ mission.dailyLimit }}회까지예요.</p>
          <p>예상 점수는 승인 순서에 따라 달라질 수 있어요.</p>
        </details>
        <p v-if="progress.pendingCount" class="pending-hint">
          <AppIcon name="clock" :size="16" />
          인증 {{ progress.pendingCount }}건이 대기 중이에요. 새로운 활동만 추가해 주세요.
        </p>
      </section>
      <section class="submission-entry" aria-label="활동 인증 입력">
        <p v-if="restoring" role="status">이전 제출을 확인하고 있어요…</p>
        <div v-else-if="draft">
          <p v-if="draft.photoExpired" class="field-help">
            기기에 임시 보관한 사진은 만료되어 삭제했어요. 이전 제출 결과부터 확인해 주세요.
          </p>
          <p v-else class="field-help">
            완료 여부를 확인하지 못한 인증이 있어요. 이전 사진과 설명으로 다시 확인하면 중복 제출을
            방지할 수 있어요.
          </p>
          <p class="field-error" role="alert">{{ error }}</p>
          <button class="button primary" :disabled="busy" @click="submit(draft)">
            {{ busy ? '확인 중…' : '이전 인증 다시 확인' }}
          </button>
        </div>
        <p v-else-if="restriction" class="field-help" role="status">{{ restriction }}</p>
        <SubmissionForm v-else :busy="busy" :error="error" @submit="submit" />
      </section>
    </div>
  </template>
</template>

<style scoped>
.submission-heading,
.submission-workspace {
  max-width: 720px;
  margin-inline: auto;
}
.submission-heading {
  margin-bottom: 24px;
}
.submission-heading h1 {
  font-size: 30px;
  line-height: 1.5;
}
.submission-workspace {
  background: #fffefa;
  border: 1px solid var(--line);
  border-radius: 14px;
  overflow: hidden;
}
.submission-context {
  background: #f1f2e8;
  padding: 24px 28px 12px;
  border-bottom: 1px solid var(--line);
}
.submission-context-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.submission-context h2 {
  font-size: 24px;
  margin-top: 14px;
}
.submission-estimate {
  color: #56634b;
  font-size: 12px;
}
.submission-estimate strong {
  font-size: 18px;
  margin-left: 5px;
}
.submission-rule {
  color: #626b55;
  font-size: 13px;
  margin-top: 8px;
}
.submission-mission-guide {
  margin-top: 6px;
}
.submission-mission-guide summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  list-style: none;
  cursor: pointer;
  font-size: 13px;
  color: #59634f;
}
.submission-mission-guide summary::-webkit-details-marker {
  display: none;
}
.submission-mission-guide[open] summary svg {
  transform: rotate(180deg);
}
.submission-mission-guide p {
  color: #626b55;
  font-size: 13px;
  line-height: 1.9;
  padding-bottom: 12px;
}
.submission-context .pending-hint {
  color: #785a23;
  font-size: 12px;
  margin: 4px 0 10px;
}
.submission-entry {
  padding: 24px 28px;
}
@media (max-width: 520px) {
  .submission-heading h1 {
    font-size: 25px;
  }
  .submission-heading {
    margin-bottom: 18px;
  }
  .submission-context {
    padding: 18px 18px 8px;
  }
  .submission-context h2 {
    font-size: 22px;
  }
  .submission-entry {
    padding: 20px 18px;
  }
}
</style>

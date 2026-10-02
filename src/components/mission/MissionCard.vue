<script setup lang="ts">
import type { Mission } from '../../domain/mission'
import type { MissionProgress } from '../../services/progressService'
import AppIcon from '../AppIcon.vue'
import MissionStatusBadge from './MissionStatusBadge.vue'

defineProps<{
  mission: Mission
  progress: MissionProgress
  teamId: string
  restriction?: string | null
}>()
</script>
<template>
  <article class="mission-card" :class="'mission-' + progress.state" :aria-label="mission.title">
    <div class="mission-title-row">
      <h3>{{ mission.title }}</h3>
      <span
        v-if="mission.basePoint !== null"
        class="base-point"
        :aria-label="'기본 ' + mission.basePoint + '점'"
      >
        {{ mission.basePoint }}
        <small>점</small>
      </span>
      <span v-else class="status-badge">점수 미정</span>
    </div>
    <div class="mission-glance">
      <span v-if="restriction && progress.state === 'available'" class="status-badge">
        참여 제한
      </span>
      <MissionStatusBadge v-else :state="progress.state" />
      <span v-if="progress.state === 'approved'">누적 +{{ progress.earnedPoint }}점</span>
      <span v-else-if="progress.state === 'pending'">인증 {{ progress.pendingCount }}건</span>
      <span v-else-if="progress.rejectedCount">보완 후 재인증</span>
    </div>
    <p v-if="progress.state === 'approved' && progress.pendingCount" class="repeat-pending">
      <AppIcon name="clock" :size="13" />
      반복 인증 {{ progress.pendingCount }}건 승인 대기
    </p>
    <details class="mission-info">
      <summary>
        미션 안내
        <AppIcon name="down" :size="15" />
      </summary>
      <div class="mission-info-body">
        <p class="mission-category">{{ mission.category }}</p>
        <p class="mission-description">{{ mission.description }}</p>
        <p v-if="mission.oneTime" class="mission-description">조별 1회 참여</p>
        <p v-if="mission.categoryDailyLimit" class="mission-description">
          {{ mission.category }} · 조별 하루 {{ mission.categoryDailyLimit }}건까지 (한국 시간
          제출일 기준)
        </p>
        <div v-if="progress.state === 'approved'" class="mission-record">
          <span>
            최초 클리어
            <b>+{{ progress.firstAwardPoint }}</b>
            <template v-if="progress.repeatCount">
              · 반복 {{ progress.repeatCount }}회
              <b>+{{ progress.repeatEarnedPoint }}</b>
            </template>
          </span>
          <strong>총 +{{ progress.earnedPoint }}점</strong>
        </div>
        <p v-else-if="progress.rejectedCount" class="mission-description">
          반려된 인증은 기록에서 확인하고, 내용을 보완해 다시 제출해 주세요.
        </p>
      </div>
    </details>
    <p v-if="restriction" class="mission-action">{{ restriction }}</p>
    <RouterLink
      v-else
      class="mission-action"
      :to="{ path: '/submit/' + mission.id, query: { teamId } }"
    >
      {{
        progress.state === 'approved'
          ? '다시 인증하기'
          : progress.state === 'pending'
            ? '다른 활동 인증하기'
            : '인증하기'
      }}
      <AppIcon name="arrow" :size="16" />
    </RouterLink>
  </article>
</template>

<style scoped>
.mission-card {
  padding: 20px 20px 0;
}
.mission-title-row {
  gap: 12px;
}
.mission-title-row h3 {
  font-size: 17px;
  line-height: 1.55;
}
.mission-title-row .base-point {
  color: #5e7050;
  font-size: 23px;
}
.mission-glance {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
  font-size: 12px;
  color: #606953;
}
.repeat-pending {
  margin: 10px 0 0;
}
.mission-info {
  margin-top: 10px;
}
.mission-info summary {
  min-height: 44px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  list-style: none;
  color: #626b59;
  font-size: 13px;
}
.mission-info summary::-webkit-details-marker {
  display: none;
}
.mission-info[open] summary svg {
  transform: rotate(180deg);
}
.mission-info-body {
  padding-bottom: 12px;
}
.mission-info .mission-description {
  font-size: 13px;
  line-height: 1.9;
  margin: 8px 0 12px;
}
.mission-info .mission-record {
  flex-wrap: wrap;
  font-size: 12px;
}
.mission-info .mission-record strong {
  font-size: 12px;
}
.mission-action {
  min-height: 48px;
  padding: 12px 20px;
  margin: 0 -20px;
  font-size: 13px;
}
</style>

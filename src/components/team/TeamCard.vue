<script setup lang="ts">
import type { getRankedTeams } from '../../services/progressService'
import AppIcon from '../AppIcon.vue'
import TeamScore from './TeamScore.vue'

defineProps<{ team: ReturnType<typeof getRankedTeams>[number] }>()
const motifs = ['flower', 'leaf', 'sparkles', 'compass', 'heart', 'game'] as const
</script>
<template>
  <RouterLink :to="'/teams/' + team.id" class="team-card" :aria-label="team.name + ' 현황 보기'">
    <div class="card-identity">
      <span class="team-avatar" :class="'team-color-' + (Number(team.id.slice(4)) % 6)">
        <AppIcon :name="motifs[(Number(team.id.slice(4)) - 1) % motifs.length]!" :size="23" />
      </span>
      <h3>{{ team.name }}</h3>
      <span class="rank-chip" :class="{ leading: team.rank === 1 }">{{ team.rank }}위</span>
    </div>
    <div class="card-scoreline">
      <TeamScore :score="team.score" />
      <span>활동 {{ team.activities }}회</span>
    </div>
    <div class="card-statusline">
      <span>
        완료
        <b>{{ team.completed }}</b>
      </span>
      <span>
        대기
        <b>{{ team.pending }}</b>
      </span>
      <AppIcon name="arrow" :size="16" />
    </div>
  </RouterLink>
</template>

<style scoped>
.team-card {
  padding: 20px;
}
.card-identity {
  display: flex;
  align-items: center;
  gap: 10px;
}
.card-identity .team-avatar {
  width: 36px;
  height: 36px;
  border-radius: 10px;
}
.card-identity h3 {
  font-size: 17px;
}
.card-identity .rank-chip {
  margin-left: auto;
}
.card-scoreline {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-top: 22px;
}
.card-scoreline :deep(.team-score strong) {
  font-size: 32px;
}
.card-scoreline > span {
  font-size: 12px;
  color: #6f7266;
}
.card-statusline {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  font-size: 13px;
  color: #6f7266;
}
.card-statusline b {
  color: #435b3a;
  font-weight: 600;
  margin-left: 3px;
}
.card-statusline svg {
  margin-left: auto;
}
@media (max-width: 760px) {
  .team-card {
    padding: 15px 13px;
  }
  .card-identity {
    gap: 7px;
    flex-wrap: wrap;
  }
  .card-identity .team-avatar {
    display: none;
  }
  .card-identity h3 {
    font-size: 16px;
  }
  .card-identity .rank-chip {
    padding: 3px 5px;
  }
  .card-scoreline {
    margin-top: 18px;
  }
  .card-scoreline :deep(.team-score strong) {
    font-size: 29px;
  }
  .card-statusline {
    gap: 10px;
    font-size: 12px;
    margin-top: 14px;
    padding-top: 12px;
  }
  .card-statusline svg {
    display: none;
  }
}
</style>

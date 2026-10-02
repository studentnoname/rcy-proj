<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMissions } from '../composables/useMissions'
import { getRankedTeams } from '../services/progressService'
import AppIcon from '../components/AppIcon.vue'
import HeroArtwork from '../components/HeroArtwork.vue'
import TeamCard from '../components/team/TeamCard.vue'
import EmptyState from '../components/EmptyState.vue'

const { teams, missions, submissions } = useMissions()
const query = ref('')
const sort = ref('rank')
const ranked = computed(() => getRankedTeams(teams.value, missions.value, submissions.value))
const visibleTeams = computed(() => {
  const result = ranked.value.filter((t) =>
    t.name.replaceAll(' ', '').includes(query.value.replaceAll(' ', '')),
  )
  return sort.value === 'name' ? result.sort((a, b) => a.id.localeCompare(b.id)) : result
})
const recent = computed(() =>
  submissions.value
    .filter((s) => s.status === 'approved')
    .sort((a, b) => (b.reviewedAt ?? b.submittedAt).localeCompare(a.reviewedAt ?? a.submittedAt))
    .slice(0, 4),
)
const teamName = (id: string) => teams.value.find((t) => t.id === id)?.name ?? '알 수 없는 조'
const missionName = (id: string) =>
  missions.value.find((m) => m.id === id)?.title ?? '알 수 없는 미션'
const date = (value: string) =>
  new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric' }).format(new Date(value))
</script>

<template>
  <section class="welcome-banner">
    <div>
      <h1>
        작은 미션,
        <span class="headline-accent">함께 쌓는 추억.</span>
      </h1>
      <p>우리 조를 선택하고, 오늘의 미션을 시작해요.</p>
    </div>
    <div class="welcome-art"><HeroArtwork /></div>
  </section>

  <section id="team-list" class="teams-section">
    <div class="section-heading">
      <h2>우리 조는 어디쯤?</h2>
      <span class="section-count">전체 {{ teams.length }}개 조</span>
    </div>
    <div class="team-toolbar">
      <label class="search-field">
        <AppIcon name="search" :size="16" />
        <span class="sr-only">조 이름 검색</span>
        <input v-model="query" type="search" placeholder="조 이름 검색" />
      </label>
      <label class="sort-field">
        <span class="sr-only">조 정렬</span>
        <select v-model="sort">
          <option value="rank">점수 높은 순</option>
          <option value="name">조 이름순</option>
        </select>
        <AppIcon name="down" :size="14" />
      </label>
    </div>
    <div v-if="visibleTeams.length" class="team-grid">
      <TeamCard v-for="team in visibleTeams" :key="team.id" :team="team" />
    </div>
    <EmptyState v-else title="찾는 조가 없어요" description="조 이름을 다시 확인해 보세요.">
      <button class="button secondary" @click="query = ''">전체 조 보기</button>
    </EmptyState>
  </section>

  <details class="recent-activity">
    <summary>
      <span>
        <AppIcon name="heart" :size="18" />
        최근 활동 기록
      </span>
      <AppIcon name="down" :size="18" />
    </summary>
    <ul v-if="recent.length">
      <li v-for="item in recent" :key="item.id">
        <RouterLink :to="'/teams/' + item.teamId">
          <span class="recent-team">{{ teamName(item.teamId) }}</span>
          <span>{{ missionName(item.missionId) }}</span>
          <time :datetime="item.reviewedAt ?? item.submittedAt">
            {{ date(item.reviewedAt ?? item.submittedAt) }}
          </time>
          <b>+{{ item.awardedPoint }}점</b>
        </RouterLink>
      </li>
    </ul>
    <p v-else>아직 승인된 활동이 없어요. 첫 추억을 남겨 보세요.</p>
  </details>
</template>

<style scoped>
.welcome-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  min-height: 225px;
  padding: 28px 8px;
}
.welcome-banner h1 {
  font-size: clamp(28px, 3vw, 38px);
  line-height: 1.45;
}
.welcome-banner h1 span {
  display: block;
}
.welcome-banner p {
  margin-top: 14px;
  color: #6c6e65;
  font-size: 14px;
  line-height: 1.8;
}
.welcome-art {
  width: 340px;
  height: 210px;
  flex-shrink: 0;
  position: relative;
}
.welcome-art :deep(.hero-art) {
  position: absolute;
  width: 500px;
  height: 310px;
  min-height: 0;
  inset: 0 auto auto 0;
  transform: scale(0.65);
  transform-origin: top left;
}
.teams-section {
  margin-top: 8px;
}
.team-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.team-toolbar {
  margin-top: 20px;
}
.recent-activity {
  margin-top: 24px;
  border-block: 1px solid var(--line);
}
.recent-activity summary {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 64px;
  list-style: none;
  color: #606953;
  font-size: 14px;
}
.recent-activity summary::-webkit-details-marker {
  display: none;
}
.recent-activity summary span {
  display: flex;
  align-items: center;
  gap: 10px;
}
.recent-activity[open] summary > svg {
  transform: rotate(180deg);
}
.recent-activity ul {
  padding: 0 0 12px;
  margin: 0;
  list-style: none;
}
.recent-activity a {
  display: grid;
  grid-template-columns: 90px 1fr auto 48px;
  align-items: center;
  gap: 16px;
  padding: 14px 8px;
  border-top: 1px solid var(--line);
  font-size: 14px;
}
.recent-activity a:hover {
  background: #f1f1e7;
}
.recent-team,
.recent-activity time {
  color: #656d5e;
  font-size: 12px;
}
.recent-activity b {
  color: var(--green);
  text-align: right;
}
.recent-activity > p {
  padding-bottom: 20px;
  font-size: 14px;
}
@media (max-width: 760px) {
  .welcome-art {
    display: none;
  }
  .welcome-banner {
    min-height: 0;
    padding: 30px 0;
  }
  .welcome-banner h1 {
    font-size: 28px;
  }
  .welcome-banner p {
    font-size: 13px;
    margin-top: 10px;
  }
  .team-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .recent-activity a {
    grid-template-columns: 1fr auto;
    gap: 8px;
  }
  .recent-team {
    grid-column: 1;
    grid-row: 1;
  }
  .recent-activity time {
    grid-column: 2;
    grid-row: 1;
  }
}
</style>

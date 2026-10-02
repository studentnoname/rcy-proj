<script setup lang="ts">
import type { MissionFilter } from '../../services/progressService'
defineProps<{ counts: Record<MissionFilter, number> }>()
const model = defineModel<MissionFilter>({ required: true })
const filters: { id: MissionFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'approved', label: '클리어' },
  { id: 'pending', label: '승인 대기' },
  { id: 'available', label: '도전 가능' },
]
</script>
<template>
  <div class="mission-filters" role="group" aria-label="미션 상태 필터">
    <button
      v-for="filter in filters"
      :key="filter.id"
      type="button"
      :aria-pressed="model === filter.id"
      :class="{ selected: model === filter.id }"
      @click="model = filter.id"
    >
      {{ filter.label }}
      <span>{{ counts[filter.id] }}</span>
    </button>
  </div>
</template>

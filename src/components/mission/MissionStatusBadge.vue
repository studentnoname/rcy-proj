<script setup lang="ts">
import type { MissionState } from '../../services/progressService'
import AppIcon from '../AppIcon.vue'
defineProps<{ state: MissionState }>()
const labels = { approved: '클리어', pending: '승인 대기', available: '도전 가능' }
const icons = { approved: 'cleared', pending: 'clock', available: 'available' } as const
</script>
<template>
  <span class="status-badge" :class="state">
    <AppIcon :name="icons[state]" :size="13" />
    {{ labels[state] }}
  </span>
</template>

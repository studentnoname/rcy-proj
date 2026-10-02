<script setup lang="ts">
import EmptyState from '../components/EmptyState.vue'
</script>
<template>
  <EmptyState
    title="길을 조금 벗어났네요"
    description="이 페이지는 찾을 수 없어요. 우리 조의 이야기로 돌아가 볼까요?"
  >
    <RouterLink to="/" class="button primary">전체 조 현황으로</RouterLink>
  </EmptyState>
</template>

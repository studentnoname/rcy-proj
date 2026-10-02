<script setup lang="ts">
defineProps<{ score: number; large?: boolean }>()
</script>
<template>
  <div class="team-score" :class="{ large }">
    <strong>{{ score }}</strong>
    <span>점</span>
  </div>
</template>

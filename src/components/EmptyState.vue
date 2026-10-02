<script setup lang="ts">
import AppIcon from './AppIcon.vue'
defineProps<{ title: string; description: string }>()
</script>
<template>
  <div class="empty-state">
    <span class="empty-icon"><AppIcon name="compass" :size="28" /></span>
    <h2>{{ title }}</h2>
    <p>{{ description }}</p>
    <slot />
  </div>
</template>

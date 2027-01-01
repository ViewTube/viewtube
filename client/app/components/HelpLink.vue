<script setup lang="ts">
defineProps<{ url: string }>();
</script>

<template>
  <span class="links">
    <a :href="url" target="_blank" rel="noreferrer noopener">Learn more</a>
  </span>
</template>

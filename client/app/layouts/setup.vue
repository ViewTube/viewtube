<script setup lang="ts">
import ThemeStyling from '~/components/themes/ThemeStyling.vue';

const hydrated = ref(false);

onMounted(() => {
  hydrated.value = true;
});

useHead({
  titleTemplate: '%s :: ViewTube'
});
</script>

<template>
  <div id="app" class="layout" :hydrated="hydrated">
    <ThemeStyling />
    <slot />
  </div>
</template>

<style lang="scss">
@use 'assets/styles/layout.scss';
</style>

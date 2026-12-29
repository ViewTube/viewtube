<script setup lang="ts">
import MessageBoxContainer from '~/components/message/MessageBoxContainer.vue';
import ThemeStyling from '~/components/themes/ThemeStyling.vue';
import { useSettingsStore } from '~/store/settings';

const settingsStore = useSettingsStore();

useHead({
  titleTemplate: titleChunk => {
    if (!titleChunk) {
      return 'ViewTube';
    }
    if (titleChunk.includes('ViewTube ::')) {
      return titleChunk;
    }
    return `${titleChunk} :: ViewTube`;
  },
  htmlAttrs: { class: 'embed-layout' },
  bodyAttrs: { class: 'embed-layout' }
});

const themeClass = computed(() => `theme--${settingsStore.theme ?? settingsStore.defaultTheme}`);
</script>

<template>
  <div id="app" class="layout" :class="themeClass">
    <ThemeStyling />
    <slot />
    <MessageBoxContainer />
  </div>
</template>

<style lang="scss">
@use 'assets/styles/layout.scss';

html.embed-layout,
body.embed-layout,
body.embed-layout #__nuxt,
body.embed-layout #app {
  height: 100%;
  overflow: hidden;
}
</style>

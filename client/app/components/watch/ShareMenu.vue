<script setup lang="ts">
import BadgeButton from '~/components/buttons/BadgeButton.vue';
import ShareOptions from '~/components/watch/ShareOptions.vue';

defineProps<{
  videoId: string;
}>();

const open = ref(false);
</script>

<template>
  <div class="share-menu">
    <div class="share-menu-button">
      <BadgeButton :click="() => (open = !open)">
        <VTIcon name="mdi:share" />
        Share
      </BadgeButton>
    </div>
    <transition name="share-fade-down">
      <div v-show="open">
        <ShareOptions :video-id="videoId" />
      </div>
    </transition>
  </div>
</template>

<style lang="scss" scoped>
.share-fade-down-enter-active,
.share-fade-down-leave-active {
  transition:
    transform 200ms variables.$intro-easing,
    opacity 200ms variables.$intro-easing,
    height 200ms variables.$intro-easing;
}
.share-fade-down-enter-to,
.share-fade-down-leave-from {
  transform: translateX(0);
  height: 60px;
  opacity: 1;
}
.share-fade-down-enter-from,
.share-fade-down-leave-to {
  transform: translateX(40px);
  height: 0;
  opacity: 0;
}

.share-menu {
  width: 100%;
}

.share-menu-button {
  display: flex;
}
</style>

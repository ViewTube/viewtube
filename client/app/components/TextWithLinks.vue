<script setup lang="ts">
import { useSettingsStore } from '~/store/settings';

const props = defineProps<{
  text?: string;
  timestamps?: boolean;
}>();

const emit = defineEmits<{
  (e: 'setTimestamp', seconds: number): void;
}>();

const settingsStore = useSettingsStore();
const route = useRoute();
const router = useRouter();

const parts = computed(() =>
  getTextParts(props.text, {
    timestamps: props.timestamps,
    rewriteYouTubeURLs: settingsStore.rewriteYouTubeURLs
  })
);

const getTimestampHref = (seconds: number) =>
  router.resolve({ query: { ...route.query, t: seconds } }).href;
</script>

<template>
  <template v-for="(part, index) in parts" :key="index">
    <a v-if="part.url" :href="part.url" target="_blank" rel="noreferrer noopener">{{
      part.text
    }}</a>
    <a
      v-else-if="part.seconds !== undefined"
      class="time-link"
      :href="getTimestampHref(part.seconds)"
      @click.prevent="emit('setTimestamp', part.seconds)"
      >{{ part.text }}</a
    >
    <template v-else>{{ part.text }}</template>
  </template>
</template>

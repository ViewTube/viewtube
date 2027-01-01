<script setup lang="ts">
const props = defineProps<{
  error: any;
}>();

const errorDetails = computed(() =>
  describeApiError(props.error, props.error?.message ?? 'An error occurred')
);
</script>

<template>
  <div class="video-error">
    <ErrorPage :text="errorDetails.message" :help-url="errorDetails.helpUrl" />
  </div>
</template>

<style lang="scss" scoped>
.video-error {
  margin-top: variables.$header-height;
  position: relative;
  height: 300px;
}
</style>

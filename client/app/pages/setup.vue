<script setup lang="ts">
import SetupForm from '~/components/form/SetupForm.vue';

definePageMeta({
  layout: 'setup'
});
</script>

<template>
  <div class="setup">
    <MetaPageHead title="Setup" description="Set up this ViewTube server" />
    <SetupForm />
  </div>
</template>

<style lang="scss">
.setup {
  display: flex;
  background-size: cover;
  background-repeat: no-repeat;
  background-color: var(--bgcolor-alt);
  min-height: 100vh;

  @media screen and (min-width: variables.$mobile-width) {
    background-image: url('~/assets/blur-bg-medium-dark.jpg');
  }
}
</style>

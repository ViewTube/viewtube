<script setup lang="ts">
import { LIMIT_LEVELS, VISITOR_LIMITS } from '@viewtube/shared';
import MultiOptionButton from '~/components/buttons/MultiOptionButton.vue';

const level = defineModel<number>({ required: true });

const options = LIMIT_LEVELS.map(value => ({
  value: String(value),
  label: value ? `${value}x` : 'Off'
}));

const perHour = (kind: 'videos' | 'searches' | 'streamedBytes', visitor: 'guest' | 'account') =>
  VISITOR_LIMITS[kind][visitor].find(({ seconds }) => seconds === 3600).max * level.value;

const allowance = (visitor: 'guest' | 'account') => {
  const gigabytes = perHour('streamedBytes', visitor) / 1_000_000_000;
  return `${perHour('videos', visitor)} videos, ${perHour('searches', visitor)} searches and ${gigabytes} GB`;
};

const explanation = computed(() =>
  level.value
    ? `A guest gets ${allowance('guest')} an hour, an account ${allowance('account')}. Guests with the same IP address share their limit.`
    : 'Everyone can use as much as they want. Only password attempts are limited.'
);
</script>

<template>
  <MultiOptionButton
    :model-value="String(level)"
    :options="options"
    label="Limits for visitors"
    :small-label="explanation"
    @update:model-value="value => (level = Number(value))"
  />
</template>

<template>
  <div class="information-hint"><slot /><VTIcon name="mdi:information" /></div>
</template>

<style lang="scss">
.information-hint {
  border: 2px solid color-mix(in srgb, var(--success-color) 37%, transparent);
  background-color: color-mix(in srgb, var(--success-color) 12%, transparent);
  padding: 8px;
  display: flex;
  border-radius: 5px;
  justify-content: space-between;

  .vt-icon {
    justify-self: flex-end;
    padding: 0 10px 0 0;
  }
}
</style>

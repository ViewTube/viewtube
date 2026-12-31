<template>
  <div class="theme-selector">
    <a
      v-for="(theme, id) in themes"
      :key="id"
      v-ripple
      class="theme-preview"
      href="#"
      :style="{
        'border-color': getBorderThemeColor(theme),
        'border-style': getBorderStyle(theme)
      }"
      @click.prevent="onThemeChange(theme)"
    >
      <div
        class="preview-graphic"
        :style="{
          'background-color': theme['bgcolor-main']
        }"
      >
        <span
          class="prev-header"
          :style="{
            'background-color': theme['header-bgcolor']
          }"
        >
          <span
            class="prev-logo"
            :style="{
              'background-color': theme['theme-color']
            }"
          />
          <span
            class="prev-searchbar"
            :style="{
              'background-color': theme['theme-color']
            }"
          />
        </span>
        <div class="prev-thmbs">
          <span
            v-for="(i, n) in 6"
            :key="n"
            class="prev-thmb"
            :style="{
              'background-color': theme['theme-color']
            }"
          />
        </div>
      </div>
      <span class="theme-title">{{ theme.name }}</span>
    </a>
  </div>
</template>

<script setup lang="ts">
import { useSettingsStore } from '~/store/settings';

const settingsStore = useSettingsStore();

const themes = defaultThemes;

const onThemeChange = (element: { value: any }) => {
  settingsStore.setSettingsSaving(true);

  document.body.classList.add('transition-all');
  settingsStore.setTheme(element.value);
  setTimeout(() => {
    document.body.classList.remove('transition-all');
    settingsStore.setSettingsSaving(false);
  }, 300);
};

const getBorderThemeColor = (theme: { [x: string]: any; value: string }): string => {
  return theme.value === (settingsStore.theme ?? settingsStore.defaultTheme)
    ? theme['theme-color-text']
    : 'transparent';
};

const getBorderStyle = (theme: { [x: string]: any; value: string }): string => {
  if (!settingsStore.theme) {
    return theme.value === settingsStore.defaultTheme ? 'dashed' : 'solid';
  }
  return 'solid';
};
</script>

<style lang="scss" scoped>
.theme-selector {
  width: calc(100% - 56px);
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  padding: 20px 0 0 0;
  justify-content: space-evenly;

  .theme-preview {
    width: 200px;
    height: 120px;
    display: flex;
    flex-direction: column;
    border-style: solid;
    border-width: 2px;
    margin: 0 15px 20px 0;
    border-radius: 8px;
    overflow: hidden;
    position: relative;
    transition:
      box-shadow 200ms variables.$intro-easing,
      border-color 200ms variables.$intro-easing;
    box-sizing: border-box;
    box-shadow: variables.$low-shadow;
    cursor: pointer;

    &:focus::after {
      box-shadow: none;
    }

    &:hover {
      box-shadow: variables.$max-shadow;
    }

    .preview-graphic {
      height: 100%;
      width: 100%;
      display: flex;
      flex-direction: column;
      position: relative;
      pointer-events: none;
      user-select: none;

      .prev-header {
        width: 100%;
        height: 20px;
        display: flex;
        flex-direction: row;
        box-sizing: border-box;
        z-index: 9;

        .prev-logo {
          width: 12px;
          height: 8px;
          margin: auto 8px;
          box-sizing: border-box;
          clip-path: polygon(0% 0%, 100% 50%, 0% 100%);
        }

        .prev-searchbar {
          width: 80%;
          height: 5px;
          margin: auto calc(20% + 28px) auto 20%;
          box-sizing: border-box;
          border-radius: 1px;
        }
      }

      .prev-thmbs {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        padding: 12px 15px 0 15px;
        justify-content: space-around;
        box-sizing: border-box;

        .prev-thmb {
          width: 45px;
          height: 28px;
          z-index: 9;
        }
      }
    }
    .theme-title {
      position: absolute;
      bottom: 0;
      color: variables.$video-thmb-overlay-textcolor;
      background: linear-gradient(to bottom, transparent, #000 80%);
      width: 100%;
      padding: 2px 5px;
      z-index: 10;
      box-sizing: border-box;
    }
  }
}
</style>

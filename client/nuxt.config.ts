import { devOnly } from './app/utils/devOnly';
import { iconSafelist } from './app/utils/icons';

export default defineNuxtConfig({
  runtimeConfig: {
    public: {
      vapidKey: process.env.VIEWTUBE_PUBLIC_VAPID,
      videoplaybackProxy: '',
      githubHint: false,
      registrationEnabled: true,
      requireLoginEverywhere: false,
      additionalMeta: '{}'
    }
  },

  nitro: {
    preset: 'node',
    // Nitro replaces `process.env.DEBUG` with the boolean `dev` flag, which breaks
    // `obug` (bundled via vite-node) as it expects a namespace string.
    replace: {
      'process.env.DEBUG': JSON.stringify(process.env.DEBUG ?? '')
    },
    ...devOnly({
      devProxy: {
        '/api': { target: 'http://0.0.0.0:8067/api', changeOrigin: true }
      }
    })
  },

  typescript: {
    strict: true,
    shim: false,
    typeCheck: 'build'
  },

  ignore: process.env.NUXT_BUILD === 'true' ? ['app/pages/dev/**'] : [],

  css: ['~/assets/fonts/expletus.css', '~/assets/fonts/notosans.css', 'tippy.js/dist/tippy.css'],

  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: `
           @use "sass:math";
           @use "~/assets/styles/global/variables.scss" as variables;
           @use "~/assets/styles/global/mixins.scss" as mixins;
          `
        }
      }
    }
  },

  modules: [
    '@pinia/nuxt',
    'pinia-plugin-persistedstate/nuxt',
    '@unocss/nuxt',
    '@vueuse/nuxt',
    '@nuxt/eslint'
  ],

  unocss: {
    icons: true,
    attributify: false,
    safelist: iconSafelist
  },

  piniaPluginPersistedstate: {
    cookieOptions: {
      sameSite: 'strict'
    }
  },

  compatibilityDate: '2024-09-11'
});

import { useUserStore } from '~/store/user';

export default defineNuxtRouteMiddleware(to => {
  const userStore = useUserStore();
  const config = useRuntimeConfig();

  if (config.public.setupRequired === true) {
    return to.path === '/setup' ? undefined : navigateTo('/setup');
  }

  // The dev client runs in its own process and never learns whether setup is required
  if (to.path === '/setup' && !import.meta.dev) {
    return navigateTo('/');
  }

  if (userStore.isLoggedIn) {
    if (to.path === '/login' || to.path === '/register') {
      return navigateTo('/');
    }
  } else if (
    config.public.requireLoginEverywhere === true &&
    to.path !== '/login' &&
    to.path !== '/register'
  ) {
    return navigateTo('/login');
  }
});

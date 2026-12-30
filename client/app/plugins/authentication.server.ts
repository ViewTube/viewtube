import type { Pinia } from 'pinia';
import { useUserStore } from '~/store/user';

export default defineNuxtPlugin(async nuxtApp => {
  const userStore = useUserStore(nuxtApp.$pinia as Pinia);

  const sessionCookie = useSessionCookie();

  if (sessionCookie && !userStore.triedLogin) {
    await userStore.getUser();
  }
});

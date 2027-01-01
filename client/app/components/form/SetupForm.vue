<script setup lang="ts">
import { DEFAULT_LIMIT_LEVEL, MIN_PASSWORD_LENGTH } from '@viewtube/shared';
import VisitorLimit from '~/components/admin/VisitorLimit.vue';
import SwitchButton from '~/components/buttons/SwitchButton.vue';
import FormInput from '~/components/form/FormInput.vue';
import SubmitButton from '~/components/form/SubmitButton.vue';
import Spinner from '~/components/Spinner.vue';
import { useUserStore } from '~/store/user';

const steps = [
  { name: 'token', title: 'Server setup' },
  { name: 'account', title: 'Admin account' },
  { name: 'access', title: 'Access' }
] as const;

const userStore = useUserStore();

const stepIndex = ref(0);
const loading = ref(false);
const errorMessage = ref('');
const hasUsers = ref(false);

const token = ref('');
const existingAccount = ref(false);
const username = ref('');
const password = ref('');
const repeatPassword = ref('');
const registrationEnabled = ref(false);
const requireLoginEverywhere = ref(false);
const visitorLimit = ref(DEFAULT_LIMIT_LEVEL);

const tokenInput = useTemplateRef('tokenInput');
const repeatPasswordInput = useTemplateRef('repeatPasswordInput');
const titleRef = useTemplateRef('title');

const step = computed(() => steps[stepIndex.value]);

const goToStep = async (name: (typeof steps)[number]['name'], error = '') => {
  stepIndex.value = steps.findIndex(entry => entry.name === name);
  errorMessage.value = error;
  await nextTick();
  if (name === 'access') titleRef.value?.focus();
};

const submitToken = async () => {
  loading.value = true;
  try {
    const setupInfo = await checkSetupToken(token.value.trim());
    hasUsers.value = setupInfo.hasUsers;
    await goToStep('account');
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? 'The server could not be reached';
    tokenInput.value?.focus();
  }
  loading.value = false;
};

const submitAccount = () => {
  if (!existingAccount.value && password.value !== repeatPassword.value) {
    errorMessage.value = 'The passwords do not match';
    repeatPasswordInput.value?.focus();
    return;
  }
  goToStep('access');
};

const finishSetup = async () => {
  loading.value = true;
  try {
    await completeSetup({
      token: token.value.trim(),
      username: username.value,
      password: password.value,
      existingAccount: existingAccount.value,
      registrationEnabled: registrationEnabled.value,
      requireLoginEverywhere: requireLoginEverywhere.value,
      visitorLimit: visitorLimit.value
    });
  } catch (error: any) {
    const message = error?.data?.message ?? 'The server could not be reached';
    loading.value = false;
    if (error?.status === 400) {
      goToStep('account', message);
    } else if (error?.status === 403) {
      goToStep('token', message);
    } else {
      errorMessage.value = message;
    }
    return;
  }

  await userStore.login(username.value, password.value);
  // A full page load, because the runtime config of this page still says that setup is required
  window.location.assign('/');
};
</script>

<template>
  <div class="setup-form" :class="{ loading }">
    <h1 ref="title" class="setup-title" tabindex="-1">{{ step.title }}</h1>
    <p class="setup-error" role="alert">{{ errorMessage }}</p>
    <Spinner />

    <form v-if="step.name === 'token'" class="setup-step" @submit.prevent="submitToken">
      <p class="setup-description">
        The setup token can be found in the server log, using this command:
        <code class="setup-command">docker compose logs viewtube | grep "Setup token"</code>
      </p>
      <FormInput
        id="setup-token"
        ref="tokenInput"
        v-model="token"
        type="text"
        label="Setup token"
        autocomplete="off"
        enterkeyhint="next"
        autofocus
      />
      <SubmitButton label="Start setup" />
    </form>

    <form v-else-if="step.name === 'account'" class="setup-step" @submit.prevent="submitAccount">
      <p class="setup-description">
        This account can change the server settings, create users and read the logs.
      </p>
      <SwitchButton
        v-if="hasUsers"
        class="setup-switch"
        label="Use an existing account"
        small-label="Confirm it with its password"
        small-label-negative="A new account will be created"
        :value="existingAccount"
        right
        @valuechange="value => (existingAccount = value)"
      />
      <FormInput
        id="username"
        v-model="username"
        type="username"
        label="Username"
        enterkeyhint="next"
        autofocus
      />
      <FormInput
        id="password"
        v-model="password"
        type="password"
        label="Password"
        :autocomplete="existingAccount ? 'current-password' : 'new-password'"
        :minlength="existingAccount ? undefined : MIN_PASSWORD_LENGTH"
        enterkeyhint="next"
      />
      <FormInput
        v-if="!existingAccount"
        id="repeat-password"
        ref="repeatPasswordInput"
        v-model="repeatPassword"
        type="password"
        label="Repeat password"
        autocomplete="new-password"
        enterkeyhint="next"
      />
      <SubmitButton :label="existingAccount ? 'Make account admin' : 'Create account'" />
    </form>

    <form v-else class="setup-step" @submit.prevent="finishSetup">
      <p class="setup-description">You can change these settings later in the admin panel.</p>
      <SwitchButton
        class="setup-switch"
        label="Enable public registration"
        small-label="Anyone can create an account"
        small-label-negative="Accounts can only be created by the admin"
        :value="registrationEnabled"
        right
        @valuechange="value => (registrationEnabled = value)"
      />
      <SwitchButton
        class="setup-switch"
        label="Require login everywhere"
        small-label="Users must be logged in to access the site"
        small-label-negative="Users can access the site without being logged in"
        :value="requireLoginEverywhere"
        right
        @valuechange="value => (requireLoginEverywhere = value)"
      />
      <VisitorLimit v-model="visitorLimit" class="setup-limit" right />
      <SubmitButton label="Finish setup" />
      <button type="button" class="setup-back" @click="goToStep('account')">
        Back to admin account
      </button>
    </form>
  </div>
</template>

<style lang="scss" scoped>
.setup-form {
  margin: auto;
  width: 100%;
  max-width: 500px;
  padding: 20px 0;
  box-sizing: border-box;
  background-color: var(--bgcolor-alt);
  box-shadow: variables.$max-shadow;
  border-radius: 3px;
  position: relative;

  @media screen and (max-width: variables.$mobile-width) {
    box-shadow: none;
  }

  .setup-progress,
  .setup-title,
  .setup-error,
  .setup-description {
    margin: 0 20px;
  }

  .setup-progress {
    color: var(--subtitle-color-light);
  }

  .setup-title {
    font-size: 2rem;
    color: var(--theme-color);
    font-family: variables.$default-font;
    outline: none;
  }

  .setup-error {
    min-height: 24px;
    color: var(--error-color-red);
  }

  .setup-command {
    display: block;
    margin: 10px 0 0 0;
    padding: 8px;
    border-radius: 4px;
    background-color: var(--bgcolor-main);
    overflow-x: auto;
    white-space: nowrap;
  }

  .setup-switch.right {
    width: auto;
    margin: 0 20px;
  }

  .setup-limit.right {
    width: auto;
    margin: 20px 20px 10px 20px;
    gap: 10px;
  }

  .setup-back {
    display: block;
    margin: 0 auto;
    padding: 8px;
    border: none;
    background: none;
    color: var(--title-color);
    font: inherit;
    cursor: pointer;
  }

  .setup-step {
    transition: opacity 300ms variables.$intro-easing;
  }

  .spinner {
    position: absolute;
    inset: 0;
    opacity: 0;
    transition: opacity 300ms variables.$intro-easing;
  }

  &.loading {
    .setup-step {
      opacity: 0;
      pointer-events: none;
    }

    .spinner {
      opacity: 1;
    }
  }
}
</style>

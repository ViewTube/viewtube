import type { ApiDto } from '@viewtube/shared';
import { solveChallengeWorkers } from 'altcha-lib';
import CaptchaWorker from '~/workers/captchaWorker?worker';

/** Takes about a second on a desktop, and longer on slow phones. */
export const solveCaptcha = async (): Promise<string> => {
  const { apiUrl } = useApiUrl();
  const challenge = await vtClientFetch<ApiDto<'CaptchaDto'>>(`${apiUrl.value}auth/captcha`);

  const solution = await solveChallengeWorkers({
    challenge,
    concurrency: navigator.hardwareConcurrency,
    createWorker: () => new CaptchaWorker()
  });
  if (!solution) throw new Error('Solving the captcha timed out');

  return btoa(JSON.stringify({ challenge, solution }));
};

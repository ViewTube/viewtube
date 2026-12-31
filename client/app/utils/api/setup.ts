import type { ApiDto } from '@viewtube/shared';

export const checkSetupToken = (token: string) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'SetupInfoDto'>>(`${apiUrl.value}setup/token`, {
    method: 'POST',
    body: { token }
  });
};

export const completeSetup = (setup: ApiDto<'SetupRequestDto'>) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch(`${apiUrl.value}setup`, {
    method: 'POST',
    body: setup
  });
};

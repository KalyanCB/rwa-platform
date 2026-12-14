import { createRwaApi } from '@rwa/api';

import { useAuthStore } from './store';

const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:8010/api/v1';

export const api = createRwaApi({
  baseUrl,
  getAccessToken: () => useAuthStore.getState().token,
  onUnauthorized: () => {
    // Only sign out if we actually had a token (avoids clobbering during bootstrap).
    if (useAuthStore.getState().token) {
      void useAuthStore.getState().clear();
    }
  },
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Me } from '@rwa/api';
import { create } from 'zustand';

const TOKEN_KEY = '@rwa/admin-token';

type AuthStatus = 'bootstrapping' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  token: string | null;
  me: Me | null;
  hydrate: () => Promise<void>;
  setToken: (token: string) => Promise<void>;
  loadMe: () => Promise<void>;
  clear: () => Promise<void>;
}

// imported lazily to avoid a cycle (api imports the store for the token)
async function fetchMe(): Promise<Me | null> {
  try {
    const { api } = await import('./api');
    return await api.auth.whoami();
  } catch {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'bootstrapping',
  token: null,
  me: null,

  hydrate: async () => {
    try {
      const token = await AsyncStorage.getItem(TOKEN_KEY);
      set({ token, status: token ? 'authenticated' : 'unauthenticated' });
      if (token) await get().loadMe();
    } catch {
      set({ token: null, status: 'unauthenticated' });
    }
  },

  setToken: async (token: string) => {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    set({ token, status: 'authenticated' });
    await get().loadMe();
  },

  loadMe: async () => {
    set({ me: await fetchMe() });
  },

  clear: async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    set({ token: null, me: null, status: 'unauthenticated' });
  },
}));

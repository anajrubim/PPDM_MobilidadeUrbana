import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';

/** US56 — o tutorial aparece só na primeira abertura; a marca fica no aparelho e, logado, também na conta. */
const KEY = 'dmr.onboarded';
let cached: boolean | null = null;

export const onboarding = {
  async seen(): Promise<boolean> {
    if (cached !== null) return cached;
    cached = (await AsyncStorage.getItem(KEY).catch(() => null)) === '1';
    return cached;
  },
  async markSeen(loggedIn: boolean): Promise<void> {
    cached = true;
    await AsyncStorage.setItem(KEY, '1').catch(() => undefined);
    if (loggedIn) await api.post('/me/onboarded').catch(() => undefined);
  },
  /** "Ver tutorial" no Perfil. */
  reset(): void {
    cached = false;
  },
};

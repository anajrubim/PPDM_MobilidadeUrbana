import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { api, ApiError } from './api';
import { useApp } from './app-state';
import { network } from './network';
import { queryClient } from './query';
import { dataSaver } from './data-saver';
import { setDistanceUnits } from './geo';
import { ThemeProvider } from './theme';

/** US54 — preferências guardadas no servidor (sincronizam entre aparelhos) com cópia local para abrir offline. */
export type MapProviderId = 'auto' | 'osm' | 'esri' | 'esri_sat' | 'carto_light' | 'carto_dark' | 'google';
export interface Preferences {
  theme: 'system' | 'light' | 'dark';
  units: 'km' | 'mi';
  fareZoneId: number | null;
  mapProvider: MapProviderId;
  dataSaver: boolean;
  autoBrightness: boolean;
  tts: boolean;
  dailySummaryTime: string | null;
  updatedAt?: string;
}
export type PreferencesPatch = Partial<Omit<Preferences, 'updatedAt'>>;

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  units: 'km',
  fareZoneId: null,
  mapProvider: 'auto',
  dataSaver: false,
  autoBrightness: false,
  tts: false,
  dailySummaryTime: null,
};

const LOCAL_KEY = 'dmr.prefs';
const PENDING_KEY = 'dmr.prefs.pending';

/** Junta duas alterações pendentes (a mais nova vence campo a campo) — exportada para teste. */
export function mergePending(a: (PreferencesPatch & { updatedAt: string }) | null, b: PreferencesPatch & { updatedAt: string }) {
  return a ? { ...a, ...b } : b;
}

interface Ctx {
  prefs: Preferences;
  update: (patch: PreferencesPatch) => Promise<void>;
  /** Alterações ainda não enviadas (offline). */
  pending: boolean;
}
const PrefsCtx = createContext<Ctx>({ prefs: DEFAULT_PREFERENCES, update: async () => undefined, pending: false });

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useApp();
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [pending, setPending] = useState(false);
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const saveLocal = useCallback((p: Preferences) => {
    void AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(p)).catch(() => undefined);
  }, []);

  /** Envia o que ficou pendente e traz o estado do servidor. */
  const sync = useCallback(async () => {
    if (!userRef.current) return;
    try {
      const raw = await AsyncStorage.getItem(PENDING_KEY);
      let server: Preferences;
      if (raw) {
        server = await api.patch<Preferences>('/me/preferences', JSON.parse(raw));
        await AsyncStorage.removeItem(PENDING_KEY);
      } else server = await api.get<Preferences>('/me/preferences');
      // Servidor guarda 'osm' como padrão; no app o padrão "automático" segue o tema (D-04)
      setPrefs({ ...DEFAULT_PREFERENCES, ...server });
      saveLocal(server);
      setPending(false);
    } catch {
      /* sem rede: fica com a cópia local */
    }
  }, [saveLocal]);

  // Abre com a cópia local (offline) e sincroniza quando há conta
  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(LOCAL_KEY);
        if (raw) setPrefs({ ...DEFAULT_PREFERENCES, ...(JSON.parse(raw) as Preferences) });
        setPending(!!(await AsyncStorage.getItem(PENDING_KEY)));
      } catch {
        /* ignora */
      }
    })();
  }, []);
  useEffect(() => {
    // Sincroniza com o servidor ao entrar (o estado só muda depois da resposta)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) void sync();
  }, [user, sync]);

  // A-03 (c) — ao voltar ao primeiro plano ou reconectar: preferências, favoritas e histórico atualizados
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && userRef.current) {
        void sync();
        void queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    });
    const unsub = network.subscribe(() => {
      if (network.isOnline()) void sync();
    });
    return () => {
      sub.remove();
      unsub();
    };
  }, [sync]);

  const update = useCallback(
    async (patch: PreferencesPatch) => {
      const updatedAt = new Date().toISOString();
      setPrefs((cur) => {
        const next = { ...cur, ...patch, updatedAt };
        saveLocal(next);
        return next;
      });
      if (!userRef.current) return;
      try {
        const server = await api.patch<Preferences>('/me/preferences', { ...patch, updatedAt });
        setPrefs({ ...DEFAULT_PREFERENCES, ...server });
        saveLocal(server);
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          const prev = await AsyncStorage.getItem(PENDING_KEY);
          await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(mergePending(prev ? JSON.parse(prev) : null, { ...patch, updatedAt })));
          setPending(true);
        } else throw e;
      }
    },
    [saveLocal],
  );

  const value = useMemo(() => ({ prefs, update, pending }), [prefs, update, pending]);
  // US40 — unidade aplicada antes de renderizar as telas
  setDistanceUnits(prefs.units);
  // Notifica assinantes (useSyncExternalStore): não pode ocorrer durante a renderização
  useEffect(() => {
    dataSaver.set(prefs.dataSaver);
  }, [prefs.dataSaver]);
  return (
    <PrefsCtx.Provider value={value}>
      <ThemeProvider mode={prefs.theme} renderKey={prefs.units}>
        {children}
      </ThemeProvider>
    </PrefsCtx.Provider>
  );
}

export function usePreferences(): Ctx {
  return useContext(PrefsCtx);
}

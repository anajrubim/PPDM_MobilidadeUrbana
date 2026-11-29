import { useEffect } from 'react';
import { isAvailable } from './capabilities';

/** US47 — brilho automático pelo sensor de luz (só Android nativo). */
export const BRIGHTNESS_MIN = 0.3;
export const BRIGHTNESS_MAX = 1.0;
export const BRIGHTNESS_MIN_INTERVAL_MS = 2000;
export const BRIGHTNESS_HYSTERESIS = 0.05;
const SMOOTHING = 0.25;

/** Lux → brilho 0,3–1,0 (escala logarítmica: 10 lux ≈ 0,3; ~10.000 lux ≈ 1,0). Função pura (testada). */
export function luxToBrightness(lux: number): number {
  const l = Math.max(1, lux);
  const v = BRIGHTNESS_MIN + ((Math.log10(l) - 1) / 3) * (BRIGHTNESS_MAX - BRIGHTNESS_MIN);
  return Math.min(BRIGHTNESS_MAX, Math.max(BRIGHTNESS_MIN, v));
}

/** Controle com média móvel, histerese e no máximo um ajuste a cada 2 s. Função pura (testada). */
export function createBrightnessController() {
  let avg: number | null = null;
  let applied: number | null = null;
  let lastAt = -Infinity;
  return {
    /** Devolve o brilho a aplicar agora, ou null se não deve mudar. */
    next(lux: number, now: number): number | null {
      const target = luxToBrightness(lux);
      avg = avg == null ? target : avg + SMOOTHING * (target - avg);
      if (now - lastAt < BRIGHTNESS_MIN_INTERVAL_MS) return null;
      if (applied != null && Math.abs(avg - applied) < BRIGHTNESS_HYSTERESIS) return null;
      applied = Math.round(avg * 100) / 100;
      lastAt = now;
      return applied;
    },
  };
}

/** Liga o brilho automático enquanto a tela (de mapa) está aberta; restaura o brilho do sistema ao sair. */
export function useAutoBrightness(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !isAvailable('brightness')) return;
    let sub: { remove: () => void } | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const [{ LightSensor }, Brightness] = await Promise.all([import('expo-sensors'), import('expo-brightness')]);
        if (!(await LightSensor.isAvailableAsync()) || cancelled) return;
        const ctl = createBrightnessController();
        LightSensor.setUpdateInterval(1000);
        sub = LightSensor.addListener(({ illuminance }) => {
          const v = ctl.next(illuminance, Date.now());
          if (v != null) void Brightness.setBrightnessAsync(v).catch(() => undefined);
        });
      } catch {
        /* sensor indisponível */
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
      void import('expo-brightness').then((B) => B.restoreSystemBrightnessAsync?.().catch(() => undefined)).catch(() => undefined);
    };
  }, [enabled]);
}

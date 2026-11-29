import { useAutoBrightness } from '../../lib/brightness';

/** US47 — telas de mapa ligam o brilho automático quando a preferência está ativa. */
export const useBrightnessForMap = (enabled: boolean) => useAutoBrightness(enabled);

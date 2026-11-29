import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

/** Tokens do UI kit (Mobilidade_Urbana_Todas_as_Telas.html). US39 — temas claro e escuro. */
export const palette = {
  blue: '#1B4F72',
  blueDeep: '#0F3450',
  blueSoft: '#2E6E96',
  blueTint: '#E7EEF3',
  green: '#219653',
  greenDeep: '#186B3C',
  greenTint: '#E5F5EC',
  amber: '#F2994A',
  amberDeep: '#C87124',
  amberTint: '#FDEEE0',
  red: '#E74C3C',
  redDeep: '#B93A2C',
  redTint: '#FBE7E4',
  purple: '#7C5CBF',
  purpleTint: '#F1EDFA',
  gold: '#C9971C',
  goldTint: '#FBF1DD',
};

export interface Theme {
  dark: boolean;
  colors: {
    bg: string;
    surface: string;
    elevated: string;
    border: string;
    text: string;
    textSoft: string;
    textFaint: string;
    primary: string;
    primaryText: string;
    chipBg: string;
    heroFrom: string;
    heroTo: string;
    tint: string;
  } & typeof palette;
  radius: { sm: number; md: number; lg: number };
  font: { regular: string; medium: string; semibold: string; bold: string; heavy: string; mono: string };
}

const font = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  heavy: 'Manrope_800ExtraBold',
  mono: 'monospace',
};
const radius = { sm: 10, md: 14, lg: 20 };

export const lightTheme: Theme = {
  dark: false,
  colors: {
    ...palette,
    bg: '#F5F7FA',
    surface: '#FFFFFF',
    elevated: '#FFFFFF',
    border: '#E4E9EE',
    text: '#1C2833',
    textSoft: '#566573',
    textFaint: '#66727E', // ≥ 4,5:1 sobre bg e surface (era #7A8794: 3,4:1 — legenda e placeholder)
    primary: palette.blue,
    primaryText: '#FFFFFF',
    chipBg: '#FFFFFF',
    heroFrom: palette.blue,
    heroTo: palette.blueDeep,
    tint: palette.blueTint,
  },
  radius,
  font,
};

/**
 * US39 — tema escuro. Cores de destaque mais claras e "tints" escurecidos para manter contraste AA
 * (texto ≥ 4,5:1 sobre bg/surface; conferido em docs/sprint3/VERIFICACAO.md).
 */
export const darkTheme: Theme = {
  dark: true,
  colors: {
    ...palette,
    blue: '#4C9BD1',
    blueDeep: '#9CC9E8',
    greenDeep: '#7ADBA2',
    amberDeep: '#F7BE85',
    redDeep: '#FF9F94',
    blueSoft: '#6FB1DE',
    blueTint: '#1D3445',
    green: '#3DBB72',
    greenTint: '#173327',
    amber: '#F5A962',
    amberTint: '#3A2A19',
    red: '#F06A5B',
    redTint: '#3B1F1C',
    purple: '#A58BE0',
    purpleTint: '#2A2340',
    gold: '#E0B54A',
    goldTint: '#3A3019',
    bg: '#0F1720',
    surface: '#17212B',
    elevated: '#1E2A36',
    border: '#2A3846',
    text: '#E8EEF3',
    textSoft: '#A9B6C2',
    textFaint: '#8494A2',
    primary: '#4C9BD1',
    primaryText: '#0B1219',
    chipBg: '#17212B',
    heroFrom: '#16384F',
    heroTo: '#0B2233',
    tint: '#1D3445',
  },
  radius,
  font,
};

/**
 * Tema vigente. É um objeto mutável atualizado no lugar pelo ThemeProvider (applyTheme), para que funções puras
 * que recebem `theme` continuem funcionando; componentes devem usar `useTheme()` para re-renderizar na troca.
 */
export const theme: Theme = { ...lightTheme, colors: { ...lightTheme.colors } };

export function applyTheme(dark: boolean): Theme {
  const src = dark ? darkTheme : lightTheme;
  theme.dark = src.dark;
  Object.assign(theme.colors, src.colors);
  return theme;
}

export type ThemeMode = 'system' | 'light' | 'dark';

const ThemeCtx = createContext<{ theme: Theme; version: number; key: string }>({ theme, version: 0, key: '' });

/** US39 — aplica o tema escolhido (ou o do sistema) e re-renderiza quem usa `useTheme()`. */
export function ThemeProvider({ mode, renderKey = '', children }: { mode: ThemeMode; renderKey?: string; children: ReactNode }) {
  const system = useColorScheme();
  const dark = mode === 'dark' || (mode === 'system' && system === 'dark');
  // Aplica já na renderização (antes dos filhos), para não piscar o tema errado
  if (theme.dark !== dark) applyTheme(dark);
  // Objeto novo a cada troca: todos os que usam useTheme() re-renderizam
  // `renderKey` (ex.: unidade de distância) também força a atualização das telas
  const value = useMemo(() => ({ theme, version: dark ? 1 : 0, key: renderKey }), [dark, renderKey]);
  return createElement(ThemeCtx.Provider, { value }, children);
}

export function useTheme(): Theme {
  return useContext(ThemeCtx).theme;
}

/** Versão do tema (muda a cada troca): use como dependência/`key` quando precisar recriar algo (ex.: mapa). */
export function useThemeVersion(): number {
  return useContext(ThemeCtx).version;
}

/** Sombra do cartão (boxShadow funciona igual no Android, iOS e navegador). */
export const cardShadow = { boxShadow: '0px 4px 10px rgba(28, 40, 51, 0.08)', elevation: 2 } as const;

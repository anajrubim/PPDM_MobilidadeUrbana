/**
 * US44 / D5 — provedores de mapa sem chave (OpenStreetMap, Esri, Carto). Google só aparece com
 * EXPO_PUBLIC_GOOGLE_MAPS_KEY definido. Cada um com a atribuição obrigatória pela licença.
 */
export type ProviderId = 'osm' | 'esri' | 'esri_sat' | 'carto_light' | 'carto_dark' | 'google';

export interface TileProvider {
  id: ProviderId;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  dark: boolean;
  /** Miniatura (um tile do centro da cidade) para o seletor. */
  preview: string;
}

const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
/** Carto passou a exigir chave de API: sem ela os tiles voltam 200 com a imagem "API KEY REQUIRED" e o reserva nunca dispara. Só liga com EXPO_PUBLIC_CARTO=1. */
const CARTO_ON = process.env.EXPO_PUBLIC_CARTO === '1';
const GOOGLE_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY ?? '';
/** Tile z=13 do centro de São José dos Campos (miniaturas). */
const Z = 13,
  X = 2051,
  Y = 4651;
const fill = (url: string) =>
  url.replace('{z}', String(Z)).replace('{x}', String(X)).replace('{y}', String(Y)).replace('{s}', 'a').replace('{r}', '');

const ALL: Omit<TileProvider, 'preview'>[] = [
  {
    id: 'osm',
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM_ATTR,
    maxZoom: 19,
    dark: false,
  },
  {
    id: 'esri',
    label: 'Esri ruas',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: `Mapa © Esri · dados ${OSM_ATTR}`,
    maxZoom: 19,
    dark: false,
  },
  {
    id: 'esri_sat',
    label: 'Satélite (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagens © Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
    dark: true,
  },
  {
    id: 'carto_light',
    label: 'Carto claro',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: `${OSM_ATTR} · © <a href="https://carto.com/attributions">CARTO</a>`,
    maxZoom: 20,
    dark: false,
  },
  {
    id: 'carto_dark',
    label: 'Carto escuro',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: `${OSM_ATTR} · © <a href="https://carto.com/attributions">CARTO</a>`,
    maxZoom: 20,
    dark: true,
  },
  {
    id: 'google',
    label: 'Google Maps',
    url: `https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=${GOOGLE_KEY}`,
    attribution: 'Mapa © Google',
    maxZoom: 20,
    dark: false,
  },
];

export const MAP_PROVIDERS: TileProvider[] = ALL.filter(
  (p) => (p.id !== 'google' || !!GOOGLE_KEY) && (!p.id.startsWith('carto_') || CARTO_ON),
).map((p) => ({ ...p, preview: fill(p.url) }));

/** "Automático" segue o tema: OSM no claro, Carto escuro no escuro (só se o Carto estiver ligado; senão OSM). */
export function resolveProvider(choice: string | null | undefined, darkTheme: boolean): TileProvider {
  const id = !choice || choice === 'auto' ? (darkTheme ? 'carto_dark' : 'osm') : choice;
  return MAP_PROVIDERS.find((p) => p.id === id) ?? MAP_PROVIDERS[0]!;
}

/** Ordem de tentativa: o escolhido, depois OSM e Esri como reserva (se o escolhido falhar). */
export function providerChain(chosen: TileProvider): TileProvider[] {
  const fallback = MAP_PROVIDERS.filter((p) => (p.id === 'osm' || p.id === 'esri') && p.id !== chosen.id);
  return [chosen, ...fallback];
}

/** US43 — com economia de dados, zoom máximo menor (menos tiles baixados). */
export const DATA_SAVER_MAX_ZOOM = 16;

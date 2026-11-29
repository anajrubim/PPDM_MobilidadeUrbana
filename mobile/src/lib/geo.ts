export type LatLng = { latitude: number; longitude: number };

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type DistanceUnits = 'km' | 'mi';
export const METERS_PER_MILE = 1609.344;
export const FEET_PER_METER = 3.28084;

/** US40 — unidade escolhida nas Preferências (o PreferencesProvider atualiza). */
let currentUnits: DistanceUnits = 'km';
export const setDistanceUnits = (u: DistanceUnits) => {
  currentUnits = u;
};
export const distanceUnits = () => currentUnits;

/** Distância legível: 350 m, 1,2 km, 12 km — ou, em milhas (US40): 820 ft, 0,8 mi, 12 mi. */
export function formatDistance(meters: number, units: DistanceUnits = currentUnits): string {
  if (units === 'mi') {
    const ft = meters * FEET_PER_METER;
    if (ft < 1000) return `${Math.round(ft)} ft`;
    const mi = meters / METERS_PER_MILE;
    return `${mi.toFixed(mi < 10 ? 1 : 0).replace('.', ',')} mi`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0).replace('.', ',')} km`;
}

export const toLatLng = (p: [number, number] | { lat: number; lng: number }): LatLng =>
  Array.isArray(p) ? { latitude: p[0], longitude: p[1] } : { latitude: p.lat, longitude: p.lng };

/**
 * Pontos usados para enquadrar o mapa. A posição do usuário só entra quando está perto do resto
 * (até `maxUserKm`): com o GPS em outra cidade o mapa virava um continente e a rota sumia.
 */
export function framingPoints(others: LatLng[], user?: LatLng | null, maxUserKm = 30): LatLng[] {
  if (!user) return others;
  if (others.length === 0) return [user];
  const c = {
    latitude: others.reduce((a, p) => a + p.latitude, 0) / others.length,
    longitude: others.reduce((a, p) => a + p.longitude, 0) / others.length,
  };
  return distanceM(user, c) <= maxUserKm * 1000 ? [...others, user] : others;
}

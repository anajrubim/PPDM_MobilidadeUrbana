import { Platform } from 'react-native';
import { upload } from './api';
import { nativeFilePart } from './file-part';
import type { StopPhoto } from './types';

/** E-02 — lado maior e qualidade da foto enviada (a API ainda re-encoda e remove EXIF). */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.7;

/** Novo tamanho mantendo a proporção, com o lado maior ≤ `max`. */
export function fitWithin(w: number, h: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  if (w <= max && h <= max) return { width: w, height: h };
  const k = max / Math.max(w, h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

/** Escolhe (câmera ou galeria), reduz e devolve a URI local da foto pronta para enviar. */
export async function pickPhoto(source: 'camera' | 'library'): Promise<{ uri: string } | null> {
  const ImagePicker = await import('expo-image-picker');
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Permita o uso da câmera para fotografar o ponto');
  }
  const opts = { mediaTypes: ['images' as const], quality: 1, exif: false };
  const r = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const asset = r.canceled ? null : r.assets[0];
  if (!asset) return null;
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const size = fitWithin(asset.width || PHOTO_MAX_SIDE, asset.height || PHOTO_MAX_SIDE);
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (size.width !== asset.width) ctx.resize({ width: size.width });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
  return { uri: out.uri };
}

/** Envia a foto do ponto (multipart, campo "photo"). `kind: 'damage'` também abre uma denúncia. */
export async function uploadStopPhoto(
  stopId: number,
  uri: string,
  opts: { kind: 'photo' | 'damage'; description?: string; position?: { latitude: number; longitude: number } | null },
): Promise<StopPhoto> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    form.append('photo', blob, 'foto.jpg');
  } else {
    form.append('photo', await nativeFilePart(uri));
  }
  form.append('kind', opts.kind);
  if (opts.description) form.append('description', opts.description);
  if (opts.position) {
    form.append('lat', String(opts.position.latitude));
    form.append('lng', String(opts.position.longitude));
  }
  return upload<StopPhoto>(`/stops/${stopId}/photos`, form);
}

import { Platform, Share } from 'react-native';
import { api } from './api';
import type { EmergencyContact, LocationShare } from './types';

/** G-04 — tempo do link de localização criado pelo botão de emergência. */
export const EMERGENCY_SHARE_MIN = 120;

export function emergencyMessage(name: string, url: string, contact: EmergencyContact | null, context?: string): string {
  const first = name.split(' ')[0] ?? name;
  const hello = contact ? `${contact.name.split(' ')[0]}, ` : '';
  return `${hello}EMERGÊNCIA: ${first} pediu ajuda pelo Mobilidade Urbana.${context ? ` ${context}.` : ''} Localização em tempo real (2 h): ${url}`;
}

/**
 * RF61 — cria um link de localização (US29, 2 h) e abre a folha de compartilhamento com a mensagem pronta.
 * Nada é enviado automaticamente: a pessoa escolhe o app e o contato.
 */
export async function triggerEmergency(opts: {
  name: string;
  position: { latitude: number; longitude: number };
  lineId?: number | null;
  destStopId?: number | null;
  context?: string;
}): Promise<'shared' | 'copied' | 'dismissed'> {
  const [contact, share] = await Promise.all([
    api.get<EmergencyContact | null>('/me/emergency-contact').catch(() => null),
    api.post<LocationShare>('/me/shares', {
      lat: opts.position.latitude,
      lng: opts.position.longitude,
      lineId: opts.lineId ?? null,
      destStopId: opts.destStopId ?? null,
      durationMin: EMERGENCY_SHARE_MIN,
    }),
  ]);
  const message = emergencyMessage(opts.name, share.url ?? '', contact, opts.context);
  if (Platform.OS === 'web') {
    const nav = (
      globalThis as { navigator?: { share?: (d: object) => Promise<void>; clipboard?: { writeText: (t: string) => Promise<void> } } }
    ).navigator;
    if (nav?.share) {
      try {
        await nav.share({ title: 'Emergência', text: message });
        return 'shared';
      } catch {
        /* cancelado: copia */
      }
    }
    await nav?.clipboard?.writeText(message).catch(() => undefined);
    return 'copied';
  }
  const r = await Share.share({ message, title: 'Emergência' });
  return r.action === Share.dismissedAction ? 'dismissed' : 'shared';
}

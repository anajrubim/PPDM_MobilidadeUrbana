import * as Speech from 'expo-speech';
import { isAvailable } from './capabilities';

/** RF62 — leitura em voz alta (pt-BR). */
export function speak(text: string): void {
  if (!text.trim() || !isAvailable('tts')) return;
  try {
    Speech.stop();
    Speech.speak(text, { language: 'pt-BR', rate: 1.0 });
  } catch {
    /* sem voz disponível */
  }
}

export function stopSpeaking(): void {
  try {
    Speech.stop();
  } catch {
    /* ignora */
  }
}

/** Texto falado de uma previsão: "Linha 232 chega em 5 minutos". */
export function arrivalPhrase(lineCode: string, inMin: number | null | undefined): string {
  if (inMin == null) return `Linha ${lineCode} sem previsão.`;
  if (inMin <= 0) return `Linha ${lineCode} chegando agora.`;
  return `Linha ${lineCode} chega em ${inMin} ${inMin === 1 ? 'minuto' : 'minutos'}.`;
}

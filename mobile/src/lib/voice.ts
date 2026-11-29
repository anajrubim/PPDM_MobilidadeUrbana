import { Platform } from 'react-native';
import { isAvailable } from './capabilities';

/** US46 — comandos de voz. Função pura (testada): o que a pessoa disse → o que o app faz. */
export type VoiceCommand =
  | { kind: 'line'; code: string }
  | { kind: 'stop'; query: string }
  | { kind: 'plan'; destination: string }
  | { kind: 'search'; text: string };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[.,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const NUMBERS: Record<string, string> = {
  zero: '0',
  um: '1',
  uma: '1',
  dois: '2',
  duas: '2',
  tres: '3',
  quatro: '4',
  cinco: '5',
  seis: '6',
  sete: '7',
  oito: '8',
  nove: '9',
  dez: '10',
};

export function parseVoiceCommand(raw: string): VoiceCommand {
  const text = raw.trim();
  const n = norm(text);
  if (!n) return { kind: 'search', text: '' };
  // "linha 232", "abrir linha 175 b", "ônibus 08"
  const line =
    /^(?:abrir |abre |ver |mostrar )?(?:a )?(?:linha|onibus) ([a-z0-9]+(?: ?[a-z])?)$/.exec(n) ?? /^(?:linha|onibus) (.+)$/.exec(n);
  if (line) {
    const code = line[1]!
      .split(' ')
      .map((w) => NUMBERS[w] ?? w)
      .join('')
      .toUpperCase();
    return { kind: 'line', code };
  }
  // "como chegar em/no/na/ao shopping colinas", "ir para o terminal"
  const plan = /^(?:como (?:chego|chegar|ir)|quero ir|ir|me leva|rota) (?:ate |para |pra |em |no |na |ao |a )?(?:o |a |os |as )?(.+)$/.exec(
    n,
  );
  if (plan) return { kind: 'plan', destination: text.split(/\s+/).slice(-plan[1]!.split(' ').length).join(' ') };
  // "ponto praça da matriz", "parada terminal"
  const stop = /^(?:ponto|parada|ponto de onibus)(?: de| do| da)? (.+)$/.exec(n);
  if (stop) return { kind: 'stop', query: text.split(/\s+/).slice(-stop[1]!.split(' ').length).join(' ') };
  return { kind: 'search', text };
}

type Rec = {
  start: () => void;
  stop: () => void;
  abort?: () => void;
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onend: (() => void) | null;
};

export const voiceAvailable = () => isAvailable('voice');

/**
 * Ouve uma frase em pt-BR e devolve o texto. APK: expo-speech-recognition; navegador: Web Speech API.
 * Sem suporte: rejeita (as telas nem mostram o botão nesse caso).
 */
export async function listenOnce(): Promise<string> {
  if (!voiceAvailable()) throw new Error('Busca por voz indisponível');
  if (Platform.OS === 'web') {
    const W = globalThis as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition!;
    return new Promise((resolve, reject) => {
      const r = new Ctor();
      r.lang = 'pt-BR';
      r.interimResults = false;
      let done = false;
      r.onresult = (e) => {
        done = true;
        resolve(e.results[0]?.[0]?.transcript ?? '');
      };
      r.onerror = (e) => reject(e);
      r.onend = () => {
        if (!done) resolve('');
      };
      r.start();
    });
  }
  const mod = await import('expo-speech-recognition');
  const { ExpoSpeechRecognitionModule } = mod;
  const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (!perm.granted) throw new Error('Permita o uso do microfone para buscar por voz');
  return new Promise((resolve, reject) => {
    let text = '';
    const subs = [
      ExpoSpeechRecognitionModule.addListener('result', (e: { results: { transcript: string }[]; isFinal: boolean }) => {
        text = e.results[0]?.transcript ?? text;
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e: { message?: string }) => {
        subs.forEach((s) => s.remove());
        reject(new Error(e.message ?? 'Não entendi. Tente de novo.'));
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        subs.forEach((s) => s.remove());
        resolve(text);
      }),
    ];
    ExpoSpeechRecognitionModule.start({ lang: 'pt-BR', interimResults: false, maxAlternatives: 1 });
  });
}

import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * ADR-007 — recursos nativos variam entre APK, Expo Go e navegador. Cada tela pergunta aqui se o recurso existe
 * e mostra a alternativa quando não existe (ex.: digitar o código do ponto em vez de ler o QR).
 */
export type Capability = 'camera' | 'imagePicker' | 'voice' | 'brightness' | 'lightSensor' | 'tts' | 'share' | 'haptics';

/** Rodando dentro do Expo Go (sem módulos nativos extras, como o reconhecimento de fala). */
export const isExpoGo = Constants.executionEnvironment === 'storeClient';

function hasWebSpeechRecognition(): boolean {
  const w = globalThis as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

function hasNativeModule(name: string): boolean {
  try {
    const mod = (globalThis as unknown as { expo?: { modules?: Record<string, unknown> } }).expo?.modules;
    return !!mod?.[name];
  } catch {
    return false;
  }
}

export function isAvailable(c: Capability, platform: string = Platform.OS): boolean {
  switch (c) {
    case 'camera':
    case 'imagePicker':
      // Navegador: câmera via getUserMedia (precisa HTTPS ou localhost); celular: sempre
      return platform !== 'web' || (typeof navigator !== 'undefined' && !!navigator.mediaDevices);
    case 'voice':
      if (platform === 'web') return hasWebSpeechRecognition();
      return !isExpoGo && hasNativeModule('ExpoSpeechRecognition');
    case 'brightness':
    case 'lightSensor':
      // Sensor de luz e brilho do app: só Android nativo
      return platform === 'android';
    case 'tts':
      return platform !== 'web' || typeof speechSynthesis !== 'undefined';
    case 'share':
    case 'haptics':
      return platform !== 'web';
  }
}

export const UNAVAILABLE_REASON: Record<Capability, string> = {
  camera: 'A câmera não está disponível neste aparelho ou navegador.',
  imagePicker: 'A galeria não está disponível aqui.',
  voice: 'A busca por voz funciona no app instalado (APK) e no Chrome. No Expo Go ela fica oculta.',
  brightness: 'O ajuste automático de brilho funciona no app instalado no Android.',
  lightSensor: 'O sensor de luz só existe no Android.',
  tts: 'A leitura em voz alta não está disponível neste navegador.',
  share: 'Compartilhar não está disponível no navegador.',
  haptics: 'Vibração indisponível.',
};

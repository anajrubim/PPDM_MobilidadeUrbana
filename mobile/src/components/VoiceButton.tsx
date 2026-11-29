import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable } from 'react-native';
import { api } from '../lib/api';
import { notify } from '../lib/dialog';
import { OFFLINE_PATHS } from '../lib/offline';
import { cached } from '../lib/query';
import { useTheme } from '../lib/theme';
import type { LineSummary } from '../lib/types';
import { listenOnce, parseVoiceCommand, voiceAvailable } from '../lib/voice';
import { Icon } from './Icon';

/**
 * US46 — microfone nas buscas. "linha 232" abre a linha; "ponto <nome>" busca a parada; "como chegar em <lugar>"
 * abre o planejador; o resto vira o texto da busca. Sem suporte (Expo Go), o botão não aparece.
 */
export function VoiceButton({ onText, context }: { onText: (text: string) => void; context: 'lines' | 'stops' | 'place' }) {
  const theme = useTheme();
  const [listening, setListening] = useState(false);
  if (!voiceAvailable()) return null;

  const run = async () => {
    setListening(true);
    try {
      const said = await listenOnce();
      if (!said.trim()) return;
      void api.post('/usage', { kind: 'voice_search' }).catch(() => undefined);
      const cmd = parseVoiceCommand(said);
      if (cmd.kind === 'line') {
        const all =
          cached<LineSummary[]>(OFFLINE_PATHS.lines) ??
          (await api.get<LineSummary[]>(`/lines?q=${encodeURIComponent(cmd.code)}`).catch(() => []));
        const line = all.find((l) => l.code.toUpperCase() === cmd.code);
        if (line && context !== 'place') router.push(`/lines/${line.id}`);
        else onText(cmd.code);
      } else if (cmd.kind === 'stop') {
        if (context === 'lines') router.push(`/stops?q=${encodeURIComponent(cmd.query)}`);
        else onText(cmd.query);
      } else if (cmd.kind === 'plan') {
        if (context === 'place') onText(cmd.destination);
        else router.push(`/plan?toQuery=${encodeURIComponent(cmd.destination)}`);
      } else onText(cmd.text);
    } catch (e) {
      notify('Busca por voz', e instanceof Error ? e.message : 'Não entendi. Tente de novo.');
    } finally {
      setListening(false);
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listening ? 'Ouvindo…' : 'Buscar por voz'}
      hitSlop={10}
      onPress={() => void run()}
      disabled={listening}
      style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
    >
      {listening ? <ActivityIndicator color={theme.colors.primary} /> : <Icon name="mic" size={20} color={theme.colors.primary} />}
    </Pressable>
  );
}

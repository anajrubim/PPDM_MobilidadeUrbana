import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, Empty, ErrorNote, Loading, Pill, Screen, SectionTitle, SuccessNote, T, TextArea } from '../components/ui';
import { api, errorText } from '../lib/api';
import { dayLabel } from '../lib/format';
import { queryClient, useApi } from '../lib/query';
import type { Suggestion } from '../lib/types';

const CATEGORIES: { key: Suggestion['category']; label: string }[] = [
  { key: 'app', label: 'Aplicativo' },
  { key: 'line', label: 'Linhas e horários' },
  { key: 'stop', label: 'Pontos de parada' },
  { key: 'other', label: 'Outro' },
];
const TONE = { received: 'blue', in_review: 'amber', done: 'green', dismissed: 'red' } as const;

/** RF43 — sugestão de melhoria; RF42 — confirmação com protocolo e acompanhamento do status. */
export default function Suggestions() {
  const list = useApi<Suggestion[]>('/me/suggestions');
  const [category, setCategory] = useState<Suggestion['category'] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Suggestion | null>(null);

  const send = async () => {
    if (!category) return setError('Escolha o assunto');
    if (message.trim().length < 10) return setError('Escreva pelo menos 10 caracteres');
    setBusy(true);
    setError(null);
    try {
      const s = await api.post<Suggestion>('/me/suggestions', { category, message: message.trim() });
      setSent(s);
      setMessage('');
      setCategory(null);
      await queryClient.invalidateQueries({ queryKey: ['me', 'suggestions'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Sugestões" subtitle="Ajude a melhorar o transporte e o app">
      {sent && <SuccessNote message={`Recebemos sua sugestão. Protocolo ${sent.protocol}. Você será avisado quando houver resposta.`} />}
      <Card style={{ gap: 10 }}>
        <T v="label">Assunto</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {CATEGORIES.map((c) => (
            <Chip key={c.key} label={c.label} active={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </View>
        <TextArea
          label="Sua sugestão"
          value={message}
          onChangeText={setMessage}
          max={1000}
          placeholder="Ex.: mais horários da linha 232 aos sábados de manhã"
        />
        {error && <ErrorNote message={error} />}
        <Button title="Enviar sugestão" icon="lightbulb" onPress={() => void send()} loading={busy} />
        <T v="caption">Sugestões aceitas e implementadas valem 20 pontos.</T>
      </Card>

      <SectionTitle>Minhas sugestões</SectionTitle>
      {list.isLoading && <Loading />}
      {list.data?.length === 0 && (
        <Empty icon="lightbulb" title="Nenhuma sugestão enviada" text="As que você enviar aparecem aqui com o status." />
      )}
      {list.data?.map((s) => (
        <Card key={s.id} style={{ marginBottom: 8, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T v="mono">{s.protocol}</T>
            <Pill label={s.statusLabel} tone={TONE[s.status]} />
          </View>
          <T v="caption">
            {s.categoryLabel} · {dayLabel(s.createdAt)}
          </T>
          <T v="small" numberOfLines={3}>
            {s.message}
          </T>
        </Card>
      ))}
    </Screen>
  );
}

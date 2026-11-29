import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, Empty, ErrorNote, Loading, Pill, Screen, SuccessNote, T } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { ask } from '../../lib/dialog';
import { RECHARGE_OPTIONS } from '../../lib/cards';
import { formatMoney } from '../../lib/format';
import { queryClient, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { TransportCard } from '../../lib/types';

/** US49 — cartões de transporte: saldo e recarga simulada. Só o final do número fica guardado. */
export default function Cards() {
  const theme = useTheme();
  const cards = useApi<TransportCard[]>('/me/cards');
  const [open, setOpen] = useState<string | null>(null);
  const [amount, setAmount] = useState(2000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const recharge = async (c: TransportCard) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const r = await api.post<TransportCard>(`/me/cards/${c.id}/recharge`, { amountCents: amount });
      setOk(`Recarga simulada de ${formatMoney(amount)}. Novo saldo: ${formatMoney(r.balanceCents)}.`);
      setOpen(null);
      await queryClient.invalidateQueries({ queryKey: ['me', 'cards'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = (c: TransportCard) =>
    ask('Remover cartão?', `${c.label} (${c.numberMasked}) sai da sua conta.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.del(`/me/cards/${c.id}`);
            await queryClient.invalidateQueries({ queryKey: ['me', 'cards'] });
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);

  const list = cards.data ?? [];
  return (
    <Screen title="Cartões de transporte" subtitle="Saldo e recarga">
      <View style={{ backgroundColor: theme.colors.amberTint, borderRadius: 12, padding: 12, marginBottom: 12 }}>
        <T v="small" color={theme.colors.amberDeep}>
          Demonstração — nenhum valor é cobrado. O saldo e a recarga são simulados.
        </T>
      </View>
      {cards.isLoading && <Loading />}
      {cards.error && !cards.data && <ErrorNote message={errorText(cards.error)} onRetry={() => void cards.refetch()} />}
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {cards.data && list.length === 0 && (
        <Empty icon="card" title="Nenhum cartão" text="Adicione seu cartão escaneando o código de barras ou digitando o número." />
      )}
      {list.map((c) => (
        <Card key={c.id} style={{ marginBottom: 10, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <T v="h3">{c.label}</T>
              <T v="mono">{c.numberMasked}</T>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T v="caption">Saldo</T>
              <T v="h2" color={theme.colors.primary}>
                {formatMoney(c.balanceCents)}
              </T>
            </View>
          </View>
          {c.simulated && <Pill label="Saldo simulado" tone="amber" />}
          {open === c.id ? (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {RECHARGE_OPTIONS.map((v) => (
                  <Chip key={v} label={formatMoney(v)} active={amount === v} onPress={() => setAmount(v)} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title={`Recarregar ${formatMoney(amount)}`}
                  icon="card"
                  onPress={() => void recharge(c)}
                  loading={busy}
                  style={{ flex: 1 }}
                />
                <Button title="Cancelar" variant="ghost" onPress={() => setOpen(null)} />
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Recarregar" icon="plus" variant="secondary" onPress={() => setOpen(c.id)} style={{ flex: 1 }} />
              <Button title="Remover" icon="trash" variant="ghost" onPress={() => remove(c)} />
            </View>
          )}
        </Card>
      ))}
      <Button
        title="Adicionar cartão"
        icon="plus"
        onPress={() => router.push('/cards/new')}
        disabled={list.length >= 5}
        style={{ marginTop: 8 }}
      />
      {list.length >= 5 && (
        <T v="caption" center style={{ marginTop: 6 }}>
          Máximo de 5 cartões por conta.
        </T>
      )}
    </Screen>
  );
}

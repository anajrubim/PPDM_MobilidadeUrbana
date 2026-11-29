import { useState } from 'react';
import { View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { Button, Card, ErrorNote, Field, Loading, SuccessNote, T } from '../../components/ui';
import type { AdminFareZone } from '../../lib/admin-types';
import { api, errorText } from '../../lib/api';
import { formatMoney, parseMoney } from '../../lib/format';
import { queryClient, useApi } from '../../lib/query';

/** US41 — zonas tarifárias (tarifa = maior zona da viagem; baldeação em 2 h sem custo extra). */
export default function AdminFares() {
  const zones = useApi<AdminFareZone[]>('/admin/fares');
  const [edit, setEdit] = useState<{ id?: number; code: string; name: string; fare: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const save = async () => {
    if (!edit) return;
    const cents = parseMoney(edit.fare);
    if (cents == null || cents <= 0) return setError('Tarifa inválida (ex.: 5,90)');
    setBusy(true);
    setError(null);
    try {
      const body = { code: edit.code.trim().toUpperCase(), name: edit.name.trim(), fareCents: cents };
      if (edit.id) await api.put(`/admin/fares/${edit.id}`, body);
      else await api.post('/admin/fares', body);
      setOk('Zona salva. O custo no planejador já usa o novo valor.');
      setEdit(null);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['fares'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell
      title="Tarifas"
      subtitle="Zonas e valores da passagem"
      actions={<Button title="Nova" icon="plus" onPress={() => setEdit({ code: '', name: '', fare: '' })} />}
    >
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {edit && (
        <Card style={{ gap: 10, marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ width: 110 }}>
              <Field
                label="Código"
                value={edit.code}
                onChangeText={(t) => setEdit({ ...edit, code: t })}
                autoCapitalize="characters"
                maxLength={4}
              />
            </View>
            <View style={{ flex: 1, minWidth: 180 }}>
              <Field label="Nome" value={edit.name} onChangeText={(t) => setEdit({ ...edit, name: t })} maxLength={60} />
            </View>
            <View style={{ width: 140 }}>
              <Field
                label="Tarifa (R$)"
                value={edit.fare}
                onChangeText={(t) => setEdit({ ...edit, fare: t })}
                keyboardType="decimal-pad"
                inputMode="decimal"
                maxLength={8}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Salvar" icon="check" onPress={() => void save()} loading={busy} style={{ flex: 1 }} />
            <Button title="Cancelar" variant="ghost" onPress={() => setEdit(null)} />
          </View>
        </Card>
      )}
      {zones.isLoading && <Loading />}
      {zones.data?.map((z) => (
        <Card key={z.id} style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <T v="h2" style={{ width: 40 }}>
              {z.code}
            </T>
            <View style={{ flex: 1 }}>
              <T v="h3">{z.name}</T>
              <T v="small">{z.stopsCount} paradas</T>
            </View>
            <T v="h3">{formatMoney(z.fareCents)}</T>
            <Button
              title="Editar"
              variant="ghost"
              onPress={() => setEdit({ id: z.id, code: z.code, name: z.name, fare: (z.fareCents / 100).toFixed(2).replace('.', ',') })}
            />
          </View>
        </Card>
      ))}
      <T v="caption" style={{ marginTop: 8 }}>
        Regra: a tarifa da viagem é a da maior zona entre as paradas usadas; baldeações em até 2 horas não pagam de novo.
      </T>
    </AdminShell>
  );
}

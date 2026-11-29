import { useMemo, useState } from 'react';
import { Image, Platform, TextInput, View } from 'react-native';
import { AdminShell } from '../../../components/admin/AdminShell';
import { Confirm } from '../../../components/admin/Confirm';
import { DataList } from '../../../components/admin/DataList';
import { Icon } from '../../../components/Icon';
import { TransitMap, type MapPoint } from '../../../components/map';
import { Button, Card, Chip, ErrorNote, Field, Loading, SuccessNote, T } from '../../../components/ui';
import { fetchText, openPrintable, shareDataUrl } from '../../../lib/admin-files';
import type { AdminFareZone, AdminStop } from '../../../lib/admin-types';
import { api, errorText } from '../../../lib/api';
import { queryClient, useApi } from '../../../lib/query';
import { useTheme } from '../../../lib/theme';

type Draft = { id?: number; code: string; name: string; lat: string; lng: string; zoneId: number | null };
const blank: Draft = { code: '', name: '', lat: '', lng: '', zoneId: null };

/** US33 — paradas: cadastro com posição no mapa (toque) e QR por parada (C-07: compartilhar PNG ou imprimir vários). */
export default function AdminStops() {
  const theme = useTheme();
  const [q, setQ] = useState('');
  const stops = useApi<AdminStop[]>(`/admin/stops${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`, { keepPrevious: true });
  const zones = useApi<AdminFareZone[]>('/admin/fares');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [del, setDel] = useState<AdminStop | null>(null);
  const [qr, setQr] = useState<{ stop: AdminStop; png: string; url: string } | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const points = useMemo<MapPoint[]>(() => {
    const list: MapPoint[] = (stops.data ?? []).map((s) => ({
      id: String(s.id),
      coord: { latitude: s.lat, longitude: s.lng },
      kind: 'stop' as const,
      label: `${s.code} · ${s.name}`,
    }));
    const lat = Number(draft?.lat);
    const lng = Number(draft?.lng);
    if (draft && Number.isFinite(lat) && Number.isFinite(lng) && draft.lat && draft.lng)
      list.push({ id: 'draft', coord: { latitude: lat, longitude: lng }, kind: 'highlight', label: draft.name || 'Nova parada' });
    return list;
  }, [stops.data, draft]);

  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: ['admin'] }), queryClient.invalidateQueries({ queryKey: ['stops'] })]);

  const save = async () => {
    if (!draft) return;
    const lat = Number(draft.lat.replace(',', '.'));
    const lng = Number(draft.lng.replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      return setError('Toque no mapa ou informe latitude e longitude válidas');
    setBusy(true);
    setError(null);
    try {
      const body = { code: draft.code.trim(), name: draft.name.trim(), lat, lng, zoneId: draft.zoneId };
      if (draft.id) await api.put(`/admin/stops/${draft.id}`, body);
      else await api.post('/admin/stops', body);
      setOk(draft.id ? 'Parada atualizada.' : 'Parada criada.');
      setDraft(null);
      await refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try {
      await api.del(`/admin/stops/${del.id}`);
      setOk('Parada excluída.');
      await refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setDel(null);
    }
  };

  const showQr = async (s: AdminStop) => {
    try {
      const r = await api.get<{ url: string; pngDataUrl: string }>(`/admin/stops/${s.id}/qr?format=json`);
      setQr({ stop: s, png: r.pngDataUrl, url: r.url });
    } catch (e) {
      setError(errorText(e));
    }
  };
  const printMany = async () => {
    try {
      const html = await fetchText(`/admin/stops/qr-sheet?ids=${picked.join(',')}`);
      await openPrintable('qr-paradas.html', html);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <AdminShell
      title="Paradas"
      subtitle={stops.data ? `${stops.data.length} paradas` : undefined}
      actions={<Button title="Nova" icon="plus" onPress={() => setDraft({ ...blank })} />}
    >
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {draft && (
        <Card style={{ gap: 10, marginBottom: 12 }}>
          <T v="h3">{draft.id ? 'Editar parada' : 'Nova parada'}</T>
          <Field
            label="Código"
            value={draft.code}
            onChangeText={(t) => setDraft({ ...draft, code: t })}
            autoCapitalize="characters"
            maxLength={12}
          />
          <Field label="Nome" value={draft.name} onChangeText={(t) => setDraft({ ...draft, name: t })} maxLength={80} />
          <TransitMap
            height={240}
            points={points}
            onMapPress={(c) => setDraft({ ...draft, lat: c.latitude.toFixed(6), lng: c.longitude.toFixed(6) })}
          />
          <T v="caption">Toque no mapa para posicionar a parada.</T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Latitude"
                value={draft.lat}
                onChangeText={(t) => setDraft({ ...draft, lat: t })}
                keyboardType="numbers-and-punctuation"
                inputMode="decimal"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label="Longitude"
                value={draft.lng}
                onChangeText={(t) => setDraft({ ...draft, lng: t })}
                keyboardType="numbers-and-punctuation"
                inputMode="decimal"
              />
            </View>
          </View>
          <T v="label">Zona tarifária</T>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Chip label="Sem zona" active={draft.zoneId == null} onPress={() => setDraft({ ...draft, zoneId: null })} />
            {zones.data?.map((z) => (
              <Chip
                key={z.id}
                label={`${z.code} · ${z.name}`}
                active={draft.zoneId === z.id}
                onPress={() => setDraft({ ...draft, zoneId: z.id })}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Salvar"
              icon="check"
              onPress={() => void save()}
              loading={busy}
              disabled={!draft.code.trim() || draft.name.trim().length < 2}
              style={{ flex: 1 }}
            />
            <Button title="Cancelar" variant="ghost" onPress={() => setDraft(null)} />
          </View>
        </Card>
      )}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 12,
          paddingHorizontal: 12,
          backgroundColor: theme.colors.surface,
          marginBottom: 10,
        }}
      >
        <Icon name="search" size={18} color={theme.colors.textFaint} />
        <TextInput
          accessibilityLabel="Buscar parada"
          value={q}
          onChangeText={setQ}
          placeholder="Código ou nome"
          placeholderTextColor={theme.colors.textFaint}
          style={{ flex: 1, paddingVertical: 11, color: theme.colors.text }}
        />
      </View>
      {picked.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <Button title={`Imprimir QR de ${picked.length}`} icon="qr" onPress={() => void printMany()} />
          <Button title="Limpar seleção" variant="ghost" onPress={() => setPicked([])} />
        </View>
      )}
      {stops.isLoading && <Loading />}
      {stops.data && (
        <DataList
          rows={stops.data}
          keyOf={(s) => s.id}
          columns={[
            { key: 'code', label: 'Código', render: (s) => <T v="mono">{s.code}</T> },
            {
              key: 'name',
              label: 'Nome',
              flex: 3,
              render: (s) => (
                <T v="body" numberOfLines={2}>
                  {s.name}
                </T>
              ),
            },
            { key: 'zone', label: 'Zona', render: (s) => <T v="small">{zones.data?.find((z) => z.id === s.zoneId)?.code ?? '—'}</T> },
            { key: 'lines', label: 'Linhas', render: (s) => <T v="small">{String(s.linesCount)}</T> },
          ]}
          rowActions={(s) => (
            <>
              <Button title="QR" variant="ghost" onPress={() => void showQr(s)} />
              <Button
                title={picked.includes(s.id) ? '✓' : '+'}
                variant="ghost"
                onPress={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))}
              />
              <Button
                title="Editar"
                variant="ghost"
                onPress={() => setDraft({ id: s.id, code: s.code, name: s.name, lat: String(s.lat), lng: String(s.lng), zoneId: s.zoneId })}
              />
              <Button title="Excluir" variant="ghost" onPress={() => setDel(s)} />
            </>
          )}
        />
      )}

      <Confirm
        visible={!!del}
        title="Excluir parada?"
        message={del ? `${del.code} · ${del.name}. Paradas usadas por alguma linha não podem ser excluídas.` : ''}
        confirmLabel="Excluir"
        destructive
        busy={busy}
        onCancel={() => setDel(null)}
        onConfirm={() => void remove()}
      />
      <Confirm
        visible={!!qr}
        title={qr ? `QR do ponto ${qr.stop.code}` : ''}
        message={qr?.url}
        confirmLabel={Platform.OS === 'web' ? 'Baixar PNG' : 'Compartilhar PNG'}
        onCancel={() => setQr(null)}
        onConfirm={() => qr && void shareDataUrl(`qr-${qr.stop.code}.png`, qr.png)}
      >
        {qr && (
          <Image
            source={{ uri: qr.png }}
            style={{ width: 220, height: 220, alignSelf: 'center' }}
            accessibilityLabel={`QR Code do ponto ${qr.stop.name}`}
          />
        )}
        {qr && Platform.OS === 'web' && (
          <Button
            title="Imprimir"
            icon="file"
            variant="secondary"
            onPress={() => void fetchText(`/admin/stops/qr-sheet?ids=${qr.stop.id}`).then((h) => openPrintable('qr.html', h))}
          />
        )}
      </Confirm>
    </AdminShell>
  );
}

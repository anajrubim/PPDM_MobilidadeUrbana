import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Modal, Pressable, View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { Button, Card, Chip, ErrorNote, LineBadge, Loading, Pill, Segment, SuccessNote, T } from '../../components/ui';
import type { ModPhoto, ModReport } from '../../lib/admin-types';
import { api, errorText } from '../../lib/api';
import { dayLabel } from '../../lib/format';
import { queryClient, useApi } from '../../lib/query';
import type { Suggestion } from '../../lib/types';

type Tab = 'reports' | 'photos' | 'suggestions';
const REPORT_NEXT: { status: ModReport['status']; label: string }[] = [
  { status: 'in_review', label: 'Em análise' },
  { status: 'resolved', label: 'Resolver' },
  { status: 'dismissed', label: 'Arquivar' },
];
const SUG_NEXT: { status: Suggestion['status']; label: string }[] = [
  { status: 'in_review', label: 'Em análise' },
  { status: 'done', label: 'Implementada' },
  { status: 'dismissed', label: 'Recusar' },
];
const TONE: Record<string, 'blue' | 'amber' | 'green' | 'red' | 'purple'> = {
  received: 'blue',
  in_review: 'amber',
  resolved: 'green',
  done: 'green',
  dismissed: 'purple',
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
};

/** C-06 — moderação de denúncias, fotos e sugestões. Mudar o status avisa o autor e credita pontos (US57). */
export default function AdminModeration() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'photos' ? 'photos' : params.tab === 'suggestions' ? 'suggestions' : 'reports');
  const [filter, setFilter] = useState<string | null>(tab === 'photos' ? 'pending' : null);
  const reports = useApi<ModReport[]>(tab === 'reports' ? `/admin/moderation/reports${filter ? `?status=${filter}` : ''}` : null);
  const photos = useApi<ModPhoto[]>(tab === 'photos' ? `/admin/moderation/photos${filter ? `?status=${filter}` : ''}` : null);
  const suggestions = useApi<Suggestion[]>(
    tab === 'suggestions' ? `/admin/moderation/suggestions${filter ? `?status=${filter}` : ''}` : null,
  );
  const [zoom, setZoom] = useState<ModPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const change = async (kind: Tab, id: string, status: string) => {
    setError(null);
    try {
      const r = await api.patch<{ pointsAwarded?: number }>(`/admin/moderation/${kind}/${id}`, { status });
      setOk(`Status atualizado. O autor foi avisado${r.pointsAwarded ? ` e ganhou ${r.pointsAwarded} pontos` : ''}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const filters: Record<Tab, { key: string | null; label: string }[]> = {
    reports: [
      { key: null, label: 'Todas' },
      { key: 'received', label: 'Recebidas' },
      { key: 'in_review', label: 'Em análise' },
      { key: 'resolved', label: 'Resolvidas' },
      { key: 'dismissed', label: 'Arquivadas' },
    ],
    photos: [
      { key: 'pending', label: 'Aguardando' },
      { key: 'approved', label: 'Aprovadas' },
      { key: 'rejected', label: 'Recusadas' },
      { key: null, label: 'Todas' },
    ],
    suggestions: [
      { key: null, label: 'Todas' },
      { key: 'received', label: 'Recebidas' },
      { key: 'in_review', label: 'Em análise' },
      { key: 'done', label: 'Implementadas' },
      { key: 'dismissed', label: 'Recusadas' },
    ],
  };
  const q = tab === 'reports' ? reports : tab === 'photos' ? photos : suggestions;

  return (
    <AdminShell title="Moderação" subtitle="Denúncias, fotos e sugestões">
      <Segment
        options={[
          { key: 'reports', label: 'Denúncias' },
          { key: 'photos', label: 'Fotos' },
          { key: 'suggestions', label: 'Sugestões' },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setFilter(t === 'photos' ? 'pending' : null);
        }}
      />
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {filters[tab].map((f) => (
          <Chip key={f.label} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </View>
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {q.isLoading && <Loading />}
      {q.error && !q.data && <ErrorNote message={errorText(q.error)} />}

      {tab === 'reports' &&
        (reports.data?.length === 0 ? (
          <T v="small">Nenhuma denúncia.</T>
        ) : (
          reports.data?.map((r) => (
            <Card key={r.id} style={{ marginBottom: 8, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {r.line && <LineBadge code={r.line.code} color={r.line.color} size="sm" />}
                <T v="h3" style={{ flex: 1 }}>
                  {r.categoryLabel}
                </T>
                <Pill label={r.statusLabel} tone={TONE[r.status] ?? 'blue'} />
              </View>
              <T v="caption">
                {r.protocol} · {dayLabel(r.createdAt)} · {r.people} {r.people === 1 ? 'pessoa' : 'pessoas'}
                {r.stop ? ` · ponto ${r.stop.name}` : ''}
                {r.author ? ` · ${r.author}` : ''}
              </T>
              {r.description ? <T v="small">{r.description}</T> : null}
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {REPORT_NEXT.filter((n) => n.status !== r.status).map((n) => (
                  <Button
                    key={n.status}
                    title={n.label}
                    variant={n.status === 'resolved' ? 'success' : 'secondary'}
                    onPress={() => void change('reports', r.id, n.status)}
                  />
                ))}
              </View>
            </Card>
          ))
        ))}

      {tab === 'photos' &&
        (photos.data?.length === 0 ? (
          <T v="small">Nenhuma foto.</T>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {photos.data?.map((p) => (
              <Card key={p.id} style={{ width: 300, maxWidth: '100%', flexGrow: 1, gap: 6 }}>
                <Pressable accessibilityRole="imagebutton" accessibilityLabel="Ampliar foto" onPress={() => setZoom(p)}>
                  {p.imageDataUrl ? (
                    <Image source={{ uri: p.imageDataUrl }} style={{ width: '100%', height: 180, borderRadius: 8 }} resizeMode="cover" />
                  ) : (
                    <T v="small">Imagem indisponível</T>
                  )}
                </Pressable>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <T v="h3" style={{ flex: 1 }} numberOfLines={1}>
                    {p.stop.code} · {p.stop.name}
                  </T>
                  <Pill label={p.kind === 'damage' ? 'Dano' : 'Foto'} tone={p.kind === 'damage' ? 'red' : 'blue'} />
                </View>
                <T v="caption">
                  {dayLabel(p.createdAt)}
                  {p.author ? ` · ${p.author}` : ''}
                </T>
                {p.description ? <T v="small">{p.description}</T> : null}
                {p.status === 'pending' ? (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Button
                      title="Aprovar"
                      icon="check"
                      variant="success"
                      onPress={() => void change('photos', p.id, 'approved')}
                      style={{ flex: 1 }}
                    />
                    <Button
                      title="Recusar"
                      variant="secondary"
                      onPress={() => void change('photos', p.id, 'rejected')}
                      style={{ flex: 1 }}
                    />
                  </View>
                ) : (
                  <Pill label={p.status === 'approved' ? 'Aprovada' : 'Recusada'} tone={TONE[p.status] ?? 'blue'} />
                )}
              </Card>
            ))}
          </View>
        ))}

      {tab === 'suggestions' &&
        (suggestions.data?.length === 0 ? (
          <T v="small">Nenhuma sugestão.</T>
        ) : (
          suggestions.data?.map((s) => (
            <Card key={s.id} style={{ marginBottom: 8, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="mono" style={{ flex: 1 }}>
                  {s.protocol}
                </T>
                <Pill label={s.statusLabel} tone={TONE[s.status] ?? 'blue'} />
              </View>
              <T v="caption">
                {s.categoryLabel} · {dayLabel(s.createdAt)}
                {s.author ? ` · ${s.author}` : ''}
              </T>
              <T v="small">{s.message}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {SUG_NEXT.filter((n) => n.status !== s.status).map((n) => (
                  <Button
                    key={n.status}
                    title={n.label}
                    variant={n.status === 'done' ? 'success' : 'secondary'}
                    onPress={() => void change('suggestions', s.id, n.status)}
                  />
                ))}
              </View>
            </Card>
          ))
        ))}

      <Modal visible={!!zoom} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar"
          onPress={() => setZoom(null)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', padding: 16 }}
        >
          {zoom?.imageDataUrl && (
            <Image source={{ uri: zoom.imageDataUrl }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />
          )}
        </Pressable>
      </Modal>
    </AdminShell>
  );
}

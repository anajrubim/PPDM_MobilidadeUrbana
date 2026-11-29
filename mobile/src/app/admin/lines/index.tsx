import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { AdminShell } from '../../../components/admin/AdminShell';
import { DataList } from '../../../components/admin/DataList';
import { Icon } from '../../../components/Icon';
import { Button, Chip, ErrorNote, LineBadge, Loading, Pill, SuccessNote, T } from '../../../components/ui';
import type { AdminLine } from '../../../lib/admin-types';
import { errorText } from '../../../lib/api';
import { SERVICE_LABEL } from '../../../lib/format';
import { useApi } from '../../../lib/query';
import { useTheme } from '../../../lib/theme';

/** US33 — linhas: busca, filtros (situação, tipo, arquivadas), nova linha e importação. */
export default function AdminLines() {
  const theme = useTheme();
  const { done } = useLocalSearchParams<{ done?: string }>();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'inactive' | 'archived'>('all');
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (status === 'archived') params.set('archived', 'true');
  else if (status !== 'all') params.set('status', status);
  const lines = useApi<AdminLine[]>(`/admin/lines?${params.toString()}`, { keepPrevious: true });

  return (
    <AdminShell
      title="Linhas"
      subtitle={lines.data ? `${lines.data.length} linhas` : undefined}
      actions={<Button title="Nova" icon="plus" onPress={() => router.push('/admin/lines/new')} />}
    >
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
        }}
      >
        <Icon name="search" size={18} color={theme.colors.textFaint} />
        <TextInput
          accessibilityLabel="Buscar linha"
          value={q}
          onChangeText={setQ}
          placeholder="Número, nome, origem ou destino"
          placeholderTextColor={theme.colors.textFaint}
          style={{ flex: 1, paddingVertical: 11, color: theme.colors.text, fontFamily: theme.font.medium }}
        />
      </View>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginVertical: 12 }}>
        <Chip label="Todas" active={status === 'all'} onPress={() => setStatus('all')} />
        <Chip label="Ativas" active={status === 'active'} onPress={() => setStatus('active')} />
        <Chip label="Inativas" active={status === 'inactive'} onPress={() => setStatus('inactive')} />
        <Chip label="Arquivadas" active={status === 'archived'} onPress={() => setStatus('archived')} />
        <Button title="Importar CSV" icon="upload" variant="ghost" onPress={() => router.push('/admin/import')} />
      </View>
      {done && <SuccessNote message={done === 'archived' ? 'Linha arquivada: o histórico foi preservado.' : 'Linha excluída.'} />}
      {lines.isLoading && <Loading />}
      {lines.error && !lines.data && <ErrorNote message={errorText(lines.error)} onRetry={() => void lines.refetch()} />}
      {lines.data && (
        <DataList
          rows={lines.data}
          keyOf={(l) => l.id}
          onPress={(l) => (l.archivedAt ? undefined : router.push(`/admin/lines/${l.id}`))}
          empty="Nenhuma linha com esses filtros."
          columns={[
            {
              key: 'line',
              label: 'Linha',
              flex: 3,
              render: (l) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <LineBadge code={l.code} color={l.color} size="sm" />
                  <T v="h3" numberOfLines={1} style={{ flex: 1, fontSize: 14 }}>
                    {l.name}
                  </T>
                </View>
              ),
            },
            { key: 'type', label: 'Tipo', render: (l) => <T v="small">{SERVICE_LABEL[l.serviceType]}</T> },
            {
              key: 'hours',
              label: 'Horário',
              render: (l) => <T v="small">{`${l.firstDeparture}–${l.lastDeparture} · ${l.headwayMin} min`}</T>,
              flex: 1.5,
            },
            { key: 'stops', label: 'Paradas', render: (l) => <T v="small">{String(l.stopsCount)}</T>, hideOnCard: true },
            {
              key: 'status',
              label: 'Situação',
              render: (l) => (
                <Pill
                  label={l.archivedAt ? 'Arquivada' : l.status === 'active' ? 'Ativa' : 'Inativa'}
                  tone={l.archivedAt ? 'purple' : l.status === 'active' ? 'green' : 'red'}
                />
              ),
            },
          ]}
        />
      )}
    </AdminShell>
  );
}

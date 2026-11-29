import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AdminShell } from '../../../components/admin/AdminShell';
import { Confirm } from '../../../components/admin/Confirm';
import { LineForm, valuesOf } from '../../../components/admin/LineForm';
import { Button, ErrorNote, Loading, SuccessNote, T } from '../../../components/ui';
import type { AdminLineDetail, LineImpact } from '../../../lib/admin-types';
import { api, errorText } from '../../../lib/api';
import { queryClient, useApi } from '../../../lib/query';

/** US33 — editar linha; excluir mostra o impacto: sem referências apaga, com referências arquiva (histórico preservado). */
export default function EditLine() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const line = useApi<AdminLineDetail>(`/admin/lines/${id}`);
  const [impact, setImpact] = useState<LineImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const l = line.data;

  const askDelete = async () => {
    setError(null);
    try {
      setImpact(await api.get<LineImpact>(`/admin/lines/${id}/impact`));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const doDelete = async () => {
    setBusy(true);
    try {
      const r = await api.del<{ result: 'deleted' | 'archived' }>(`/admin/lines/${id}`);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['lines'] });
      setImpact(null);
      router.replace({ pathname: '/admin/lines', params: { done: r.result } });
    } catch (e) {
      setError(errorText(e));
      setImpact(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell
      title={l ? `Linha ${l.code}` : 'Linha'}
      subtitle={l?.name}
      actions={l && !l.archivedAt ? <Button title="Excluir" icon="trash" variant="danger" onPress={() => void askDelete()} /> : undefined}
    >
      {line.isLoading && <Loading />}
      {line.error && !l && <ErrorNote message={errorText(line.error)} />}
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {l?.archivedAt && (
        <T v="body">Linha arquivada em {new Date(l.archivedAt).toLocaleDateString('pt-BR')}. Não aparece mais para os usuários.</T>
      )}
      {l && !l.archivedAt && (
        <LineForm
          key={l.updatedAt}
          initial={valuesOf(l)}
          initialStops={l.stops}
          submitLabel="Salvar alterações"
          onSubmit={async (body) => {
            await api.put(`/admin/lines/${id}`, body);
            await queryClient.invalidateQueries({ queryKey: ['admin'] });
            await queryClient.invalidateQueries({ queryKey: ['lines'] });
            setOk('Linha atualizada. O app dos usuários recebe a mudança na próxima consulta.');
          }}
        />
      )}
      <Confirm
        visible={!!impact}
        title={impact?.action === 'archive' ? 'Arquivar linha?' : 'Excluir linha?'}
        message={
          impact?.action === 'archive'
            ? 'A linha tem dados ligados a ela. Ela será arquivada: some para os usuários, mas o histórico é preservado e os alertas de chegada são desligados (com aviso aos donos).'
            : 'Nenhum dado depende desta linha. Ela será excluída definitivamente.'
        }
        confirmLabel={impact?.action === 'archive' ? 'Arquivar' : 'Excluir'}
        destructive
        busy={busy}
        onCancel={() => setImpact(null)}
        onConfirm={() => void doDelete()}
      >
        {impact && impact.total > 0 && (
          <View style={{ gap: 2 }}>
            <T v="small">Favoritas: {impact.favorites}</T>
            <T v="small">Viagens no histórico: {impact.trips}</T>
            <T v="small">Avaliações: {impact.ratings}</T>
            <T v="small">Denúncias: {impact.reports}</T>
            <T v="small">Alertas de chegada: {impact.proximity}</T>
            <T v="small">Avisos de serviço: {impact.alerts}</T>
          </View>
        )}
      </Confirm>
    </AdminShell>
  );
}

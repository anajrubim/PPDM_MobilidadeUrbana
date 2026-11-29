import { useState } from 'react';
import { View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { Confirm } from '../../components/admin/Confirm';
import { LinePicker } from '../../components/admin/LinePicker';
import { Button, Card, ErrorNote, Field, LineBadge, Loading, Pill, Segment, SuccessNote, T, TextArea } from '../../components/ui';
import { brDateTimeToIso, isoToBr } from '../../lib/admin-forms';
import type { Maintenance } from '../../lib/admin-types';
import { api, errorText } from '../../lib/api';
import { queryClient, useApi } from '../../lib/query';

type Draft = { id?: number; lineId: number | null; title: string; message: string; start: string; end: string };
const STATE_LABEL = { upcoming: 'Programada', active: 'Em andamento', ended: 'Encerrada' } as const;
const STATE_TONE = { upcoming: 'blue', active: 'amber', ended: 'purple' } as const;

function defaults(): Draft {
  const now = Date.now();
  const start = new Date(now + 24 * 3600_000).toISOString();
  const end = new Date(now + 28 * 3600_000).toISOString();
  return {
    lineId: null,
    title: 'Manutenção programada',
    message: 'A linha não circula neste período.',
    start: isoToBr(start),
    end: isoToBr(end),
  };
}

/** US38 — manutenções: a linha some do planejador e da simulação no período; quem favorita é avisado. */
export default function AdminMaintenance() {
  const [state, setState] = useState<'upcoming' | 'active' | 'ended'>('upcoming');
  const list = useApi<Maintenance[]>(`/admin/maintenance?state=${state}`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [del, setDel] = useState<Maintenance | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const save = async () => {
    if (!draft) return;
    const startsAt = brDateTimeToIso(draft.start);
    const endsAt = brDateTimeToIso(draft.end);
    if (!draft.lineId) return setError('Escolha a linha');
    if (!startsAt || !endsAt) return setError('Datas no formato dd/mm/aaaa hh:mm');
    if (Date.parse(endsAt) <= Date.parse(startsAt)) return setError('O fim precisa ser depois do início');
    setBusy(true);
    setError(null);
    try {
      const body = { lineId: draft.lineId, title: draft.title.trim(), message: draft.message.trim(), startsAt, endsAt };
      const r = draft.id
        ? await api.put<{ warnings: string[] }>(`/admin/maintenance/${draft.id}`, body)
        : await api.post<{ warnings: string[] }>('/admin/maintenance', body);
      setOk(r.warnings.length ? `Salva. Atenção: ${r.warnings.join(' ')}` : 'Manutenção salva. Quem favorita a linha será avisado.');
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['lines'] });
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
      await api.del(`/admin/maintenance/${del.id}`);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      setOk('Manutenção removida.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setDel(null);
    }
  };

  return (
    <AdminShell
      title="Manutenções"
      subtitle="Períodos em que a linha não circula"
      actions={<Button title="Nova" icon="plus" onPress={() => setDraft(defaults())} />}
    >
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      {draft && (
        <Card style={{ gap: 10, marginBottom: 14 }}>
          <T v="h3">{draft.id ? 'Editar manutenção' : 'Nova manutenção'}</T>
          <T v="label">Linha</T>
          <LinePicker value={draft.lineId} onChange={(id) => setDraft({ ...draft, lineId: id })} />
          <Field label="Título" value={draft.title} onChangeText={(t) => setDraft({ ...draft, title: t })} maxLength={120} />
          <TextArea label="Mensagem" value={draft.message} onChangeText={(t) => setDraft({ ...draft, message: t })} max={600} />
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ flex: 1, minWidth: 200 }}>
              <Field
                label="Início (dd/mm/aaaa hh:mm)"
                value={draft.start}
                onChangeText={(t) => setDraft({ ...draft, start: t })}
                keyboardType="numbers-and-punctuation"
                maxLength={16}
              />
            </View>
            <View style={{ flex: 1, minWidth: 200 }}>
              <Field
                label="Fim (dd/mm/aaaa hh:mm)"
                value={draft.end}
                onChangeText={(t) => setDraft({ ...draft, end: t })}
                keyboardType="numbers-and-punctuation"
                maxLength={16}
              />
            </View>
          </View>
          <T v="caption">Horário de Brasília. Durante o período a linha não aparece no planejador nem no “ao vivo”.</T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Salvar" icon="check" onPress={() => void save()} loading={busy} style={{ flex: 1 }} />
            <Button title="Cancelar" variant="ghost" onPress={() => setDraft(null)} />
          </View>
        </Card>
      )}
      <Segment
        options={[
          { key: 'upcoming', label: 'Próximas' },
          { key: 'active', label: 'Ativas' },
          { key: 'ended', label: 'Encerradas' },
        ]}
        value={state}
        onChange={setState}
      />
      {list.isLoading && <Loading />}
      {list.data?.length === 0 && (
        <T v="small">Nenhuma manutenção {state === 'upcoming' ? 'programada' : state === 'active' ? 'em andamento' : 'encerrada'}.</T>
      )}
      {list.data?.map((m) => (
        <Card key={m.id} style={{ marginBottom: 8, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <LineBadge code={m.line.code} color={m.line.color} size="sm" />
            <T v="h3" style={{ flex: 1 }}>
              {m.title}
            </T>
            <Pill label={STATE_LABEL[m.state]} tone={STATE_TONE[m.state]} />
          </View>
          <T v="small">
            {isoToBr(m.startsAt)} até {isoToBr(m.endsAt)}
            {m.author ? ` · por ${m.author}` : ''}
          </T>
          <T v="small">{m.message}</T>
          {m.state !== 'ended' && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title="Editar"
                icon="pencil"
                variant="secondary"
                onPress={() =>
                  setDraft({
                    id: m.id,
                    lineId: m.line.id,
                    title: m.title,
                    message: m.message,
                    start: isoToBr(m.startsAt),
                    end: isoToBr(m.endsAt),
                  })
                }
              />
              <Button title="Remover" icon="trash" variant="ghost" onPress={() => setDel(m)} />
            </View>
          )}
        </Card>
      ))}
      <Confirm
        visible={!!del}
        title="Remover manutenção?"
        message={del ? `${del.title} — linha ${del.line.code}` : ''}
        confirmLabel="Remover"
        destructive
        busy={busy}
        onCancel={() => setDel(null)}
        onConfirm={() => void remove()}
      />
    </AdminShell>
  );
}

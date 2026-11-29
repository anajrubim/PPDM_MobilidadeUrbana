import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { Confirm } from '../../components/admin/Confirm';
import { LinePicker } from '../../components/admin/LinePicker';
import { Icon } from '../../components/Icon';
import { Button, Card, ErrorNote, Field, Loading, SectionTitle, Segment, SuccessNote, T, TextArea } from '../../components/ui';
import type { Announcement } from '../../lib/admin-types';
import { api, errorText } from '../../lib/api';
import { dayLabel } from '../../lib/format';
import { queryClient, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';

/** US37 — comunicado em massa: público (todos ou quem favorita uma linha), prévia do cartão, contagem e confirmação. */
export default function AdminAnnouncements() {
  const theme = useTheme();
  const history = useApi<Announcement[]>('/admin/announcements');
  const [audience, setAudience] = useState<'all' | 'line_favorites'>('all');
  const [lineId, setLineId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Contagem de destinatários sempre que o público muda
  useEffect(() => {
    if (audience === 'line_favorites' && !lineId) return;
    let alive = true;
    void api
      .post<{ recipients: number }>('/admin/announcements/preview', { audience, lineId })
      .then((r) => alive && setCount(r.recipients))
      .catch(() => alive && setCount(null));
    return () => {
      alive = false;
    };
  }, [audience, lineId]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ recipients: number }>('/admin/announcements', {
        audience,
        lineId: audience === 'all' ? null : lineId,
        title: title.trim(),
        message: message.trim(),
      });
      setOk(`Comunicado enviado para ${r.recipients} ${r.recipients === 1 ? 'pessoa' : 'pessoas'}.`);
      setTitle('');
      setMessage('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const valid = title.trim().length >= 3 && message.trim().length >= 3 && (audience === 'all' || !!lineId);
  const shownCount = audience === 'line_favorites' && !lineId ? null : count;
  return (
    <AdminShell title="Comunicados" subtitle="Notificação para os usuários do app">
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      <Card style={{ gap: 10 }}>
        <T v="label">Público</T>
        <Segment
          options={[
            { key: 'all', label: 'Todos os usuários' },
            { key: 'line_favorites', label: 'Quem favorita uma linha' },
          ]}
          value={audience}
          onChange={setAudience}
        />
        {audience === 'line_favorites' && <LinePicker value={lineId} onChange={(id) => setLineId(id)} />}
        <Field label="Título" value={title} onChangeText={setTitle} maxLength={120} />
        <TextArea label="Mensagem" value={message} onChangeText={setMessage} max={600} placeholder="Texto simples, sem HTML" />
        <T v="label">Prévia</T>
        <View style={{ flexDirection: 'row', gap: 10, backgroundColor: theme.colors.tint, borderRadius: 12, padding: 12 }}>
          <Icon name="megaphone" size={20} color={theme.colors.primary} />
          <View style={{ flex: 1 }}>
            <T v="h3">{title || 'Título do comunicado'}</T>
            <T v="small">{message || 'A mensagem aparece aqui.'}</T>
          </View>
        </View>
        <T v="small">
          {shownCount == null ? 'Calculando destinatários…' : `${shownCount} ${shownCount === 1 ? 'destinatário' : 'destinatários'}`}
        </T>
        <Button title="Enviar comunicado" icon="megaphone" onPress={() => setConfirm(true)} disabled={!valid} />
        <T v="caption">Limite de 10 comunicados por hora.</T>
      </Card>

      <SectionTitle>Histórico</SectionTitle>
      {history.isLoading && <Loading />}
      {history.data?.length === 0 && <T v="small">Nenhum comunicado enviado ainda.</T>}
      {history.data?.map((a) => (
        <Card key={a.id} style={{ marginBottom: 8, gap: 4 }}>
          <T v="h3">{a.title}</T>
          <T v="small">{a.message}</T>
          <T v="caption">
            {dayLabel(a.createdAt)} · {a.audience === 'all' ? 'Todos' : `Favoritas da linha ${a.line?.code ?? '?'}`} · {a.recipients}{' '}
            destinatários{a.author ? ` · ${a.author}` : ''}
          </T>
        </Card>
      ))}
      <Confirm
        visible={confirm}
        title="Enviar comunicado?"
        message={`Será enviado para ${shownCount ?? '?'} ${shownCount === 1 ? 'pessoa' : 'pessoas'}. Não dá para desfazer.`}
        confirmLabel="Enviar"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void send()}
      />
    </AdminShell>
  );
}

import { useState } from 'react';
import { View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { DataList } from '../../components/admin/DataList';
import { Button, ErrorNote, Field, Loading, T } from '../../components/ui';
import type { AuditEntry } from '../../lib/admin-types';
import { api, errorText } from '../../lib/api';
import { useApi } from '../../lib/query';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Resumo legível dos detalhes (sem dados sensíveis: a API já não grava senha, token, código ou número de cartão). */
const detailText = (d: unknown) =>
  d && typeof d === 'object'
    ? Object.entries(d as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' · ')
    : '';

/** RF63 — trilha de auditoria com filtros (quem, ação, período) e paginação. */
export default function AdminAudit() {
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState('');
  const [more, setMore] = useState<AuditEntry[]>([]);
  const [next, setNext] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const page = useApi<AuditEntry[]>(`/admin/audit?limit=50${applied}`);

  const apply = () => {
    const p = new URLSearchParams();
    if (actor.trim()) p.set('actor', actor.trim());
    if (action.trim()) p.set('action', action.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) p.set('from', from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) p.set('to', to);
    setApplied(p.toString() ? `&${p.toString()}` : '');
    setMore([]);
    setNext(undefined);
  };

  const loadMore = async () => {
    const all = [...(page.data ?? []), ...more];
    const before = next ?? all.at(-1)?.id;
    if (!before) return;
    try {
      const r = await api.page<AuditEntry[], { nextBefore: number | null }>(`/admin/audit?limit=50${applied}&before=${before}`);
      setMore((m) => [...m, ...r.data]);
      setNext(r.meta.nextBefore);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const rows = [...(page.data ?? []), ...more];
  return (
    <AdminShell title="Auditoria" subtitle="Quem fez o quê e quando">
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Field label="Pessoa (nome ou e-mail)" value={actor} onChangeText={setActor} autoCapitalize="none" />
        </View>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Field label="Ação (ex.: line., auth.)" value={action} onChangeText={setAction} autoCapitalize="none" />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="De (AAAA-MM-DD)" value={from} onChangeText={setFrom} keyboardType="numbers-and-punctuation" maxLength={10} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="Até (AAAA-MM-DD)" value={to} onChangeText={setTo} keyboardType="numbers-and-punctuation" maxLength={10} />
        </View>
      </View>
      <Button title="Filtrar" icon="search" onPress={apply} style={{ marginVertical: 10 }} />
      {error && <ErrorNote message={error} />}
      {page.isLoading && <Loading />}
      {page.data && (
        <DataList
          rows={rows}
          keyOf={(a) => a.id}
          empty="Nenhum registro com esses filtros."
          columns={[
            { key: 'when', label: 'Quando', render: (a) => <T v="small">{fmt(a.createdAt)}</T> },
            {
              key: 'who',
              label: 'Quem',
              flex: 1.5,
              render: (a) => (
                <T v="small" numberOfLines={1}>
                  {a.actor?.email ?? 'sistema'}
                </T>
              ),
            },
            { key: 'action', label: 'Ação', flex: 1.5, render: (a) => <T v="mono">{a.action}</T> },
            {
              key: 'details',
              label: 'Detalhes',
              flex: 3,
              render: (a) => (
                <T v="caption" numberOfLines={3}>
                  {detailText(a.details) || `${a.entity}${a.entityId ? ` ${a.entityId}` : ''}`}
                </T>
              ),
            },
          ]}
        />
      )}
      {rows.length >= 50 && next !== null && (
        <Button title="Carregar mais" variant="secondary" onPress={() => void loadMore()} style={{ marginTop: 10 }} />
      )}
    </AdminShell>
  );
}

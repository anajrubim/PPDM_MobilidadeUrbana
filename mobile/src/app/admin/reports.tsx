import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { BarList } from '../../components/admin/charts/BarList';
import { Distribution } from '../../components/admin/charts/Distribution';
import { LineChart } from '../../components/admin/charts/LineChart';
import { KpiGrid } from '../../components/admin/Kpi';
import { Button, Card, Chip, ErrorNote, Field, Loading, Segment, SuccessNote } from '../../components/ui';
import { fetchText, reportFileName, shareText } from '../../lib/admin-files';
import { periodRange } from '../../lib/admin-forms';
import type { RatingsReport, UsageReport } from '../../lib/admin-types';
import { errorText } from '../../lib/api';
import { useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';

const PERIODS = [7, 30, 90] as const;

/** US35/RF37 — relatórios de uso e de avaliações com gráficos; US36 — exportar CSV/JSON. */
export default function AdminReports() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<'usage' | 'ratings'>(params.tab === 'ratings' ? 'ratings' : 'usage');
  const [days, setDays] = useState<number | 'custom'>(30);
  const [custom, setCustom] = useState(periodRange(30));
  const range = days === 'custom' ? custom : periodRange(days);
  const validCustom = /^\d{4}-\d{2}-\d{2}$/.test(custom.from) && /^\d{4}-\d{2}-\d{2}$/.test(custom.to) && custom.from <= custom.to;
  const q = days === 'custom' && !validCustom ? null : `from=${range.from}&to=${range.to}`;
  const usage = useApi<UsageReport>(tab === 'usage' && q ? `/admin/reports/usage?${q}` : null);
  const ratings = useApi<RatingsReport>(tab === 'ratings' && q ? `/admin/reports/ratings?${q}` : null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const two = width >= 900;

  const exportAs = async (format: 'csv' | 'json') => {
    if (!q) return;
    setError(null);
    try {
      const kind = tab === 'usage' ? 'uso' : 'avaliacoes';
      const body = await fetchText(`/admin/reports/${tab}?${q}&format=${format}`);
      const name = reportFileName(kind, new Date(), format);
      await shareText(name, body, format === 'csv' ? 'text/csv' : 'application/json');
      setOk(`Relatório exportado: ${name}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const grid = (items: React.ReactNode[]) => (
    <View style={{ flexDirection: two ? 'row' : 'column', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>
      {items.map((it, i) => (
        <Card key={i} style={{ flexBasis: two ? '48%' : 'auto', flexGrow: 1 }}>
          {it}
        </Card>
      ))}
    </View>
  );

  const u = usage.data;
  const r = ratings.data;
  return (
    <AdminShell
      title="Relatórios"
      subtitle={`${range.from.split('-').reverse().join('/')} a ${range.to.split('-').reverse().join('/')}`}
      actions={
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Button title="CSV" icon="download" variant="secondary" onPress={() => void exportAs('csv')} />
          {width >= 600 && <Button title="JSON" variant="ghost" onPress={() => void exportAs('json')} />}
        </View>
      }
    >
      <Segment
        options={[
          { key: 'usage', label: 'Uso' },
          { key: 'ratings', label: 'Avaliações' },
        ]}
        value={tab}
        onChange={setTab}
      />
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {PERIODS.map((p) => (
          <Chip key={p} label={`${p} dias`} active={days === p} onPress={() => setDays(p)} />
        ))}
        <Chip label="Personalizado" active={days === 'custom'} onPress={() => setDays('custom')} />
      </View>
      {days === 'custom' && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 150 }}>
            <Field
              label="De (AAAA-MM-DD)"
              value={custom.from}
              onChangeText={(t) => setCustom({ ...custom, from: t })}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <Field
              label="Até (AAAA-MM-DD)"
              value={custom.to}
              onChangeText={(t) => setCustom({ ...custom, to: t })}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </View>
        </View>
      )}
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}

      {tab === 'usage' && (
        <>
          {usage.isLoading && <Loading />}
          {usage.error && !u && <ErrorNote message={errorText(usage.error)} />}
          {u && (
            <>
              <KpiGrid
                items={[
                  { label: 'Ativos 7 dias', value: String(u.kpis.active7), icon: 'users' },
                  { label: 'Ativos 30 dias', value: String(u.kpis.active30), icon: 'users' },
                  { label: 'Usuários cadastrados', value: String(u.kpis.users), icon: 'user' },
                  { label: 'Leituras de QR', value: String(u.kpis.qrScans), icon: 'qr' },
                  { label: 'Buscas por voz', value: String(u.kpis.voiceSearches), icon: 'mic' },
                  { label: 'Buscas de linhas', value: String(u.kpis.lineSearches), icon: 'search' },
                  {
                    label: 'Embarques bem-sucedidos',
                    value: u.kpis.boardingSuccessRate != null ? `${String(u.kpis.boardingSuccessRate).replace('.', ',')}%` : '—',
                    icon: 'check',
                    tone: theme.colors.green,
                  },
                  { label: 'Respostas de embarque', value: String(u.kpis.boardingFeedbacks), icon: 'bus' },
                ]}
              />
              {grid([
                <LineChart key="a" data={u.activeByDay} label="Usuários ativos por dia" />,
                <LineChart key="p" data={u.plansByDay} label="Planejamentos por dia" color={theme.colors.green} />,
                <LineChart key="s" data={u.signupsByDay} label="Cadastros por dia" color={theme.colors.amberDeep} />,
                <BarList
                  key="t"
                  label="Linhas mais vistas"
                  items={u.topLines.map((l) => ({
                    key: String(l.lineId),
                    label: `${l.code} · ${l.name}`,
                    value: l.views,
                    detail: `${l.searches} buscas · ${l.views} visualizações`,
                  }))}
                />,
              ])}
            </>
          )}
        </>
      )}

      {tab === 'ratings' && (
        <>
          {ratings.isLoading && <Loading />}
          {ratings.error && !r && <ErrorNote message={errorText(ratings.error)} />}
          {r && (
            <>
              <KpiGrid
                items={[
                  {
                    label: 'Média geral',
                    value: r.kpis.average != null ? r.kpis.average.toFixed(2).replace('.', ',') : '—',
                    icon: 'star',
                    tone: theme.colors.gold,
                  },
                  { label: 'Avaliações', value: String(r.kpis.ratings), icon: 'starfill' },
                  { label: 'Denúncias', value: String(r.kpis.reports), icon: 'flag', tone: theme.colors.red },
                ]}
              />
              {grid([
                <Distribution key="d" data={r.distribution} label="Distribuição das notas" />,
                <LineChart
                  key="w"
                  data={r.weekly.map((w) => ({ date: w.week, value: Math.round(w.average * 100) / 100 }))}
                  label="Média semanal"
                  color={theme.colors.gold}
                />,
                <BarList
                  key="worst"
                  label="Piores linhas"
                  format={(v) => v.toFixed(1).replace('.', ',')}
                  max={5}
                  items={r.worstLines.map((l) => ({
                    key: String(l.lineId),
                    label: `${l.code} · ${l.name}`,
                    value: l.average,
                    color: l.color,
                    detail: `${l.count} avaliações`,
                  }))}
                />,
                <BarList
                  key="cat"
                  label="Denúncias por categoria"
                  items={r.reportsByCategory.map((c) => ({ key: c.category, label: c.label, value: c.count, color: theme.colors.red }))}
                />,
                <BarList
                  key="all"
                  label="Média por linha"
                  format={(v) => v.toFixed(1).replace('.', ',')}
                  max={5}
                  items={r.byLine.map((l) => ({
                    key: `b${l.lineId}`,
                    label: `${l.code} · ${l.name}`,
                    value: l.average,
                    color: l.color,
                    detail: `${l.count} avaliações`,
                  }))}
                />,
              ])}
            </>
          )}
        </>
      )}
    </AdminShell>
  );
}

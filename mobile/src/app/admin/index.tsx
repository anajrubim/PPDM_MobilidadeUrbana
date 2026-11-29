import { router } from 'expo-router';
import { View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { KpiGrid } from '../../components/admin/Kpi';
import { Button, ErrorNote, Loading, SectionTitle } from '../../components/ui';
import { errorText } from '../../lib/api';
import type { AdminOverview } from '../../lib/admin-types';
import { useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';

/** US32 — visão geral do painel: indicadores e atalhos. */
export default function AdminHome() {
  const theme = useTheme();
  const o = useApi<AdminOverview>('/admin/overview', { refetchInterval: 60_000 });
  const k = o.data;
  return (
    <AdminShell title="Visão geral" subtitle="Indicadores da operação">
      {o.isLoading && <Loading />}
      {o.error && !k && <ErrorNote message={errorText(o.error)} onRetry={() => void o.refetch()} />}
      {k && (
        <KpiGrid
          items={[
            { label: 'Usuários ativos (7 dias)', value: String(k.active7), icon: 'users' },
            { label: 'Usuários ativos (30 dias)', value: String(k.active30), icon: 'users' },
            { label: 'Linhas ativas', value: String(k.activeLines), icon: 'bus', onPress: () => router.push('/admin/lines') },
            {
              label: 'Avaliação média',
              value: k.averageRating != null ? k.averageRating.toFixed(1).replace('.', ',') : '—',
              icon: 'star',
              tone: theme.colors.gold,
              onPress: () => router.push('/admin/reports?tab=ratings'),
            },
            {
              label: 'Denúncias abertas',
              value: String(k.openReports),
              icon: 'flag',
              tone: theme.colors.red,
              onPress: () => router.push('/admin/moderation'),
            },
            {
              label: 'Fotos aguardando',
              value: String(k.pendingPhotos),
              icon: 'camera',
              tone: theme.colors.amberDeep,
              onPress: () => router.push('/admin/moderation?tab=photos'),
            },
            {
              label: 'Sugestões abertas',
              value: String(k.openSuggestions),
              icon: 'lightbulb',
              onPress: () => router.push('/admin/moderation?tab=suggestions'),
            },
            {
              label: 'Manutenções programadas',
              value: String(k.upcomingMaintenance),
              icon: 'wrench',
              onPress: () => router.push('/admin/maintenance'),
            },
          ]}
        />
      )}
      <SectionTitle>Atalhos</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button title="Nova linha" icon="plus" onPress={() => router.push('/admin/lines/new')} />
        <Button title="Importar CSV" icon="upload" variant="secondary" onPress={() => router.push('/admin/import')} />
        <Button title="Enviar comunicado" icon="megaphone" variant="secondary" onPress={() => router.push('/admin/announcements')} />
        <Button title="Programar manutenção" icon="wrench" variant="secondary" onPress={() => router.push('/admin/maintenance')} />
        <Button title="Relatórios" icon="layers" variant="secondary" onPress={() => router.push('/admin/reports')} />
      </View>
    </AdminShell>
  );
}

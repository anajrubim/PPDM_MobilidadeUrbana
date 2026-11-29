import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Empty, ErrorNote, LineBadge, Loading, Screen, T } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { activeTripStore } from '../../lib/active-trip-store';
import { api, errorText } from '../../lib/api';
import { MAX_ROUTES, planFromRoute } from '../../lib/custom-routes';
import { formatDistance } from '../../lib/geo';
import { minutesLabel } from '../../lib/format';
import { useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { CustomRoute, LineDetail } from '../../lib/types';

/** US52 — rotas personalizadas: trechos de ônibus ou a pé entre as paradas escolhidas, tempo total e "Iniciar viagem". */
export default function MyRoutes() {
  const theme = useTheme();
  const routes = useApi<CustomRoute[]>('/me/routes');
  const [open, setOpen] = useState<string | null>(null);
  const detail = useApi<CustomRoute>(open ? `/me/routes/${open}` : null, { refetchInterval: 60_000 });
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const start = async (r: CustomRoute) => {
    setStarting(true);
    setError(null);
    try {
      const ids = [...new Set((r.segments ?? []).flatMap((s) => (s.type === 'bus' ? [s.line.id] : [])))];
      const details = await Promise.all(ids.map((id) => api.get<LineDetail>(`/lines/${id}`)));
      const plan = planFromRoute(r, new Map(details.map((d) => [d.id, d])));
      activeTripStore.set({
        plan,
        busLegs: (r.segments ?? []).flatMap((s) =>
          s.type === 'bus' ? [{ lineId: s.line.id, originStopId: s.fromStopId, destStopId: s.toStopId }] : [],
        ),
        walkMin: (r.segments ?? []).reduce((acc, s) => acc + (s.type === 'walk' ? s.durationMin : 0), 0),
        title: r.name,
      });
      router.push('/trip/active');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStarting(false);
    }
  };

  const list = routes.data ?? [];
  const d = detail.data;
  return (
    <Screen title="Minhas rotas" subtitle="Trajetos montados com as suas paradas">
      {routes.isLoading && <Loading />}
      {routes.error && !routes.data && <ErrorNote message={errorText(routes.error)} onRetry={() => void routes.refetch()} />}
      {routes.data && list.length === 0 && (
        <Empty
          icon="route"
          title="Nenhuma rota ainda"
          text="Monte um trajeto escolhendo as paradas em ordem (ex.: casa → terminal → trabalho)."
        />
      )}
      {error && <ErrorNote message={error} />}
      {list.map((r) => {
        const expanded = open === r.id;
        const names = new Map(r.stops.map((s) => [s.id, s.name]));
        return (
          <Card key={r.id} style={{ marginBottom: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rota ${r.name}`}
              onPress={() => setOpen(expanded ? null : r.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <Icon name="route" size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <T v="h3">{r.name}</T>
                <T v="small" numberOfLines={1}>
                  {r.stops.map((s) => s.name).join(' → ')}
                </T>
              </View>
              <Icon name={expanded ? 'chevrondown' : 'chevron'} size={18} color={theme.colors.textFaint} />
            </Pressable>
            {expanded && (
              <View style={{ marginTop: 12, gap: 8 }}>
                {detail.isLoading && <Loading />}
                {d?.id === r.id &&
                  d.segments?.map((s, i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      {s.type === 'bus' ? (
                        <LineBadge code={s.line.code} color={s.line.color} size="sm" />
                      ) : (
                        <Icon name="walk" size={18} color={theme.colors.textSoft} />
                      )}
                      <T v="small" style={{ flex: 1 }}>
                        {names.get(s.fromStopId)} → {names.get(s.toStopId)}
                        {s.type === 'bus'
                          ? ` · ${minutesLabel(s.rideMin)}${s.nextDepartures[0] ? ` · próximo às ${s.nextDepartures[0].at}` : ' · sem horário hoje'}`
                          : ` · a pé ${formatDistance(s.distanceM)} (${s.durationMin} min)${s.long ? ' · caminhada longa' : ''}`}
                      </T>
                    </View>
                  ))}
                {d?.id === r.id && d.totalMin != null && <T v="h3">Tempo total estimado: {minutesLabel(d.totalMin)}</T>}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    title="Iniciar viagem"
                    icon="play"
                    onPress={() => d && void start(d)}
                    loading={starting}
                    disabled={d?.id !== r.id}
                    style={{ flexGrow: 1 }}
                  />
                  <Button title="Editar" icon="pencil" variant="secondary" onPress={() => router.push(`/routes/edit?id=${r.id}`)} />
                </View>
              </View>
            )}
          </Card>
        );
      })}
      <Button
        title="Nova rota"
        icon="plus"
        onPress={() => router.push('/routes/edit')}
        disabled={list.length >= MAX_ROUTES}
        style={{ marginTop: 8 }}
      />
    </Screen>
  );
}

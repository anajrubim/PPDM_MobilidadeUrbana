import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { TransitMap, type MapPoint } from '../../components/map';
import { Button, Card, ErrorNote, Field, Loading, Screen, SectionTitle, T } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { MAX_ROUTE_STOPS, moveStop, routeError } from '../../lib/custom-routes';
import { ask } from '../../lib/dialog';
import { queryClient, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { CustomRoute, CustomRouteStop, StopSummary } from '../../lib/types';

/** US52 — criar/editar rota: nome, paradas em ordem (escolher na lista ou no mapa), reordenar e remover. */
export default function EditRoute() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useApi<CustomRoute>(id ? `/me/routes/${id}` : null);
  const all = useApi<StopSummary[]>('/stops?sort=name&limit=300');
  const [name, setName] = useState('');
  const [stops, setStops] = useState<CustomRouteStop[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!id);

  // Carrega a rota salva uma vez
  if (existing.data && !loaded) {
    setLoaded(true);
    setName(existing.data.name);
    setStops(existing.data.stops);
  }

  const add = (s: StopSummary | CustomRouteStop) => {
    if (stops.length >= MAX_ROUTE_STOPS) return setError(`No máximo ${MAX_ROUTE_STOPS} paradas`);
    if (stops.at(-1)?.id === s.id) return;
    setError(null);
    setStops([...stops, { id: s.id, code: s.code, name: s.name, lat: s.lat, lng: s.lng }]);
    setQ('');
  };

  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return (all.data ?? []).filter((s) => s.name.toLowerCase().includes(t) || s.code.toLowerCase() === t).slice(0, 8);
  }, [q, all.data]);

  const points = useMemo<MapPoint[]>(() => {
    const chosen = new Set(stops.map((s) => s.id));
    return (all.data ?? []).map((s) => ({
      id: String(s.id),
      coord: { latitude: s.lat, longitude: s.lng },
      kind: chosen.has(s.id) ? ('highlight' as const) : ('stop' as const),
      label: s.name,
      badge: chosen.has(s.id) ? String(stops.findIndex((x) => x.id === s.id) + 1) : undefined,
    }));
  }, [all.data, stops]);
  const path = useMemo(
    () =>
      stops.length > 1 ? [{ id: 'r', coords: stops.map((s) => ({ latitude: s.lat, longitude: s.lng })), color: theme.colors.primary }] : [],
    [stops, theme.colors.primary],
  );

  const save = async () => {
    const err = routeError(name, stops);
    if (err) return setError(err);
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), stopIds: stops.map((s) => s.id) };
      if (id) await api.put(`/me/routes/${id}`, body);
      else await api.post('/me/routes', body);
      await queryClient.invalidateQueries({ queryKey: ['me', 'routes'] });
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    ask('Excluir rota?', `A rota “${name}” será apagada.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.del(`/me/routes/${id}`);
            await queryClient.invalidateQueries({ queryKey: ['me', 'routes'] });
            router.back();
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);

  if (id && !loaded)
    return <Screen title="Editar rota">{existing.error ? <ErrorNote message={errorText(existing.error)} /> : <Loading />}</Screen>;

  return (
    <Screen title={id ? 'Editar rota' : 'Nova rota'} subtitle={`${stops.length}/${MAX_ROUTE_STOPS} paradas`}>
      <Field label="Nome da rota" value={name} onChangeText={setName} placeholder="Ex.: Casa → trabalho" maxLength={60} icon="route" />
      <TransitMap
        height={220}
        points={points}
        paths={path}
        onPointPress={(pid) => {
          const s = all.data?.find((x) => String(x.id) === pid);
          if (s) add(s);
        }}
      />
      <T v="caption" style={{ marginTop: 6 }}>
        Toque nas paradas do mapa na ordem do trajeto, ou busque pelo nome.
      </T>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 12,
          paddingHorizontal: 12,
          marginTop: 12,
          backgroundColor: theme.colors.surface,
        }}
      >
        <Icon name="search" size={18} color={theme.colors.textFaint} />
        <TextInput
          accessibilityLabel="Buscar parada para adicionar"
          value={q}
          onChangeText={setQ}
          placeholder="Adicionar parada pelo nome"
          placeholderTextColor={theme.colors.textFaint}
          style={{ flex: 1, paddingVertical: 11, color: theme.colors.text, fontFamily: theme.font.medium }}
        />
      </View>
      {found.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityLabel={`Adicionar ${s.name}`}
          onPress={() => add(s)}
          style={{ flexDirection: 'row', gap: 8, paddingVertical: 9, alignItems: 'center' }}
        >
          <Icon name="plus" size={16} color={theme.colors.primary} />
          <T v="body" style={{ flex: 1 }}>
            {s.name}
          </T>
          <T v="caption">{s.code}</T>
        </Pressable>
      ))}

      <SectionTitle>Paradas da rota</SectionTitle>
      {stops.length === 0 && <T v="small">Nenhuma parada ainda.</T>}
      {stops.map((s, i) => (
        <Card key={`${s.id}-${i}`} style={{ marginBottom: 6, paddingVertical: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T v="h3" color={theme.colors.primary} style={{ width: 22 }}>
              {i + 1}
            </T>
            <T v="body" style={{ flex: 1 }} numberOfLines={1}>
              {s.name}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Subir ${s.name}`}
              hitSlop={6}
              onPress={() => setStops(moveStop(stops, i, -1))}
              disabled={i === 0}
            >
              <View style={{ transform: [{ rotate: '180deg' }] }}>
                <Icon name="chevrondown" size={18} color={i === 0 ? theme.colors.border : theme.colors.text} />
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Descer ${s.name}`}
              hitSlop={6}
              onPress={() => setStops(moveStop(stops, i, 1))}
              disabled={i === stops.length - 1}
            >
              <Icon name="chevrondown" size={18} color={i === stops.length - 1 ? theme.colors.border : theme.colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remover ${s.name}`}
              hitSlop={6}
              onPress={() => setStops(stops.filter((_, k) => k !== i))}
            >
              <Icon name="trash" size={18} color={theme.colors.red} />
            </Pressable>
          </View>
        </Card>
      ))}

      {error && <ErrorNote message={error} />}
      <Button title="Salvar rota" icon="check" onPress={() => void save()} loading={busy} style={{ marginTop: 14 }} />
      {id && <Button title="Excluir rota" icon="trash" variant="danger" onPress={remove} style={{ marginTop: 8 }} />}
    </Screen>
  );
}

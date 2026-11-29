import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Icon, type IconName } from '../components/Icon';
import { TransitMap, type MapPoint } from '../components/map';
import { Button, Card, Chip, Empty, ErrorNote, Loading, Screen, T } from '../components/ui';
import { errorText } from '../lib/api';
import { formatDistance } from '../lib/geo';
import { useCurrentLocation } from '../lib/location';
import { useApi } from '../lib/query';
import { useTheme } from '../lib/theme';
import type { Poi, PoiCategory } from '../lib/types';

const CATS: { key: PoiCategory; label: string; icon: IconName }[] = [
  { key: 'hospital', label: 'Saúde', icon: 'hospital' },
  { key: 'pharmacy', label: 'Farmácias', icon: 'pill' },
  { key: 'school', label: 'Escolas', icon: 'school' },
  { key: 'shopping', label: 'Compras', icon: 'shopping' },
  { key: 'park', label: 'Parques', icon: 'park' },
  { key: 'terminal', label: 'Terminais', icon: 'bus' },
];
/** Centro da rede de demonstração (sem GPS). */
const DEMO_CENTER = { latitude: -23.1934, longitude: -45.8858 };

/** RF25 — lugares de interesse próximos (lista por distância e mapa) com "Como chegar". */
export default function Places() {
  const theme = useTheme();
  const { position, status } = useCurrentLocation();
  const [cat, setCat] = useState<PoiCategory | null>(null);
  const [radius, setRadius] = useState(1500);
  const center = position ?? (status === 'denied' || status === 'unavailable' ? DEMO_CENTER : null);
  const path = center
    ? `/pois?lat=${center.latitude.toFixed(4)}&lng=${center.longitude.toFixed(4)}&radius=${radius}${cat ? `&category=${cat}` : ''}`
    : null;
  const pois = useApi<Poi[]>(path, { keepPrevious: true });
  const points = useMemo<MapPoint[]>(
    () =>
      (pois.data ?? []).map((p) => ({
        id: String(p.id),
        coord: { latitude: p.lat, longitude: p.lng },
        kind: 'highlight' as const,
        label: p.name,
      })),
    [pois.data],
  );
  const icon = (c: PoiCategory): IconName => CATS.find((x) => x.key === c)?.icon ?? 'pin';

  return (
    <Screen
      title="Lugares perto de mim"
      subtitle={position ? `Até ${formatDistance(radius)} de você` : 'Centro da cidade (sem localização)'}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
        <Chip label="Todos" active={!cat} onPress={() => setCat(null)} />
        {CATS.map((c) => (
          <Chip key={c.key} label={c.label} icon={c.icon} active={cat === c.key} onPress={() => setCat(c.key)} />
        ))}
      </ScrollView>
      {center && (
        <TransitMap
          height={220}
          points={points}
          user={position}
          onPointPress={(id) => router.push(`/plan?${planQuery((pois.data ?? []).find((p) => String(p.id) === id))}`)}
        />
      )}
      {!center && <Loading label="Procurando sua localização…" />}
      {pois.error && !pois.data && <ErrorNote message={errorText(pois.error)} onRetry={() => void pois.refetch()} />}
      {pois.data && pois.data.length === 0 && (
        <Empty
          icon="building"
          title="Nada por perto"
          text="Nenhum lugar dessa categoria no raio escolhido."
          action={radius < 5000 ? 'Procurar até 5 km' : undefined}
          onAction={() => setRadius(5000)}
        />
      )}
      <View style={{ marginTop: 12, gap: 8 }}>
        {pois.data?.map((p) => (
          <Card key={p.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name={icon(p.category)} size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <T v="h3">{p.name}</T>
                <T v="small">{formatDistance(p.distanceM)}</T>
              </View>
              <Button title="Como chegar" icon="route" variant="secondary" onPress={() => router.push(`/plan?${planQuery(p)}`)} />
            </View>
          </Card>
        ))}
      </View>
      <T v="caption" center style={{ marginTop: 12 }}>
        Localizações aproximadas na área da rede de demonstração.
      </T>
    </Screen>
  );
}

function planQuery(p?: Poi): string {
  if (!p) return '';
  return `toLat=${p.lat}&toLng=${p.lng}&toLabel=${encodeURIComponent(p.name)}`;
}

import { useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import type { AdminLineStop, AdminStop } from '../../lib/admin-types';
import { nextOffset, routeStopsError } from '../../lib/admin-forms';
import { useTheme } from '../../lib/theme';
import { Icon } from '../Icon';
import { TransitMap, type MapPoint } from '../map';
import { Card, T } from '../ui';

/** B-04 — editor de trajeto: toque nas paradas do mapa (ou busque) para incluir; subir/descer/remover; minutos desde o início. */
export function RouteEditor({
  value,
  onChange,
  stops,
  color,
}: {
  value: AdminLineStop[];
  onChange: (v: AdminLineStop[]) => void;
  stops: AdminStop[];
  color: string;
}) {
  const theme = useTheme();
  const [q, setQ] = useState('');
  const add = (s: AdminStop) => {
    if (value.at(-1)?.stopId === s.id) return;
    onChange([...value, { stopId: s.id, code: s.code, name: s.name, lat: s.lat, lng: s.lng, offsetMin: nextOffset(value) }]);
    setQ('');
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j]!, next[i]!];
    // Mantém os minutos na posição (a ordem muda, o tempo acumulado segue a posição)
    onChange(next.map((s, k) => ({ ...s, offsetMin: value[k]!.offsetMin })));
  };
  const setMin = (i: number, txt: string) => {
    const n = Number(txt.replace(/\D/g, '').slice(0, 3) || '0');
    onChange(value.map((s, k) => (k === i ? { ...s, offsetMin: n } : s)));
  };
  const chosen = useMemo(() => new Map(value.map((s, i) => [s.stopId, i + 1])), [value]);
  const points = useMemo<MapPoint[]>(
    () =>
      stops.map((s) => ({
        id: String(s.id),
        coord: { latitude: s.lat, longitude: s.lng },
        kind: chosen.has(s.id) ? ('highlight' as const) : ('stop' as const),
        label: `${s.code} · ${s.name}`,
        color: chosen.has(s.id) ? color : undefined,
        badge: chosen.has(s.id) ? String(chosen.get(s.id)) : undefined,
      })),
    [stops, chosen, color],
  );
  const path = useMemo(
    () => (value.length > 1 ? [{ id: 'route', color, coords: value.map((s) => ({ latitude: s.lat, longitude: s.lng })) }] : []),
    [value, color],
  );
  const found =
    q.trim().length >= 2 ? stops.filter((s) => `${s.code} ${s.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const err = routeStopsError(value);

  return (
    <View style={{ gap: 10 }}>
      <TransitMap
        height={280}
        points={points}
        paths={path}
        onPointPress={(id) => {
          const s = stops.find((x) => String(x.id) === id);
          if (s) add(s);
        }}
      />
      <T v="caption">Toque nas paradas no mapa na ordem do trajeto, ou busque abaixo. A primeira parada tem 0 min.</T>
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
          accessibilityLabel="Buscar parada para incluir no trajeto"
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          returnKeyType="search"
          placeholder="Código ou nome da parada"
          placeholderTextColor={theme.colors.textFaint}
          style={{ flex: 1, paddingVertical: 11, color: theme.colors.text, fontFamily: theme.font.medium }}
        />
      </View>
      {found.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityLabel={`Incluir ${s.name}`}
          onPress={() => add(s)}
          style={{ flexDirection: 'row', gap: 8, minHeight: 44, alignItems: 'center' }}
        >
          <Icon name="plus" size={16} color={theme.colors.primary} />
          <T v="body" style={{ flex: 1 }}>
            {s.code} · {s.name}
          </T>
        </Pressable>
      ))}
      {value.map((s, i) => (
        <Card key={`${s.stopId}-${i}`} style={{ paddingVertical: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T v="h3" color={theme.colors.primary} style={{ width: 24 }}>
              {i + 1}
            </T>
            <T v="small" style={{ flex: 1 }} numberOfLines={2}>
              {s.code} · {s.name}
            </T>
            <TextInput
              accessibilityLabel={`Minutos desde o início até ${s.name}`}
              value={String(s.offsetMin)}
              onChangeText={(t) => setMin(i, t)}
              keyboardType="number-pad"
              inputMode="numeric"
              editable={i > 0}
              style={{
                width: 52,
                minHeight: 40,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 8,
                textAlign: 'center',
                color: theme.colors.text,
              }}
            />
            <T v="caption">min</T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Subir ${s.name}`}
              disabled={i === 0}
              onPress={() => move(i, -1)}
              style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <View style={{ transform: [{ rotate: '180deg' }] }}>
                <Icon name="chevrondown" size={18} color={i === 0 ? theme.colors.border : theme.colors.text} />
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Descer ${s.name}`}
              disabled={i === value.length - 1}
              onPress={() => move(i, 1)}
              style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="chevrondown" size={18} color={i === value.length - 1 ? theme.colors.border : theme.colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remover ${s.name}`}
              onPress={() => onChange(value.filter((_, k) => k !== i).map((x, k) => (k === 0 ? { ...x, offsetMin: 0 } : x)))}
              style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="trash" size={18} color={theme.colors.red} />
            </Pressable>
          </View>
        </Card>
      ))}
      {err && value.length > 0 && (
        <T v="small" color={theme.colors.red}>
          {err}
        </T>
      )}
    </View>
  );
}

import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../../lib/theme';
import { T } from '../../ui';

/** Barras horizontais para rankings (linhas mais vistas, piores avaliadas, denúncias por categoria). */
export function BarList({
  items,
  label,
  format = (v) => String(v),
  max,
}: {
  items: { key: string; label: string; value: number; color?: string; detail?: string }[];
  label: string;
  format?: (v: number) => string;
  max?: number;
}) {
  const theme = useTheme();
  const [sel, setSel] = useState<string | null>(null);
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <View style={{ gap: 6 }}>
      <T v="label">{label}</T>
      {items.length === 0 && <T v="small">Sem dados no período.</T>}
      {items.map((i) => (
        <Pressable
          key={i.key}
          accessibilityRole="button"
          accessibilityLabel={`${i.label}: ${format(i.value)}`}
          onPress={() => setSel(sel === i.key ? null : i.key)}
          style={{ gap: 2, minHeight: 32 }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T v="small" numberOfLines={1} style={{ flex: 1 }}>
              {i.label}
            </T>
            <T v="h3" style={{ fontSize: 13 }}>
              {format(i.value)}
            </T>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.colors.border, overflow: 'hidden' }}>
            <View
              style={{ width: `${Math.max(2, (i.value / top) * 100)}%`, height: '100%', backgroundColor: i.color ?? theme.colors.primary }}
            />
          </View>
          {sel === i.key && i.detail ? <T v="caption">{i.detail}</T> : null}
        </Pressable>
      ))}
    </View>
  );
}

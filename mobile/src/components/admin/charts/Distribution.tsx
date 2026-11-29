import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { palette, useTheme } from '../../../lib/theme';
import { T } from '../../ui';

const COLORS = [palette.red, palette.amberDeep, palette.gold, palette.blueSoft, palette.green];

/** Barra empilhada da distribuição das notas 1–5 (toque mostra a quantidade). */
export function Distribution({ data, label }: { data: { score: number; count: number }[]; label: string }) {
  const theme = useTheme();
  const total = data.reduce((a, d) => a + d.count, 0);
  const [sel, setSel] = useState<number | null>(null);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="label">{label}</T>
        <T v="caption">{sel != null ? `${sel}★: ${data.find((d) => d.score === sel)?.count ?? 0}` : `${total} avaliações`}</T>
      </View>
      <View style={{ flexDirection: 'row', height: 22, borderRadius: 6, overflow: 'hidden', backgroundColor: theme.colors.border }}>
        {total > 0 &&
          data.map((d) =>
            d.count ? (
              <Pressable
                key={d.score}
                accessibilityLabel={`${d.score} estrelas: ${d.count}`}
                onPress={() => setSel(sel === d.score ? null : d.score)}
                style={{ flex: d.count, backgroundColor: COLORS[d.score - 1] }}
              />
            ) : null,
          )}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        {data.map((d) => (
          <View key={d.score} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: COLORS[d.score - 1] }} />
            <T v="caption">
              {d.score}★ {total ? Math.round((d.count / total) * 100) : 0}%
            </T>
          </View>
        ))}
      </View>
    </View>
  );
}

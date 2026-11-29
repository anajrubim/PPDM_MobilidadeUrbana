import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { Card, T } from '../ui';

export interface Column<R> {
  key: string;
  label: string;
  /** Largura relativa na tabela */
  flex?: number;
  render: (row: R) => ReactNode;
  /** Escondida nos cartões do celular */
  hideOnCard?: boolean;
}

/** RQ-ADM-MOBILE — tabela no PC/tablet, cartões no celular (< 600 px). */
export function DataList<R>({
  rows,
  columns,
  keyOf,
  onPress,
  empty = 'Nada encontrado.',
  rowActions,
}: {
  rows: R[];
  columns: Column<R>[];
  keyOf: (r: R) => string | number;
  onPress?: (r: R) => void;
  empty?: string;
  rowActions?: (r: R) => ReactNode;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const cards = width < 600;
  if (rows.length === 0)
    return (
      <T v="small" style={{ paddingVertical: 12 }}>
        {empty}
      </T>
    );

  if (cards) {
    return (
      <View style={{ gap: 8 }}>
        {rows.map((r) => {
          const [first, ...rest] = columns.filter((c) => !c.hideOnCard);
          const content = (
            <View style={{ gap: 4 }}>
              {first && <View>{first.render(r)}</View>}
              {rest.map((c) => (
                <View key={c.key} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <T v="caption">{c.label}:</T>
                  <View style={{ flexShrink: 1 }}>{c.render(r)}</View>
                </View>
              ))}
              {rowActions && <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>{rowActions(r)}</View>}
            </View>
          );
          return onPress ? (
            <Card key={keyOf(r)} onPress={() => onPress(r)}>
              {content}
            </Card>
          ) : (
            <Card key={keyOf(r)}>{content}</Card>
          );
        })}
      </View>
    );
  }

  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <View
        accessibilityRole="header"
        style={{ flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: theme.colors.tint }}
      >
        {columns.map((c) => (
          <View key={c.key} style={{ flex: c.flex ?? 1, paddingRight: 8 }}>
            <T v="label">{c.label}</T>
          </View>
        ))}
        {rowActions && <View style={{ minWidth: 140, flexShrink: 0 }} />}
      </View>
      {rows.map((r, i) => {
        const cells = (
          <>
            {columns.map((c) => (
              <View key={c.key} style={{ flex: c.flex ?? 1, paddingRight: 8, justifyContent: 'center' }}>
                {c.render(r)}
              </View>
            ))}
            {rowActions && (
              <View style={{ minWidth: 140, flexShrink: 0, flexDirection: 'row', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {rowActions(r)}
              </View>
            )}
          </>
        );
        const style = {
          flexDirection: 'row' as const,
          paddingHorizontal: 14,
          paddingVertical: 10,
          minHeight: 48,
          borderTopWidth: i ? 1 : 0,
          borderTopColor: theme.colors.border,
        };
        return onPress ? (
          <Pressable
            key={keyOf(r)}
            accessibilityRole="button"
            onPress={() => onPress(r)}
            style={({ pressed }) => [style, pressed && { opacity: 0.7 }]}
          >
            {cells}
          </Pressable>
        ) : (
          <View key={keyOf(r)} style={style}>
            {cells}
          </View>
        );
      })}
    </Card>
  );
}

import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import type { AdminLine } from '../../lib/admin-types';
import { useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import { LineBadge, T } from '../ui';

/** Escolha de uma linha ativa (manutenções, comunicados). */
export function LinePicker({ value, onChange }: { value: number | null; onChange: (id: number | null, line?: AdminLine) => void }) {
  const theme = useTheme();
  const lines = useApi<AdminLine[]>('/admin/lines');
  const [q, setQ] = useState('');
  const sel = lines.data?.find((l) => l.id === value);
  const list = (lines.data ?? [])
    .filter((l) => !q.trim() || `${l.code} ${l.name}`.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 8);
  if (sel) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Linha ${sel.code}. Toque para trocar`}
        onPress={() => onChange(null)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
      >
        <LineBadge code={sel.code} color={sel.color} size="sm" />
        <T v="body" style={{ flex: 1 }}>
          {sel.name}
        </T>
        <T v="caption" color={theme.colors.primary}>
          trocar
        </T>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <TextInput
        accessibilityLabel="Buscar linha"
        value={q}
        onChangeText={setQ}
        placeholder="Buscar linha pelo número ou nome"
        placeholderTextColor={theme.colors.textFaint}
        style={{
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 10,
          paddingHorizontal: 12,
          paddingVertical: 10,
          color: theme.colors.text,
        }}
      />
      {list.map((l) => (
        <Pressable
          key={l.id}
          accessibilityRole="button"
          accessibilityLabel={`Escolher linha ${l.code}`}
          onPress={() => onChange(l.id, l)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
        >
          <LineBadge code={l.code} color={l.color} size="sm" />
          <T v="small" numberOfLines={1} style={{ flex: 1 }}>
            {l.name}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

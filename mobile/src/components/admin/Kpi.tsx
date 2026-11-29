import { useWindowDimensions, View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { Icon, type IconName } from '../Icon';
import { Card, T } from '../ui';

/** Cartão de indicador do painel. Em grade: 2 por linha no celular, 4 no PC. */
export function KpiGrid({ items }: { items: { label: string; value: string; icon: IconName; tone?: string; onPress?: () => void }[] }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const cols = width >= 1024 ? 4 : width >= 600 ? 3 : 2;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
      {items.map((k) => (
        <View key={k.label} style={{ width: `${100 / cols}%`, padding: 5 }}>
          <Card onPress={k.onPress} accessibilityLabel={`${k.label}: ${k.value}`} style={{ gap: 6, minHeight: 92 }}>
            <Icon name={k.icon} size={20} color={k.tone ?? theme.colors.primary} />
            <T v="h2">{k.value}</T>
            <T v="caption" numberOfLines={2}>
              {k.label}
            </T>
          </Card>
        </View>
      ))}
    </View>
  );
}

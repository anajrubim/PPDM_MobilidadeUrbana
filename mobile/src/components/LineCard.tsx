import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { ratingLabel, SERVICE_LABEL } from '../lib/format';
import { theme as t } from '../lib/theme';
import type { LineSummary } from '../lib/types';
import { Icon, type IconName } from './Icon';
import { Card, LineBadge, Pill, T } from './ui';

/** Cartão de linha usado na lista (US05/US06) e nas favoritas (US11). */
export function LineCard({
  line,
  onToggleFavorite,
  favStyle,
}: {
  line: LineSummary;
  onToggleFavorite?: (l: LineSummary) => void;
  /** RF47 — ícone/cor escolhidos para a favorita */
  favStyle?: { icon?: string | null; color?: string | null };
}) {
  return (
    // Abrir a linha e favoritar são dois botões lado a lado (botão dentro de botão é HTML inválido na web)
    <Card style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Linha ${line.code}, ${line.name}`}
          onPress={() => router.push(`/lines/${line.id}`)}
          style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.7 }]}
        >
          <View>
            <LineBadge code={line.code} color={favStyle?.color ?? line.color} />
            {favStyle?.icon && (
              <View style={{ position: 'absolute', right: -6, bottom: -6, backgroundColor: t.colors.surface, borderRadius: 9, padding: 2 }}>
                <Icon name={favStyle.icon as IconName} size={12} color={favStyle.color ?? line.color} />
              </View>
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h3" numberOfLines={1}>
              {line.name}
            </T>
            <T v="small">
              {line.stopsCount} paradas · a cada {line.headwayMin} min · {line.firstDeparture}–{line.lastDeparture}
            </T>
            {(line.serviceType !== 'normal' || !line.operating || line.rating?.count > 0 || line.inMaintenance) && (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                {line.rating?.count > 0 && line.rating.average != null && (
                  <Pill label={`★ ${ratingLabel(line.rating.average)} (${line.rating.count})`} tone="amber" />
                )}
                {line.serviceType !== 'normal' && <Pill label={SERVICE_LABEL[line.serviceType]} tone="purple" />}
                {line.inMaintenance ? (
                  <Pill label="Em manutenção" tone="amber" />
                ) : (
                  !line.operating && <Pill label="Fora de operação" tone="red" />
                )}
              </View>
            )}
          </View>
        </Pressable>
        {onToggleFavorite && (line.operating || line.isFavorite) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={line.isFavorite ? `Remover ${line.code} dos favoritos` : `Favoritar ${line.code}`}
            hitSlop={10}
            onPress={() => onToggleFavorite(line)}
          >
            <Icon name={line.isFavorite ? 'starfill' : 'star'} size={22} color={line.isFavorite ? t.colors.gold : t.colors.textFaint} />
          </Pressable>
        )}
      </View>
    </Card>
  );
}

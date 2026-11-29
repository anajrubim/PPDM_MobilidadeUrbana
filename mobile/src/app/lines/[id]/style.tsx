import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Icon';
import { Button, Card, ErrorNote, LineBadge, Loading, Screen, SectionTitle, T } from '../../../components/ui';
import { errorText } from '../../../lib/api';
import { queryClient, useApi } from '../../../lib/query';
import { sendOrQueue } from '../../../lib/sync-queue';
import { useTheme } from '../../../lib/theme';
import { FAVORITE_COLORS, FAVORITE_ICONS } from '../../../lib/favorites';
import type { LineSummary } from '../../../lib/types';

/** RF47 — escolher ícone e cor da linha favorita (aparecem no Início e na lista de linhas). */
export default function FavoriteStyle() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const favorites = useApi<LineSummary[]>('/me/favorites');
  const fav = favorites.data?.find((f) => f.id === Number(id));
  const [icon, setIcon] = useState<string | null | undefined>(undefined);
  const [color, setColor] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (favorites.isLoading)
    return (
      <Screen title="Personalizar favorita">
        <Loading />
      </Screen>
    );
  if (!fav) {
    return (
      <Screen title="Personalizar favorita">
        <ErrorNote message="Esta linha não está nas suas favoritas." />
      </Screen>
    );
  }
  const curIcon = icon !== undefined ? icon : (fav.favoriteIcon ?? null);
  const curColor = color !== undefined ? color : (fav.favoriteColor ?? null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      // Sem internet: guarda e envia quando a conexão voltar (A-03)
      await sendOrQueue({
        method: 'PATCH',
        path: `/me/favorites/${fav.id}`,
        body: { icon: curIcon, color: curColor },
        key: `fav-style-${fav.id}`,
      });
      queryClient.setQueryData<LineSummary[]>(['me', 'favorites', '/me/favorites'], (old) =>
        old?.map((f) => (f.id === fav.id ? { ...f, favoriteIcon: curIcon, favoriteColor: curColor } : f)),
      );
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Personalizar favorita" subtitle={`Linha ${fav.code}`}>
      <Card style={{ alignItems: 'center', gap: 8 }}>
        <View>
          <LineBadge code={fav.code} color={curColor ?? fav.color} size="lg" />
          {curIcon && (
            <View
              style={{ position: 'absolute', right: -8, bottom: -8, backgroundColor: theme.colors.surface, borderRadius: 12, padding: 3 }}
            >
              <Icon name={curIcon as IconName} size={16} color={curColor ?? fav.color} />
            </View>
          )}
        </View>
        <T v="small">{fav.name}</T>
      </Card>

      <SectionTitle>Ícone</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[null, ...FAVORITE_ICONS].map((ic) => {
          const active = curIcon === ic;
          return (
            <Pressable
              key={ic ?? 'none'}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={ic ? `Ícone ${ic}` : 'Sem ícone'}
              onPress={() => setIcon(ic)}
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: active ? theme.colors.primary : theme.colors.border,
                backgroundColor: theme.colors.surface,
              }}
            >
              {ic ? <Icon name={ic} size={22} color={theme.colors.text} /> : <T v="caption">nenhum</T>}
            </Pressable>
          );
        })}
      </View>

      <SectionTitle>Cor</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[null, ...FAVORITE_COLORS].map((c) => {
          const active = curColor === c;
          return (
            <Pressable
              key={c ?? 'default'}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={c ? `Cor ${c}` : 'Cor original da linha'}
              onPress={() => setColor(c)}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: c ?? fav.color,
                borderWidth: 3,
                borderColor: active ? theme.colors.text : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {!c && (
                <T v="caption" color="#fff">
                  orig.
                </T>
              )}
            </Pressable>
          );
        })}
      </View>

      {error && <ErrorNote message={error} />}
      <Button title="Salvar" icon="check" onPress={() => void save()} loading={busy} style={{ marginTop: 20 }} />
    </Screen>
  );
}

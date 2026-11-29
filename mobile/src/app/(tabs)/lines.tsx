import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { LineCard } from '../../components/LineCard';
import { Chip, Empty, ErrorNote, Loading, T } from '../../components/ui';
import { VoiceButton } from '../../components/VoiceButton';
import { useApp } from '../../lib/app-state';
import { useToggleFavorite } from '../../lib/favorites';
import { SERVICE_LABEL } from '../../lib/format';
import { filterByServiceType, OFFLINE_PATHS, searchLinesOffline } from '../../lib/offline';
import { cached, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { LineSummary, ServiceType } from '../../lib/types';

/** US05 — todas as linhas; US06 — busca enquanto digita; US11 — favoritar; US42 — filtros por tipo combináveis; US46 — voz. */
export default function Lines() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const { user } = useApp();
  // US42 — tipos de serviço combináveis entre si, com a busca e com "Favoritas"
  const [types, setTypes] = useState<ServiceType[]>([]);
  const [onlyFav, setOnlyFav] = useState(false);
  // `mutate` é estável: a lista não re-renderiza todas as linhas a cada render
  const { mutate } = useToggleFavorite();

  // Espera 250 ms depois da última tecla: filtra enquanto digita sem uma requisição por letra
  useEffect(() => {
    const id = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);

  // Filtro por tipo feito no aparelho (vale offline também, sobre a lista salva — US27)
  const lines = useApi<LineSummary[]>(`/lines${query ? `?q=${encodeURIComponent(query)}` : ''}`, {
    keepPrevious: true,
    fallback: () => searchLinesOffline(cached<LineSummary[]>(OFFLINE_PATHS.lines), query),
  });
  const data = filterByServiceType(lines.data ?? [], types, onlyFav);
  const favs = useApi<LineSummary[]>(user ? '/me/favorites' : null);
  const styles = useMemo(
    () => new Map((favs.data ?? []).map((f) => [f.id, { icon: f.favoriteIcon, color: f.favoriteColor }])),
    [favs.data],
  );

  const renderItem = useCallback(
    ({ item }: { item: LineSummary }) => (
      <LineCard line={item} onToggleFavorite={(l) => mutate(l)} favStyle={item.isFavorite ? styles.get(item.id) : undefined} />
    ),
    [mutate, styles],
  );
  const toggleType = (t: ServiceType) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const filtered = onlyFav || types.length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <View
        style={{
          paddingTop: insets.top + 12,
          paddingHorizontal: 20,
          paddingBottom: 6,
          backgroundColor: theme.colors.surface,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: 1,
        }}
      >
        <T v="h2">Linhas de ônibus</T>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: theme.colors.bg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 12,
            paddingHorizontal: 12,
            marginTop: 12,
          }}
        >
          <Icon name="search" size={18} color={theme.colors.textFaint} />
          <TextInput
            accessibilityLabel="Buscar linha"
            value={text}
            onChangeText={setText}
            placeholder="Número ou nome da linha"
            placeholderTextColor={theme.colors.textFaint}
            returnKeyType="search"
            autoCorrect={false}
            maxLength={60}
            style={{ flex: 1, paddingVertical: 12, fontFamily: theme.font.medium, fontSize: 14.5, color: theme.colors.text }}
          />
          {text.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Limpar busca" onPress={() => setText('')} hitSlop={10}>
              <Icon name="close" size={18} color={theme.colors.textFaint} />
            </Pressable>
          )}
          <VoiceButton context="lines" onText={setText} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>
          <Chip
            label="Todas"
            active={!filtered}
            onPress={() => {
              setTypes([]);
              setOnlyFav(false);
            }}
          />
          <Chip label="★ Favoritas" active={onlyFav} onPress={() => setOnlyFav((v) => !v)} />
          {(Object.keys(SERVICE_LABEL) as ServiceType[]).map((t) => (
            <Chip key={t} label={SERVICE_LABEL[t]} active={types.includes(t)} onPress={() => toggleType(t)} />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={data}
        keyExtractor={(l) => String(l.id)}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        ListHeaderComponent={
          <>
            <T v="label" style={{ marginBottom: 10 }}>
              {query ? `Resultados para “${query}”` : onlyFav ? 'Suas favoritas' : filtered ? 'Linhas filtradas' : 'Todas as linhas'}
              {lines.data ? ` (${data.length})` : ''}
              {types.length > 0 ? ` · ${types.map((t) => SERVICE_LABEL[t]).join(', ')}` : ''}
            </T>
            {lines.error && !lines.data && (
              <ErrorNote message="Não foi possível carregar as linhas." onRetry={() => void lines.refetch()} />
            )}
          </>
        }
        ListEmptyComponent={
          lines.isLoading ? (
            <Loading />
          ) : onlyFav && types.length === 0 ? (
            <Empty icon="star" title="Nenhuma favorita" text="Toque na estrela de uma linha para acessá-la rápido." />
          ) : (
            <Empty
              title="Nenhuma linha encontrada"
              text={filtered ? 'Nenhuma linha com esses filtros. Toque em “Todas” para limpar.' : 'Tente outro número ou nome.'}
            />
          )
        }
      />
    </View>
  );
}

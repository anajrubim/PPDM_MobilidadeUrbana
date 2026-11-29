import { useState } from 'react';
import { View } from 'react-native';
import { Card, ErrorNote, Loading, Pill, Screen, SectionTitle, Segment, T } from '../components/ui';
import { Icon } from '../components/Icon';
import { errorText } from '../lib/api';
import { dayLabel } from '../lib/format';
import { levelProgress } from '../lib/points';
import { useApi } from '../lib/query';
import { useTheme } from '../lib/theme';
import type { PointsInfo, RankingEntry } from '../lib/types';

/** US57 — pontos por contribuição, nível, histórico e ranking do mês/geral. */
export default function Points() {
  const theme = useTheme();
  const info = useApi<PointsInfo>('/me/points');
  const [period, setPeriod] = useState<'month' | 'all'>('month');
  const ranking = useApi<RankingEntry[]>(`/ranking?period=${period}`);
  const p = info.data;

  return (
    <Screen title="Meus pontos" subtitle="Ganhe pontos ajudando a melhorar o transporte">
      {info.isLoading && <Loading />}
      {info.error && !p && <ErrorNote message={errorText(info.error)} onRetry={() => void info.refetch()} />}
      {p && (
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <Icon name="trophy" size={32} color={theme.colors.gold} />
          <T v="h1">{p.points} pontos</T>
          <Pill label={p.level} tone="amber" />
          <View
            style={{ width: '100%', height: 10, borderRadius: 5, backgroundColor: theme.colors.border, marginTop: 8, overflow: 'hidden' }}
          >
            <View style={{ width: `${Math.round(levelProgress(p) * 100)}%`, height: '100%', backgroundColor: theme.colors.gold }} />
          </View>
          <T v="small">{p.nextLevel ? `Faltam ${p.pointsToNext} pontos para ${p.nextLevel}` : 'Você chegou ao nível máximo!'}</T>
        </Card>
      )}

      {p && (
        <>
          <SectionTitle>Como ganhar</SectionTitle>
          <Card style={{ gap: 6 }}>
            {p.rules.map((r) => (
              <View key={r.reason} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="small" style={{ flex: 1 }}>
                  {r.label}
                </T>
                <T v="h3" color={theme.colors.green}>
                  +{r.points}
                </T>
              </View>
            ))}
          </Card>
        </>
      )}

      <SectionTitle>Ranking</SectionTitle>
      <Segment
        options={[
          { key: 'month', label: 'Este mês' },
          { key: 'all', label: 'Geral' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <Card style={{ marginTop: 10, gap: 6 }}>
        {ranking.isLoading && <Loading />}
        {ranking.data?.length === 0 && <T v="small">Ninguém pontuou neste período ainda.</T>}
        {ranking.data?.map((r) => (
          <View
            key={`${r.position}-${r.name}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingVertical: 4,
              ...(r.isMe ? { backgroundColor: theme.colors.tint, borderRadius: 8, paddingHorizontal: 6 } : null),
            }}
          >
            <T v="h3" style={{ width: 28 }} color={r.position <= 3 ? theme.colors.gold : theme.colors.textSoft}>
              {r.position}º
            </T>
            <T v="body" style={{ flex: 1 }}>
              {r.name}
              {r.isMe ? ' (você)' : ''}
            </T>
            <T v="caption">{r.level}</T>
            <T v="h3">{r.points}</T>
          </View>
        ))}
      </Card>

      {p && p.history.length > 0 && (
        <>
          <SectionTitle>Histórico</SectionTitle>
          <Card style={{ gap: 6 }}>
            {p.history.map((h, i) => (
              <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="small" style={{ flex: 1 }}>
                  {h.label} · {dayLabel(h.createdAt)}
                </T>
                <T v="h3" color={theme.colors.green}>
                  +{h.points}
                </T>
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

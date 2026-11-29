import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { AlertBanner, Card, ErrorNote, Hero, LineBadge, Loading, SectionTitle, T } from '../../components/ui';
import { useApp } from '../../lib/app-state';
import { useDataSaver } from '../../lib/data-saver';
import { useToggleFavorite } from '../../lib/favorites';
import { dayLabel, formatMoney, greeting, initials, minutesLabel, uniqueAlerts } from '../../lib/format';
import { formatDistance } from '../../lib/geo';
import { useCurrentLocation } from '../../lib/location';
import { cached, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { Dashboard } from '../../lib/types';
import type { IconName } from '../../components/Icon';

/** US12 — dashboard: resumo das viagens, linhas favoritas e próximas partidas; Sprint 2: planejar (US15), avisos (US17) e notificações (US20). */
export default function Home() {
  const theme = useTheme();
  const { user } = useApp();
  const { position } = useCurrentLocation();
  // Posição arredondada (~100 m): andar alguns metros não cria outra consulta (nem pisca a tela)
  const q = position ? `?lat=${position.latitude.toFixed(3)}&lng=${position.longitude.toFixed(3)}` : '';
  const dash = useApi<Dashboard>(`/me/dashboard${q}`, {
    refetchInterval: 60_000,
    keepPrevious: true,
    // Sem conexão: o resumo salvo sem posição (as chaves com posição não ficam no aparelho)
    fallback: () => cached<Dashboard>('/me/dashboard'),
  });
  const d = dash.data;
  const month = d?.trips.last30Days;
  const saver = useDataSaver();
  const { mutate: toggleFavorite } = useToggleFavorite();

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <ScrollView refreshControl={<RefreshControl refreshing={dash.isRefetching} onRefresh={() => void dash.refetch()} />}>
        <Hero>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <T v="caption" color="#BFD3E0" style={{ fontSize: 12 }}>
                {greeting()}
              </T>
              <T v="h2" color="#fff" style={{ fontSize: 22 }} numberOfLines={1}>
                {user?.name.split(' ')[0]}
              </T>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={d?.unreadNotifications ? `Notificações: ${d.unreadNotifications} não lidas` : 'Notificações'}
              hitSlop={8}
              onPress={() => router.push('/notifications')}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="bell" size={22} color="#fff" />
              {!!d?.unreadNotifications && (
                <View
                  style={{
                    position: 'absolute',
                    top: 3,
                    right: 2,
                    minWidth: 18,
                    height: 18,
                    borderRadius: 9,
                    paddingHorizontal: 4,
                    backgroundColor: theme.colors.red,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <T v="caption" color="#fff" style={{ fontSize: 10 }}>
                    {d.unreadNotifications > 99 ? '99+' : String(d.unreadNotifications)}
                  </T>
                </View>
              )}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Abrir perfil" onPress={() => router.push('/profile')}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: theme.colors.amber,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <T v="h3" color="#fff">
                  {initials(user?.name ?? '?')}
                </T>
              </View>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="search"
            accessibilityLabel="Planejar viagem: para onde vamos?"
            onPress={() => router.push('/plan')}
            style={{
              marginTop: 16,
              backgroundColor: 'rgba(255,255,255,0.16)',
              borderColor: 'rgba(255,255,255,0.18)',
              borderWidth: 1,
              borderRadius: 12,
              padding: 13,
              flexDirection: 'row',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <Icon name="search" size={18} color="#E3EDF3" />
            <T v="body" color="#E3EDF3">
              Para onde vamos?
            </T>
          </Pressable>

          {/* Resumo de viagens (últimos 30 dias) */}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }} accessibilityLabel="Resumo de viagens dos últimos 30 dias">
            {[
              { v: String(month?.trips ?? 0), l: 'viagens' },
              { v: minutesLabel(month?.minutes ?? 0).replace('agora', '0 min'), l: 'no ônibus' },
              { v: formatDistance(month?.distance ?? 0), l: 'percorridos' },
            ].map((s) => (
              <View
                key={s.l}
                style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, padding: 10, alignItems: 'center' }}
              >
                <T v="h3" color="#fff" style={{ fontSize: 17 }}>
                  {s.v}
                </T>
                <T v="caption" color="#BFD3E0">
                  {s.l}
                </T>
              </View>
            ))}
          </View>
          <T v="caption" color="#BFD3E0" style={{ marginTop: 8 }} center>
            Últimos 30 dias{d?.trips.mostUsedLine ? ` · linha mais usada: ${d.trips.mostUsedLine}` : ''}
          </T>
        </Hero>

        <View style={{ padding: 20, gap: 8 }}>
          {saver && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/preferences')}>
              <View
                style={{
                  flexDirection: 'row',
                  gap: 8,
                  alignItems: 'center',
                  backgroundColor: theme.colors.tint,
                  borderRadius: 10,
                  padding: 10,
                }}
              >
                <Icon name="download" size={16} color={theme.colors.primary} />
                <T v="small" color={theme.colors.primary} style={{ flex: 1 }}>
                  Economia de dados ativa: atualizações menos frequentes e mapa mais leve.
                </T>
              </View>
            </Pressable>
          )}
          {dash.isLoading && <Loading />}
          {dash.error && !d && <ErrorNote message="Não foi possível carregar o resumo." onRetry={() => void dash.refetch()} />}
          {/* US17 — avisos de atraso/itinerário nas favoritas */}
          {uniqueAlerts(d?.alerts).map((a) => {
            const fav = d?.favorites.find((f) => f.id === a.lineId);
            return (
              <Pressable key={a.id} accessibilityRole="button" onPress={() => router.push(`/lines/${a.lineId}`)}>
                <AlertBanner kind={a.kind} title={`Linha ${fav?.code ?? ''}: ${a.title}`} message={a.message} />
              </Pressable>
            );
          })}

          <SectionTitle action="ver linhas" onAction={() => router.push('/lines')}>
            Linhas favoritas
          </SectionTitle>
          {d?.favorites.length === 0 && (
            <Card onPress={() => router.push('/lines')} style={{ borderStyle: 'dashed' }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <Icon name="star" size={20} color={theme.colors.gold} />
                <T v="body" style={{ flex: 1 }}>
                  Toque na estrela de uma linha para ela aparecer aqui.
                </T>
              </View>
            </Card>
          )}
          {d?.favorites.map((f) => {
            const next = d.nextDepartures.find((n) => n.line.id === f.id);
            // US33 — favorita de linha excluída pelo admin
            if (f.archived) {
              return (
                <Card key={f.id} style={{ marginBottom: 8, opacity: 0.8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <LineBadge code={f.code} color={theme.colors.textFaint} size="lg" />
                    <View style={{ flex: 1 }}>
                      <T v="h3" numberOfLines={1}>
                        {f.name}
                      </T>
                      <T v="small" color={theme.colors.red}>
                        Linha desativada
                      </T>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remover ${f.code} das favoritas`}
                      hitSlop={8}
                      onPress={() => toggleFavorite({ id: f.id, isFavorite: true })}
                    >
                      <Icon name="trash" size={20} color={theme.colors.red} />
                    </Pressable>
                  </View>
                </Card>
              );
            }
            return (
              <Card
                key={f.id}
                onPress={() => router.push(`/lines/${f.id}`)}
                accessibilityLabel={`Favorita ${f.code}`}
                style={{ marginBottom: 8 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View>
                    <LineBadge code={f.code} color={f.favoriteColor ?? f.color} size="lg" />
                    {f.favoriteIcon && (
                      <View
                        style={{
                          position: 'absolute',
                          right: -6,
                          bottom: -6,
                          backgroundColor: theme.colors.surface,
                          borderRadius: 10,
                          padding: 2,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                        }}
                      >
                        <Icon name={f.favoriteIcon as IconName} size={14} color={f.favoriteColor ?? f.color} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <T v="h3" numberOfLines={1}>
                      {f.name}
                    </T>
                    {f.inMaintenance && (
                      <T v="caption" color={theme.colors.amberDeep}>
                        Em manutenção
                      </T>
                    )}
                    <T v="small" numberOfLines={1}>
                      {next ? `Ponto ${next.stop.name}` : f.operating ? 'Sem previsão' : 'Fora de operação'}
                    </T>
                  </View>
                  {next && (
                    <View style={{ alignItems: 'flex-end' }}>
                      {next.live && (
                        <T v="caption" color={(next.delayMin ?? 0) >= 5 ? theme.colors.amberDeep : theme.colors.green}>
                          ● {(next.delayMin ?? 0) > 0 ? `+${next.delayMin} min` : 'ao vivo'}
                        </T>
                      )}
                      <T v="h2" color={next.inMin <= 3 ? theme.colors.green : theme.colors.primary}>
                        {next.inMin > 90 ? next.at : next.inMin <= 0 ? 'agora' : next.inMin}
                      </T>
                      {next.inMin > 0 && next.inMin <= 90 && <T v="caption">min</T>}
                    </View>
                  )}
                </View>
              </Card>
            );
          })}

          {/* RF77 — economia estimada no mês em relação ao carro */}
          {d?.savings && d.savings.trips > 0 && (
            <Card style={{ marginTop: 8, backgroundColor: theme.colors.greenTint, borderColor: theme.colors.greenTint }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <Icon name="sparkle" size={22} color={theme.colors.greenDeep} />
                <View style={{ flex: 1 }}>
                  <T v="h3" color={theme.colors.greenDeep}>
                    Neste mês você economizou ~{formatMoney(d.savings.moneyCents)}
                    {d.savings.minutes > 0 ? ` e ${minutesLabel(d.savings.minutes)}` : ''}
                  </T>
                  <T v="caption" color={theme.colors.greenDeep}>
                    Estimativa vs. carro em {d.savings.trips} {d.savings.trips === 1 ? 'viagem' : 'viagens'} (R$ 0,90/km, 25 km/h no pico,
                    estacionamento).
                  </T>
                </View>
              </View>
            </Card>
          )}

          <SectionTitle>Viagens recentes</SectionTitle>
          {d && d.trips.recent.length === 0 && <T v="small">Nenhuma viagem ainda. Abra uma linha e toque em “Registrar viagem”.</T>}
          {d?.trips.recent.map((t) => (
            <Card key={t.id} onPress={() => router.push('/history')} style={{ marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Icon name="history" size={22} color={theme.colors.primary} />
                <View style={{ flex: 1 }}>
                  <T v="h3" numberOfLines={1}>
                    {t.originLabel} → {t.destLabel}
                  </T>
                  <T v="small">
                    {dayLabel(t.createdAt)} · Linha {t.lineCode} · {minutesLabel(t.durationMin)} · {formatDistance(t.distanceM)}
                  </T>
                </View>
              </View>
            </Card>
          ))}
          {d && d.trips.total > 0 && (
            <Pressable accessibilityRole="link" onPress={() => router.push('/history')}>
              <T v="caption" center color={theme.colors.primary} style={{ marginTop: 4 }}>
                {d.trips.total === 1 ? '1 viagem registrada' : `${d.trips.total} viagens registradas`} · ver histórico →
              </T>
            </Pressable>
          )}

          <SectionTitle>Atalhos</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {(
              [
                { icon: 'route', label: 'Planejar', href: '/plan' },
                { icon: 'history', label: 'Histórico', href: '/history' },
                { icon: 'target', label: 'Alertas', href: '/alerts' },
                { icon: 'qr', label: 'Ler QR', href: '/scan' },
              ] as const
            ).map((s) => (
              <Pressable
                key={s.href}
                accessibilityRole="button"
                accessibilityLabel={s.label}
                onPress={() => router.push(s.href)}
                style={{ flex: 1, alignItems: 'center', gap: 6 }}
              >
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 15,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={s.icon} size={22} color={theme.colors.primary} />
                </View>
                <T v="caption" color={theme.colors.textSoft}>
                  {s.label}
                </T>
              </Pressable>
            ))}
          </View>
          <T v="caption" center style={{ marginTop: 18 }}>
            Previsões com o atraso dos ônibus em circulação (● ao vivo).
          </T>
        </View>
      </ScrollView>
    </View>
  );
}

import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { Card, Divider, Hero, Row, SectionTitle, T } from '../../components/ui';
import { API_URL } from '../../lib/api';
import { useApp } from '../../lib/app-state';
import { ask } from '../../lib/dialog';
import { initials } from '../../lib/format';
import { onboarding } from '../../lib/onboarding';
import { useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { Dashboard } from '../../lib/types';

/** Perfil: conta (US04), preferências (US54), segurança (US55), carteira, pontos, sugestões, painel admin e sair. */
export default function Profile() {
  const theme = useTheme();
  const { user, signOut } = useApp();
  const dash = useApi<Dashboard>('/me/dashboard');

  const logout = () =>
    ask('Sair da conta?', 'Você precisará entrar novamente.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.replace('/login');
        },
      },
    ]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <Hero style={{ alignItems: 'center', paddingBottom: 28 }}>
        <View
          style={{
            width: 72,
            height: 72,
            borderRadius: 36,
            backgroundColor: theme.colors.amber,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 10,
          }}
        >
          <T v="h1" color="#fff">
            {initials(user?.name ?? '?')}
          </T>
        </View>
        <T v="h2" color="#fff" numberOfLines={2} center>
          {user?.name}
        </T>
        <T v="small" color="#BFD3E0">
          {user?.email}
        </T>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
          {[
            { v: dash.data?.trips.total ?? 0, l: 'viagens' },
            { v: dash.data?.favorites.length ?? 0, l: 'favoritas' },
            { v: dash.data?.unreadNotifications ?? 0, l: 'não lidas' },
          ].map((s) => (
            <View
              key={s.l}
              style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, padding: 10, alignItems: 'center' }}
            >
              <T v="h2" color="#fff">
                {String(s.v)}
              </T>
              <T v="caption" color="#BFD3E0">
                {s.l}
              </T>
            </View>
          ))}
        </View>
      </Hero>
      <View style={{ padding: 20, gap: 6 }}>
        <SectionTitle>Viagens e avisos</SectionTitle>
        <Card style={{ paddingVertical: 4 }}>
          <Row icon="history" title="Histórico de viagens" subtitle="Planejadas e realizadas" onPress={() => router.push('/history')} />
          <Divider />
          <Row
            icon="bell"
            title="Notificações"
            subtitle={dash.data?.unreadNotifications ? `${dash.data.unreadNotifications} não lidas` : 'Atrasos, itinerário e alertas'}
            onPress={() => router.push('/notifications')}
          />
          <Divider />
          <Row
            icon="target"
            title="Alertas de proximidade"
            subtitle="Aviso quando o ônibus estiver chegando"
            onPress={() => router.push('/alerts')}
          />
          <Divider />
          <Row
            icon="share"
            title="Compartilhar localização"
            subtitle="Envie sua posição ou rota para um contato"
            onPress={() => router.push('/share')}
          />
          <Divider />
          <Row
            icon="wifioff"
            title="Usar sem internet"
            subtitle="Baixar linhas e horários · mapa salvo"
            onPress={() => router.push('/offline')}
          />
          <Divider />
          <Row
            icon="route"
            title="Minhas rotas"
            subtitle="Monte trajetos com as paradas que você usa"
            onPress={() => router.push('/routes')}
          />
          <Divider />
          <Row icon="qr" title="Ler QR Code do ponto" subtitle="Abre o ponto direto pela câmera" onPress={() => router.push('/scan')} />
          <Divider />
          <Row
            icon="building"
            title="Lugares perto de mim"
            subtitle="Hospitais, escolas, parques e mais"
            onPress={() => router.push('/places')}
          />
        </Card>

        <SectionTitle>Carteira e comunidade</SectionTitle>
        <Card style={{ paddingVertical: 4 }}>
          <Row icon="card" title="Cartões de transporte" subtitle="Saldo e recarga (simulada)" onPress={() => router.push('/cards')} />
          <Divider />
          <Row
            icon="trophy"
            title="Meus pontos"
            subtitle={user?.points != null ? `${user.points} pontos` : 'Níveis, histórico e ranking'}
            onPress={() => router.push('/points')}
          />
          <Divider />
          <Row
            icon="lightbulb"
            title="Sugestões"
            subtitle="Envie ideias e acompanhe o protocolo"
            onPress={() => router.push('/suggestions')}
          />
        </Card>

        <SectionTitle>Conta</SectionTitle>
        <Card style={{ paddingVertical: 4 }}>
          <Row
            icon="pencil"
            title="Editar nome e senha"
            subtitle="Mantenha seu cadastro atualizado"
            onPress={() => router.push('/account')}
          />
          <Divider />
          <Row icon="mail" title="E-mail" subtitle={user?.email} />
          <Divider />
          <Row icon="clock" title="Conta criada em" subtitle={user ? new Date(user.createdAt).toLocaleDateString('pt-BR') : ''} />
          <Divider />
          <Row
            icon="sliders"
            title="Preferências"
            subtitle="Tema, unidades, mapa, economia de dados"
            onPress={() => router.push('/preferences')}
          />
          <Divider />
          <Row
            icon="lock"
            title="Segurança"
            subtitle={user?.mfaEnabled ? 'Verificação em 2 etapas ativa · aparelhos' : 'Verificação em 2 etapas · aparelhos conectados'}
            onPress={() => router.push('/security')}
          />
          <Divider />
          <Row
            icon="phone"
            title="Contato de emergência"
            subtitle="Para o botão de emergência na viagem"
            onPress={() => router.push('/emergency')}
          />
          {user?.role === 'admin' && (
            <>
              <Divider />
              <Row
                icon="bars"
                title="Painel administrativo"
                subtitle="Linhas, importação, relatórios e moderação"
                onPress={() => router.push('/admin')}
              />
            </>
          )}
        </Card>

        <SectionTitle>Sobre</SectionTitle>
        <Card style={{ paddingVertical: 4 }}>
          <Row icon="shield" title="Conexão" subtitle={`API: ${API_URL}`} />
          <Divider />
          <Row
            icon="play"
            title="Ver tutorial"
            subtitle="Rever as telas de boas-vindas"
            onPress={() => {
              onboarding.reset();
              router.push('/onboarding');
            }}
          />
          <Divider />
          <Row icon="file" title="Versão" subtitle="1.0.0 — Sprint 3" />
        </Card>

        <Pressable accessibilityRole="button" onPress={logout} style={{ padding: 18, alignItems: 'center' }}>
          <T v="h3" color={theme.colors.red}>
            Sair da conta
          </T>
        </Pressable>
      </View>
    </ScrollView>
  );
}

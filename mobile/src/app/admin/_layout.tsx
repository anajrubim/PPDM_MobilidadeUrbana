import { Redirect, Stack, router, useSegments } from 'expo-router';
import { View } from 'react-native';
import { Button, T } from '../../components/ui';
import { useApp } from '../../lib/app-state';
import { useTheme } from '../../lib/theme';

/** B-02 — guarda do painel: sem login → /admin/login; conta sem perfil admin → acesso restrito. */
export default function AdminLayout() {
  const theme = useTheme();
  const { ready, user } = useApp();
  const segments = useSegments() as string[];
  const onLogin = segments[1] === 'login';
  if (!ready) return null;
  if (!user && !onLogin) return <Redirect href="/admin/login" />;
  if (user && user.role !== 'admin' && !onLogin) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: theme.colors.bg }}>
        <T v="h2" center>
          Acesso restrito
        </T>
        <T v="body" center>
          Esta área é só para a equipe de operação. Entre com uma conta de administrador.
        </T>
        <Button title="Voltar ao app" icon="home" onPress={() => router.replace('/home')} />
      </View>
    );
  }
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg } }} />;
}

import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ErrorNote, Field, T } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useApp } from '../../lib/app-state';
import { continueLogin } from '../../lib/mfa-flow';
import { useTheme } from '../../lib/theme';
import type { LoginResult } from '../../lib/types';

/** US32 — login do painel (painel azul à esquerda no PC; no celular, cabeçalho azul). Admin sempre passa pelo 2FA. */
export default function AdminLogin() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user, signIn } = useApp();
  const wide = width >= 1024;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<LoginResult>('/auth/login', { email: email.trim(), password });
      if ('user' in r && r.user.role !== 'admin') {
        setError('Esta conta não tem acesso ao painel.');
        return;
      }
      await continueLogin(r, signIn, '/admin');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const brand = (
    <View style={{ gap: 8 }}>
      <T v="h1" color="#fff">
        Mobilidade Urbana
      </T>
      <T v="body" color="#BFD3E0">
        Painel administrativo: linhas, paradas, manutenções, comunicados, relatórios e moderação.
      </T>
    </View>
  );

  const form = (
    <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center', gap: 12, padding: 24 }}>
      <T v="h2">Entrar no painel</T>
      {user?.role === 'admin' && (
        <Button title={`Continuar como ${user.name.split(' ')[0]}`} variant="secondary" onPress={() => router.replace('/admin')} />
      )}
      <Field
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        icon="mail"
      />
      <Field
        label="Senha"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="password"
        icon="lock"
        onSubmitEditing={() => void submit()}
      />
      {error && <ErrorNote message={error} />}
      <Button title="Entrar" onPress={() => void submit()} loading={busy} disabled={!email || !password} />
      <T v="caption">A verificação em duas etapas é obrigatória para administradores.</T>
    </View>
  );

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: theme.colors.bg }}>
        <View style={{ flex: 1, backgroundColor: theme.colors.heroFrom, justifyContent: 'center', padding: 48 }}>{brand}</View>
        <View style={{ flex: 1, justifyContent: 'center' }}>{form}</View>
      </View>
    );
  }
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.bg }} keyboardShouldPersistTaps="handled">
      <View style={{ backgroundColor: theme.colors.heroFrom, paddingTop: insets.top + 28, padding: 24 }}>{brand}</View>
      {form}
    </ScrollView>
  );
}

import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, ErrorNote, Field, Screen, T } from '../components/ui';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-state';
import { mfaFlow } from '../lib/mfa-flow';
import { useSingleFlight } from '../lib/single-flight';
import { useTheme } from '../lib/theme';
import type { Session } from '../lib/types';

/** US55 — segundo passo do login: código do app autenticador ou código de recuperação. */
export default function LoginMfa() {
  const theme = useTheme();
  const { signIn } = useApp();
  const [pending] = useState(() => mfaFlow.get());
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const once = useSingleFlight();

  if (!pending || pending.kind !== 'verify') return <Redirect href="/login" />;

  const valid = recovery ? code.replace(/[\s-]/g, '').length >= 8 : /^\d{6}$/.test(code);
  const submit = () =>
    once(async () => {
      if (!valid) return;
      setBusy(true);
      setError(null);
      try {
        const body = recovery ? { mfaToken: pending.token, recoveryCode: code.trim() } : { mfaToken: pending.token, code };
        const r = await api.post<Session>('/auth/mfa/verify', body);
        mfaFlow.clear();
        await signIn(r.token, r.user);
        router.replace(pending.next as never);
      } catch (e) {
        setError(errorText(e));
        // Token de 5 min expirou: recomeça pelo login
        if ((e as { status?: number }).status === 401) setTimeout(() => router.replace('/login'), 1500);
      } finally {
        setBusy(false);
      }
    });

  return (
    <Screen title="Verificação em duas etapas">
      <View style={{ maxWidth: 420, width: '100%', alignSelf: 'center' }}>
        <T v="body" color={theme.colors.textSoft} style={{ marginBottom: 18 }}>
          {recovery
            ? 'Digite um dos códigos de recuperação que você guardou ao ativar a verificação. Cada código vale uma vez.'
            : 'Abra o app autenticador (Google Authenticator, Microsoft Authenticator…) e digite o código de 6 números.'}
        </T>
        {error && <ErrorNote message={error} />}
        <Field
          label={recovery ? 'Código de recuperação' : 'Código de 6 números'}
          icon={recovery ? 'lock' : 'shield'}
          value={code}
          onChangeText={(v) => setCode(recovery ? v : v.replace(/\D/g, '').slice(0, 6))}
          keyboardType={recovery ? 'default' : 'number-pad'}
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete={recovery ? 'off' : 'one-time-code'}
          textContentType="oneTimeCode"
          autoCapitalize="none"
          maxLength={recovery ? 20 : 6}
          autoFocus
          onSubmitEditing={submit}
        />
        <Button title="Confirmar" onPress={submit} loading={busy} disabled={!valid} />
        <Button
          title={recovery ? 'Usar o código do app autenticador' : 'Perdi o acesso ao app: usar código de recuperação'}
          variant="ghost"
          style={{ marginTop: 8 }}
          onPress={() => {
            setRecovery(!recovery);
            setCode('');
            setError(null);
          }}
        />
      </View>
    </Screen>
  );
}

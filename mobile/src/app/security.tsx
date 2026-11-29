import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Platform, Share, View } from 'react-native';
import { Button, Card, Divider, ErrorNote, Field, Loading, Pill, Row, Screen, SectionTitle, SuccessNote, T } from '../components/ui';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-state';
import { ask } from '../lib/dialog';
import { mfaFlow } from '../lib/mfa-flow';
import { queryClient, useApi } from '../lib/query';
import { useTheme } from '../lib/theme';
import type { DeviceSession, MfaSetup, MfaStatus, Session, User } from '../lib/types';
import { timeAgo } from '../lib/format';

/** US55 (2FA) e US54 (aparelhos conectados) — Perfil → Segurança. Também recebe o admin que precisa ativar o 2FA. */
export default function Security() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ setup?: string }>();
  const { user, signIn, setUser } = useApp();
  const [setupToken] = useState(() => (params.setup ? mfaFlow.get() : null));
  const setupOnly = !!setupToken && setupToken.kind === 'setup' && !user;
  const status = useApi<MfaStatus>(user ? '/me/mfa/status' : null);
  const sessions = useApi<DeviceSession[]>(user ? '/me/sessions' : null);

  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'idle' | 'disable' | 'regen'>('idle');

  const client = setupOnly ? api.withToken(setupToken.token) : api;

  const startSetup = async () => {
    setError(null);
    setBusy(true);
    try {
      setSetup(await client.post<MfaSetup>('/me/mfa/setup'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // Admin vindo do login: já começa a configuração
  useEffect(() => {
    // Início único da configuração (a função só altera o estado depois da resposta da API)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (setupOnly && !setup) void startSetup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupOnly]);

  const enable = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await client.post<{ recoveryCodes: string[]; user: User; session?: Session }>('/me/mfa/enable', { code });
      setCodes(r.recoveryCodes);
      setSetup(null);
      setCode('');
      if (r.session) {
        // Admin: a sessão completa só sai depois de ativar o 2FA
        mfaFlow.clear();
        await signIn(r.session.token, r.session.user);
      } else {
        setUser(r.user);
        void queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmAction = async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode === 'disable') {
        await api.post('/me/mfa/disable', { password, code });
        setOk('Verificação em duas etapas desativada.');
        if (user) setUser({ ...user, mfaEnabled: false });
      } else {
        const r = await api.post<{ recoveryCodes: string[] }>('/me/mfa/recovery-codes', { password, code });
        setCodes(r.recoveryCodes);
      }
      setMode('idle');
      setPassword('');
      setCode('');
      void status.refetch();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    if (!codes) return;
    await Clipboard.setStringAsync(codes.join('\n'));
    setOk('Códigos copiados.');
  };
  const shareCodes = async () => {
    if (!codes) return;
    await Share.share({ message: `Códigos de recuperação — Mobilidade Urbana\n\n${codes.join('\n')}` }).catch(() => undefined);
  };

  const revoke = (s: DeviceSession) =>
    ask('Desconectar aparelho?', `${s.deviceLabel} precisará entrar de novo.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desconectar',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.del(`/me/sessions/${s.id}`);
            void sessions.refetch();
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);
  const revokeOthers = () =>
    ask('Sair dos outros aparelhos?', 'Todos os outros aparelhos precisarão entrar de novo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair dos outros',
        style: 'destructive',
        onPress: async () => {
          try {
            const r = await api.post<{ revoked: number }>('/me/sessions/revoke-others');
            setOk(`${r.revoked} aparelho(s) desconectado(s).`);
            void sessions.refetch();
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);

  const enabled = user?.mfaEnabled || status.data?.enabled;

  return (
    <Screen
      title={setupOnly ? 'Ative a verificação em duas etapas' : 'Segurança'}
      subtitle={setupOnly ? 'Obrigatória para administradores' : 'Verificação em duas etapas e aparelhos'}
    >
      <View style={{ maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        {error && <ErrorNote message={error} />}
        {ok && <SuccessNote message={ok} />}

        {codes ? (
          <Card style={{ gap: 10 }}>
            <T v="h3">Guarde seus códigos de recuperação</T>
            <T v="small">Cada código entra uma vez, se você perder o celular com o app autenticador. Eles não serão mostrados de novo.</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {codes.map((c) => (
                <View
                  key={c}
                  style={{ backgroundColor: theme.colors.tint, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, minWidth: 120 }}
                >
                  <T v="mono" style={{ fontSize: 14 }} accessibilityLabel={c.split('').join(' ')}>
                    {c}
                  </T>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button title="Copiar" icon="copy" variant="secondary" onPress={copyCodes} style={{ flex: 1 }} />
              {Platform.OS !== 'web' && (
                <Button title="Compartilhar" icon="share" variant="secondary" onPress={shareCodes} style={{ flex: 1 }} />
              )}
            </View>
            <Button
              title="Concluir"
              onPress={() => {
                setCodes(null);
                if (setupToken) router.replace((setupToken.next ?? '/home') as never);
              }}
            />
          </Card>
        ) : setup ? (
          <Card style={{ gap: 12 }}>
            <T v="h3">1. Escaneie o QR no app autenticador</T>
            <View style={{ alignItems: 'center' }}>
              <Image
                source={{ uri: setup.qrDataUrl }}
                style={{ width: 220, height: 220, backgroundColor: '#fff', borderRadius: 8 }}
                accessibilityLabel="QR Code para o app autenticador"
              />
            </View>
            <T v="small">Ou digite a chave manualmente:</T>
            <View style={{ backgroundColor: theme.colors.tint, borderRadius: 8, padding: 10 }}>
              <T v="mono" style={{ fontSize: 13 }} accessibilityLabel={`Chave ${setup.secret.split('').join(' ')}`}>
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </T>
            </View>
            <Button title="Copiar chave" icon="copy" variant="ghost" onPress={() => void Clipboard.setStringAsync(setup.secret)} />
            <T v="h3">2. Digite o código que aparece no app</T>
            <Field
              label="Código de 6 números"
              icon="shield"
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              onSubmitEditing={enable}
            />
            <Button title="Ativar" onPress={enable} loading={busy} disabled={code.length !== 6} />
          </Card>
        ) : setupOnly ? (
          <Loading label="Preparando a configuração…" />
        ) : (
          <>
            <SectionTitle>Verificação em duas etapas</SectionTitle>
            <Card style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="h3" style={{ flex: 1 }}>
                  Código do app autenticador ao entrar
                </T>
                <Pill label={enabled ? 'Ativa' : 'Desativada'} tone={enabled ? 'green' : 'amber'} />
              </View>
              <T v="small">
                Além da senha, o login pede um código que muda a cada 30 segundos. Protege sua conta mesmo se alguém descobrir a senha.
              </T>
              {enabled && status.data && <T v="caption">{status.data.recoveryCodesLeft} código(s) de recuperação disponíveis</T>}
              {!enabled ? (
                <Button title="Ativar" icon="shield" onPress={startSetup} loading={busy} />
              ) : mode === 'idle' ? (
                <View style={{ gap: 8 }}>
                  <Button title="Gerar novos códigos de recuperação" variant="secondary" onPress={() => setMode('regen')} />
                  {user?.role !== 'admin' && <Button title="Desativar" variant="ghost" onPress={() => setMode('disable')} />}
                </View>
              ) : (
                <View>
                  <Field
                    label="Senha atual"
                    icon="lock"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete="password"
                  />
                  <Field
                    label="Código do app autenticador"
                    icon="shield"
                    value={code}
                    onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={6}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button title="Cancelar" variant="secondary" onPress={() => setMode('idle')} style={{ flex: 1 }} />
                    <Button
                      title={mode === 'disable' ? 'Desativar' : 'Gerar códigos'}
                      variant={mode === 'disable' ? 'danger' : 'primary'}
                      onPress={confirmAction}
                      loading={busy}
                      disabled={!password || code.length !== 6}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              )}
            </Card>

            <SectionTitle action={(sessions.data?.length ?? 0) > 1 ? 'Sair dos outros' : undefined} onAction={revokeOthers}>
              Aparelhos conectados
            </SectionTitle>
            <Card style={{ paddingVertical: 4 }}>
              {sessions.isLoading && <Loading />}
              {(sessions.data ?? []).map((s, i) => (
                <View key={s.id}>
                  {i > 0 && <Divider />}
                  <Row
                    icon={/Android|iPhone|celular/.test(s.deviceLabel) ? 'phone' : 'globe'}
                    title={s.deviceLabel + (s.current ? ' (este aparelho)' : '')}
                    subtitle={`Ativo ${timeAgo(s.lastSeenAt)} · entrou em ${new Date(s.createdAt).toLocaleDateString('pt-BR')}`}
                    right={
                      s.current ? undefined : (
                        <Button
                          title="Sair"
                          variant="ghost"
                          onPress={() => revoke(s)}
                          style={{ minHeight: 44, paddingVertical: 6, paddingHorizontal: 10 }}
                        />
                      )
                    }
                  />
                </View>
              ))}
            </Card>
            <T v="caption" style={{ marginTop: 8 }}>
              Favoritas, histórico e preferências sincronizam entre todos os aparelhos conectados.
            </T>
          </>
        )}
      </View>
    </Screen>
  );
}

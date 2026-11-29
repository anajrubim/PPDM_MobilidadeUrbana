import { useState } from 'react';
import { Button, Card, ErrorNote, Field, Loading, Screen, SuccessNote, T } from '../components/ui';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-state';
import { ask } from '../lib/dialog';
import { triggerEmergency } from '../lib/emergency';
import { useCurrentLocation } from '../lib/location';
import { queryClient, useApi } from '../lib/query';
import type { EmergencyContact } from '../lib/types';

/** RF61 — contato de emergência e teste do botão (cria link de localização de 2 h e abre o compartilhamento). */
export default function Emergency() {
  const { user } = useApp();
  const contact = useApi<EmergencyContact | null>('/me/emergency-contact');
  const { position } = useCurrentLocation();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Preenche o formulário uma vez quando o contato salvo chega
  if (contact.isSuccess && !loaded) {
    setLoaded(true);
    setName(contact.data?.name ?? '');
    setPhone(contact.data?.phone ?? '');
    setEmail(contact.data?.email ?? '');
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.put('/me/emergency-contact', { name: name.trim(), phone: phone.trim() || null, email: email.trim() || null });
      await queryClient.invalidateQueries({ queryKey: ['me', 'emergency-contact'] });
      setOk('Contato salvo.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    ask('Remover contato?', 'O botão de emergência continuará funcionando, sem o nome do contato na mensagem.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          await api.del('/me/emergency-contact').catch(() => undefined);
          setName('');
          setPhone('');
          setEmail('');
          await queryClient.invalidateQueries({ queryKey: ['me', 'emergency-contact'] });
        },
      },
    ]);

  const test = async () => {
    if (!user || !position) return setError('Aguardando sua localização.');
    setError(null);
    try {
      const r = await triggerEmergency({ name: user.name, position });
      setOk(r === 'copied' ? 'Mensagem copiada. Cole na conversa com seu contato.' : 'Link de localização criado (vale 2 h).');
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (contact.isLoading)
    return (
      <Screen title="Contato de emergência">
        <Loading />
      </Screen>
    );
  return (
    <Screen title="Contato de emergência" subtitle="Usado pelo botão Emergência na viagem">
      <Card style={{ gap: 10 }}>
        <Field label="Nome" value={name} onChangeText={setName} icon="user" maxLength={80} />
        <Field label="Telefone (opcional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="phone" maxLength={20} />
        <Field
          label="E-mail (opcional)"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          icon="mail"
          maxLength={120}
        />
        <T v="caption">
          Nada é enviado automaticamente: o botão cria um link com sua localização por 2 horas e abre o compartilhamento com a mensagem
          pronta.
        </T>
      </Card>
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}
      <Button
        title="Salvar contato"
        icon="check"
        onPress={() => void save()}
        loading={busy}
        disabled={name.trim().length < 2}
        style={{ marginTop: 12 }}
      />
      {contact.data && <Button title="Remover contato" variant="ghost" onPress={remove} style={{ marginTop: 6 }} />}
      <Button title="Enviar emergência agora" icon="phone" variant="danger" onPress={() => void test()} style={{ marginTop: 16 }} />
    </Screen>
  );
}

import { useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { API_URL, apiSession, errorText } from '../lib/api';
import { isAvailable } from '../lib/capabilities';
import { useDataSaver } from '../lib/data-saver';
import { pickPhoto, uploadStopPhoto } from '../lib/photos';
import { queryClient, useApi } from '../lib/query';
import { useTheme } from '../lib/theme';
import type { StopPhoto } from '../lib/types';
import { Icon } from './Icon';
import { Button, Card, ErrorNote, Pill, Segment, SuccessNote, T, TextArea } from './ui';

/** E-02 (US48, RF41) — galeria das fotos aprovadas do ponto e envio de foto ou denúncia com foto. */
export function StopPhotos({
  stopId,
  loggedIn,
  position,
}: {
  stopId: number;
  loggedIn: boolean;
  position: { latitude: number; longitude: number } | null;
}) {
  const theme = useTheme();
  const saver = useDataSaver();
  // Economia de dados: fotos só ao tocar (D-03)
  const [show, setShow] = useState(!saver);
  const photos = useApi<StopPhoto[]>(show ? `/stops/${stopId}/photos` : null);
  const [zoom, setZoom] = useState<StopPhoto | null>(null);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [kind, setKind] = useState<'photo' | 'damage'>('photo');
  const [desc, setDesc] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const src = (p: StopPhoto) => {
    const token = apiSession.getToken();
    return { uri: `${API_URL}${p.url}`, headers: token && Platform.OS !== 'web' ? { Authorization: `Bearer ${token}` } : undefined };
  };

  const choose = async (from: 'camera' | 'library') => {
    setError(null);
    setOk(null);
    try {
      const r = await pickPhoto(from);
      if (r) setDraft(r.uri);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      // expo-image-picker perde o retorno quando o Android recria a tela (ex.: mudou a fonte ou girou o aparelho)
      setError(
        /unregistered ActivityResultLauncher/i.test(msg)
          ? 'A tela foi recriada pelo Android. Toque de novo; se continuar, feche e abra o app.'
          : msg || 'Não foi possível abrir a câmera',
      );
    }
  };

  const send = async () => {
    if (!draft) return;
    setSending(true);
    setError(null);
    try {
      await uploadStopPhoto(stopId, draft, { kind, description: desc.trim() || undefined, position });
      setDraft(null);
      setDesc('');
      setOk(
        kind === 'damage'
          ? 'Denúncia enviada com a foto. Você será avisado quando for analisada.'
          : 'Foto enviada! Ela aparece aqui depois de aprovada.',
      );
      await queryClient.invalidateQueries({ queryKey: ['stops'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  const list = photos.data ?? [];
  return (
    <View style={{ marginTop: 18 }}>
      <T v="label" style={{ marginBottom: 8 }}>
        Fotos do ponto
      </T>
      {!show ? (
        <Button title="Carregar fotos" icon="camera" variant="secondary" onPress={() => setShow(true)} />
      ) : list.length === 0 ? (
        <T v="small">Nenhuma foto aprovada ainda{loggedIn ? '. Seja o primeiro a enviar.' : '.'}</T>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {list.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="imagebutton"
              accessibilityLabel={p.description ?? 'Foto do ponto'}
              onPress={() => setZoom(p)}
            >
              <Image source={src(p)} style={{ width: 120, height: 90, borderRadius: 10, backgroundColor: theme.colors.tint }} />
              {p.status !== 'approved' && (
                <View style={{ position: 'absolute', left: 4, top: 4 }}>
                  <Pill label={p.status === 'pending' ? 'Em análise' : 'Recusada'} tone={p.status === 'pending' ? 'amber' : 'red'} />
                </View>
              )}
            </Pressable>
          ))}
        </ScrollView>
      )}

      {loggedIn && (
        <Card style={{ marginTop: 10, gap: 8 }}>
          {draft ? (
            <>
              <Image source={{ uri: draft }} style={{ width: '100%', height: 180, borderRadius: 10 }} resizeMode="cover" />
              <Segment
                options={[
                  { key: 'photo', label: 'Foto do ponto' },
                  { key: 'damage', label: 'Denunciar dano' },
                ]}
                value={kind}
                onChange={setKind}
              />
              <TextArea
                label={kind === 'damage' ? 'O que está errado? (obrigatório)' : 'Descrição (opcional)'}
                value={desc}
                onChangeText={setDesc}
                max={500}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title="Enviar"
                  icon="upload"
                  onPress={() => void send()}
                  loading={sending}
                  disabled={kind === 'damage' && desc.trim().length < 3}
                  style={{ flex: 1 }}
                />
                <Button title="Descartar" variant="ghost" onPress={() => setDraft(null)} />
              </View>
            </>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {isAvailable('camera') && (
                <Button
                  title="Fotografar"
                  icon="camera"
                  variant="secondary"
                  onPress={() => void choose('camera')}
                  style={{ flexGrow: 1 }}
                />
              )}
              <Button title="Da galeria" icon="upload" variant="secondary" onPress={() => void choose('library')} style={{ flexGrow: 1 }} />
            </View>
          )}
          <T v="caption">A foto é reduzida no aparelho e os dados de localização do arquivo são removidos. Até 10 fotos por dia.</T>
        </Card>
      )}
      {error && <ErrorNote message={error} />}
      {ok && <SuccessNote message={ok} />}

      <Modal visible={!!zoom} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar foto"
          onPress={() => setZoom(null)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', padding: 16 }}
        >
          {zoom && <Image source={src(zoom)} style={{ width: '100%', height: '70%' }} resizeMode="contain" />}
          {zoom?.description ? (
            <T v="body" color="#fff" center style={{ marginTop: 12 }}>
              {zoom.description}
            </T>
          ) : null}
          <View style={{ position: 'absolute', top: 40, right: 20 }}>
            <Icon name="close" size={28} color="#fff" />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

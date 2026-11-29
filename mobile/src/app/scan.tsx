import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Card, ErrorNote, Field, Screen, T } from '../components/ui';
import { api, errorText } from '../lib/api';
import { isAvailable, UNAVAILABLE_REASON } from '../lib/capabilities';
import { parseStopQr, resolveStopQr } from '../lib/qr';
import { useTheme } from '../lib/theme';

/** US45 — lê o QR Code do ponto e abre a parada. Sem câmera: digita o código impresso. */
export default function Scan() {
  const theme = useTheme();
  const camera = isAvailable('camera') && Platform.OS !== 'web';
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);

  const open = async (raw: string) => {
    if (handled.current) return;
    const qr = parseStopQr(raw);
    if (!qr) {
      setError('Este QR Code não é de um ponto do Mobilidade Urbana.');
      return;
    }
    handled.current = true;
    setBusy(true);
    setError(null);
    try {
      const id = await resolveStopQr(qr);
      if (!id) throw new Error('Ponto não encontrado. Confira o código impresso.');
      void api.post('/usage', { kind: 'qr_scan', stopId: id }).catch(() => undefined);
      router.replace(`/stops/${id}`);
    } catch (e) {
      handled.current = false;
      setError(e instanceof Error && !('status' in e) ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Ler QR Code do ponto" subtitle="Aponte a câmera para o adesivo no ponto">
      {camera ? (
        <CameraBox onScan={(t) => void open(t)} />
      ) : (
        <Card>
          <T v="small">{Platform.OS === 'web' ? 'No navegador, digite o código impresso no ponto.' : UNAVAILABLE_REASON.camera}</T>
        </Card>
      )}
      {error && <ErrorNote message={error} />}
      <View style={{ marginTop: 16, gap: 8 }}>
        <Field
          label="Ou digite o código do ponto"
          placeholder="Ex.: P001"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          icon="qr"
          maxLength={20}
        />
        <Button title="Abrir ponto" icon="pin" onPress={() => void open(code)} loading={busy} disabled={code.trim().length < 2} />
      </View>
      <T v="caption" style={{ marginTop: 12, color: theme.colors.textFaint }}>
        O QR do ponto abre direto os horários e as linhas que passam ali, mesmo sem conta.
      </T>
    </Screen>
  );
}

function CameraBox({ onScan }: { onScan: (text: string) => void }) {
  const theme = useTheme();
  const [perm, request] = useCameraPermissions();
  if (!perm) return null;
  if (!perm.granted) {
    return (
      <Card style={{ gap: 8 }}>
        <T v="body">Precisamos da câmera para ler o QR Code.</T>
        <Button title="Permitir câmera" icon="camera" onPress={() => void request()} />
      </Card>
    );
  }
  return (
    <View style={{ height: 320, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={(r) => onScan(r.data)}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 60,
          left: '20%',
          right: '20%',
          bottom: 60,
          borderWidth: 3,
          borderColor: theme.colors.amber,
          borderRadius: 16,
        }}
      />
    </View>
  );
}

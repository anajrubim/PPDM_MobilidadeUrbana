import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Card, ErrorNote, Field, Screen, T } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { isAvailable } from '../../lib/capabilities';
import { cardDigits, isValidCardNumber } from '../../lib/cards';
import { queryClient } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import type { TransportCard } from '../../lib/types';

/** US49 — novo cartão: escaneia o código de barras (ou QR) ou digita o número. */
export default function NewCard() {
  const theme = useTheme();
  const [number, setNumber] = useState('');
  const [label, setLabel] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [perm, request] = useCameraPermissions();
  const camera = isAvailable('camera') && Platform.OS !== 'web';
  const done = useRef(false);

  const digits = cardDigits(number);
  const valid = isValidCardNumber(digits);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post<TransportCard>('/me/cards', { number: digits, label: label.trim() || null });
      await queryClient.invalidateQueries({ queryKey: ['me', 'cards'] });
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Adicionar cartão" subtitle="Escaneie ou digite o número">
      {camera &&
        (scanning && perm?.granted ? (
          <View style={{ height: 240, borderRadius: 16, overflow: 'hidden', marginBottom: 12 }}>
            <CameraView
              style={{ flex: 1 }}
              barcodeScannerSettings={{ barcodeTypes: ['code128', 'ean13', 'itf14', 'codabar', 'code39', 'qr'] }}
              onBarcodeScanned={(r) => {
                if (done.current) return;
                const d = cardDigits(r.data);
                if (d.length < 8) return;
                done.current = true;
                setNumber(d);
                setScanning(false);
              }}
            />
            <View
              pointerEvents="none"
              style={{ position: 'absolute', top: '40%', left: 20, right: 20, height: 2, backgroundColor: theme.colors.red }}
            />
          </View>
        ) : (
          <Button
            title="Escanear código de barras"
            icon="barcode"
            variant="secondary"
            onPress={async () => {
              done.current = false;
              if (!perm?.granted && !(await request()).granted) {
                setError('Permita o uso da câmera para escanear o cartão.');
                return;
              }
              setScanning(true);
            }}
            style={{ marginBottom: 12 }}
          />
        ))}
      <Card style={{ gap: 10 }}>
        <Field
          label="Número do cartão"
          value={number}
          onChangeText={(v) => setNumber(cardDigits(v))}
          keyboardType="number-pad"
          placeholder="8 a 20 dígitos"
          icon="card"
          maxLength={20}
          error={number && !valid ? 'O número tem de 8 a 20 dígitos' : null}
        />
        <Field label="Apelido (opcional)" value={label} onChangeText={setLabel} placeholder="Ex.: Cartão do trabalho" maxLength={40} />
        <T v="caption">
          Guardamos só os 4 últimos dígitos e uma assinatura do número para evitar duplicidade. O número completo não fica salvo.
        </T>
      </Card>
      {error && <ErrorNote message={error} />}
      <Button title="Salvar cartão" icon="check" onPress={() => void save()} loading={busy} disabled={!valid} style={{ marginTop: 14 }} />
    </Screen>
  );
}

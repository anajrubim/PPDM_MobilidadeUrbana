import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ErrorNote, Loading, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { resolveStopQr } from '../../lib/qr';

/** US45 — link impresso no ponto (/p/<código>) aberto no app web ou pelo deep link: vai para a parada. */
export default function PublicStopLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    void resolveStopQr({ kind: 'code', code: String(code ?? '').toUpperCase() })
      .then((id) => {
        if (!id) return setMissing(true);
        void api.post('/usage', { kind: 'qr_scan', stopId: id }).catch(() => undefined);
        router.replace(`/stops/${id}`);
      })
      .catch(() => setMissing(true));
  }, [code]);
  return (
    <Screen title="Ponto de parada">
      {missing ? <ErrorNote message="Ponto não encontrado." /> : <Loading label="Abrindo o ponto…" />}
    </Screen>
  );
}

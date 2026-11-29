import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { TransitMap, type MapPath, type MapPoint } from '../../components/map';
import { AlertBanner, Button, Card, Empty, ErrorNote, LineBadge, Pill, Screen, SpeakButton, SuccessNote, T } from '../../components/ui';
import {
  canRecalculate,
  initialState,
  legPath,
  planFromOption,
  simulateReadings,
  statusText,
  step,
  type Reading,
  type TripEvent,
  type TripState,
} from '../../lib/active-trip';
import { activeTripStore, type ActiveTripRequest } from '../../lib/active-trip-store';
import { api, errorText } from '../../lib/api';
import { useApp } from '../../lib/app-state';
import { useDataSaver } from '../../lib/data-saver';
import { triggerEmergency } from '../../lib/emergency';
import { formatDistance } from '../../lib/geo';
import { presentLocal } from '../../lib/notifications';
import { usePreferences } from '../../lib/preferences';
import { queryClient, useApi } from '../../lib/query';
import { useTheme } from '../../lib/theme';
import { speak } from '../../lib/tts';
import type { LiveLine, PlanResult, Trip } from '../../lib/types';

/** F-04 — espera antes do recálculo automático. */
const AUTO_RECALC_S = 10;

/** F-02 — Viagem ativa (US50): acompanha o trajeto pelo GPS, confirma o embarque, avisa a descida e recalcula. */
export default function ActiveTrip() {
  const theme = useTheme();
  const { user } = useApp();
  const { prefs } = usePreferences();
  const saver = useDataSaver();
  const [req, setReq] = useState<ActiveTripRequest | null>(() => activeTripStore.get());
  const plan = req?.plan ?? null;
  const [state, setState] = useState<TripState | null>(() => (req ? initialState(req.plan) : null));
  const [tripId, setTripId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [gpsDenied, setGpsDenied] = useState(false);
  const lastRecalc = useRef<number | null>(null);
  const stateRef = useRef(state);
  const planRef = useRef(plan);
  useEffect(() => {
    planRef.current = plan;
  }, [plan]);
  // O percurso simulado fica disponível também no APK de release (rotulado como demonstração) para testar sem andar de ônibus.
  const demoAllowed = true;

  const leg = plan && state ? plan.legs[state.legIndex] : undefined;
  const busLine = leg?.type === 'bus' ? leg.line.id : null;
  // Veículos simulados da linha esperada (validação do embarque)
  const live = useApi<LiveLine>(busLine && !simulating ? `/lines/${busLine}/vehicles` : null, { refetchInterval: 15_000 });
  const vehiclesRef = useRef<{ lineId: number; lat: number; lng: number }[]>([]);
  useEffect(() => {
    vehiclesRef.current = (live.data?.vehicles ?? []).map((v) => ({ lineId: v.lineId, lat: v.lat, lng: v.lng }));
  }, [live.data]);

  // Registra a viagem (planejada) para depois gravar o resultado do embarque (RF81)
  useEffect(() => {
    if (!req || !user || tripId || req.busLegs.length === 0) return;
    void api
      .post<Trip>('/me/trips/planned', { legs: req.busLegs, walkMin: req.walkMin })
      .then((t) => setTripId(t.id))
      .catch(() => undefined);
  }, [req, user, tripId]);

  const say = useCallback((text: string) => prefs.tts && speak(text), [prefs.tts]);

  const handleEvents = useCallback(
    (events: TripEvent[]) => {
      for (const e of events) {
        if (e.type === 'get_off_soon') {
          // F-03 — notificação local + vibração + voz, uma vez por perna
          const body = `Prepare-se para descer em ${e.stopName}`;
          void presentLocal({
            id: `trip-off-${e.legIndex}-${Date.now()}`,
            title: 'Seu ponto está chegando',
            body,
            lineId: null,
            stopId: null,
            type: 'proximity',
          });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
          say(body);
        } else if (e.type === 'wrong_bus') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
          say(`Atenção: parece que este não é o ônibus ${e.expected}`);
        } else if (e.type === 'boarded' && e.check === 'validated') say(`Você está no ônibus certo, linha ${e.lineCode}`);
        else if (e.type === 'off_route') {
          say('Você saiu do trajeto. Vou recalcular a rota.');
          setCountdown(AUTO_RECALC_S);
        } else if (e.type === 'back_on_route') setCountdown(null);
        else if (e.type === 'arrived') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          say('Você chegou ao destino');
        }
      }
    },
    [say],
  );

  const feed = useCallback(
    (r: Reading, vehicles?: { lineId: number; lat: number; lng: number }[]) => {
      const p = planRef.current;
      const s = stateRef.current;
      if (!p || !s) return;
      const res = step(p, s, r, { vehicles: vehicles ?? vehiclesRef.current });
      stateRef.current = res.state;
      setState(res.state);
      handleEvents(res.events);
    },
    [handleEvents],
  );

  // GPS em primeiro plano (5 s/10 m; 15 s com economia de dados)
  useEffect(() => {
    if (!plan || simulating || Platform.OS === 'web') return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    void (async () => {
      const perm = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (!perm || perm.status !== 'granted') {
        setGpsDenied(true);
        return;
      }
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: saver ? 15_000 : 5_000, distanceInterval: 10, mayShowUserSettingsDialog: false },
        (pos) =>
          feed({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            t: pos.timestamp,
            speedKmh: pos.coords.speed != null && pos.coords.speed >= 0 ? pos.coords.speed * 3.6 : null,
          }),
      ).catch(() => null);
      if (cancelled) s?.remove();
      else sub = s;
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [plan, simulating, saver, feed]);

  // Modo demonstração: percorre o trajeto com posições geradas (o "veículo" simulado acompanha a posição)
  useEffect(() => {
    if (!simulating || !plan) return;
    const readings = simulateReadings(plan, Date.now(), 5);
    let i = 0;
    const id = setInterval(() => {
      const r = readings[i++];
      if (!r || stateRef.current?.status === 'arrived') {
        clearInterval(id);
        setSimulating(false);
        return;
      }
      const cur = planRef.current?.legs[stateRef.current?.legIndex ?? 0];
      feed(r, cur?.type === 'bus' ? [{ lineId: cur.line.id, lat: r.lat, lng: r.lng }] : []);
    }, 400);
    return () => clearInterval(id);
  }, [simulating, plan, feed]);

  // F-04 — recálculo: /plan a partir da posição atual até o mesmo destino (máx. 1 por minuto)
  const recalc = useCallback(async () => {
    const p = planRef.current;
    const s = stateRef.current;
    setCountdown(null);
    if (!p || !s?.last) return;
    if (!canRecalculate(lastRecalc.current, Date.now())) {
      setInfo('Recalculado há pouco. Tente de novo em 1 minuto.');
      return;
    }
    lastRecalc.current = Date.now();
    try {
      const d = p.destination;
      const r = await api.get<PlanResult>(
        `/plan?fromLat=${s.last.lat.toFixed(5)}&fromLng=${s.last.lng.toFixed(5)}&fromLabel=${encodeURIComponent('Minha localização')}&toLat=${d.lat.toFixed(5)}&toLng=${d.lng.toFixed(5)}&toLabel=${encodeURIComponent(d.name)}`,
      );
      const best = r.options[0];
      if (!best) {
        setError('Não encontramos outra rota daqui. Siga a pé até um ponto próximo e tente de novo.');
        return;
      }
      const next: ActiveTripRequest = {
        plan: planFromOption(best.legs, d),
        busLegs: best.legs.flatMap((l) => (l.type === 'bus' ? [{ lineId: l.line.id, originStopId: l.from.id, destStopId: l.to.id }] : [])),
        walkMin: best.walkMin,
        title: req?.title ?? d.name,
      };
      activeTripStore.set(next);
      planRef.current = next.plan;
      setReq(next);
      const fresh = { ...initialState(next.plan), distanceM: s.distanceM, last: s.last, startedAt: s.startedAt };
      stateRef.current = fresh;
      setState(fresh);
      setInfo('Rota recalculada a partir de onde você está.');
      say('Rota recalculada');
    } catch (e) {
      setError(errorText(e));
    }
  }, [req, say]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      // Fim da contagem: recalcula (o estado muda pela resposta do /plan)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void recalc();
      return;
    }
    const id = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(id);
  }, [countdown, recalc]);

  const sendOutcome = async (o: 'ok' | 'missed' | 'wrong_bus') => {
    setError(null);
    if (!tripId) {
      setOutcome(o);
      return;
    }
    try {
      const r = await api.post<Trip & { pointsAwarded?: number }>(`/me/trips/${tripId}/outcome`, {
        outcome: o,
        distanceM: Math.round(state?.distanceM ?? 0),
      });
      setOutcome(o);
      if (r.pointsAwarded) setInfo(`Obrigado! Você ganhou ${r.pointsAwarded} ponto.`);
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const emergency = async () => {
    const pos = state?.last ?? null;
    if (!user || !pos) {
      setError(!user ? 'Entre na sua conta para usar o botão de emergência.' : 'Aguardando sua localização para o botão de emergência.');
      return;
    }
    try {
      const r = await triggerEmergency({
        name: user.name,
        position: { latitude: pos.lat, longitude: pos.lng },
        lineId: busLine,
        context: leg?.type === 'bus' ? `Estou na linha ${leg.line.code}` : undefined,
      });
      setInfo(
        r === 'copied' ? 'Mensagem de emergência copiada. Cole na conversa com seu contato.' : 'Link de localização criado (vale 2 h).',
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const paths = useMemo<MapPath[]>(
    () =>
      (plan?.legs ?? []).map((l, i) => ({
        id: `leg${i}`,
        coords: legPath(l),
        color: l.type === 'bus' ? (l.line.color ?? theme.colors.primary) : theme.colors.textFaint,
      })),
    [plan, theme.colors.primary, theme.colors.textFaint],
  );
  const points = useMemo<MapPoint[]>(() => {
    if (!plan) return [];
    const pts: MapPoint[] = plan.legs.flatMap((l, i) =>
      l.type === 'bus'
        ? [
            {
              id: `b${i}`,
              coord: { latitude: l.from.lat, longitude: l.from.lng },
              kind: 'highlight' as const,
              label: `Embarque ${l.line.code}: ${l.from.name}`,
              color: l.line.color,
            },
            {
              id: `d${i}`,
              coord: { latitude: l.to.lat, longitude: l.to.lng },
              kind: 'stop' as const,
              label: `Desembarque: ${l.to.name}`,
              color: l.line.color,
            },
          ]
        : [],
    );
    pts.push({
      id: 'dest',
      coord: { latitude: plan.destination.lat, longitude: plan.destination.lng },
      kind: 'highlight',
      label: plan.destination.name,
    });
    return pts;
  }, [plan]);

  if (!plan || !state) {
    return (
      <Screen title="Viagem ativa">
        <Empty
          icon="route"
          title="Nenhuma viagem em andamento"
          text="Escolha uma opção no planejador ou uma rota sua e toque em “Iniciar viagem”."
        />
        <Button title="Planejar viagem" icon="route" onPress={() => router.replace('/plan')} />
      </Screen>
    );
  }

  const user_ = state.last ? { latitude: state.last.lat, longitude: state.last.lng } : null;
  const banner = statusText(plan, state);
  const tone =
    state.status === 'off_route' || state.boarding === 'wrong_bus'
      ? 'red'
      : state.boarding === 'validated' || state.status === 'arrived'
        ? 'green'
        : 'blue';
  const toneColor = tone === 'red' ? theme.colors.red : tone === 'green' ? theme.colors.green : theme.colors.primary;
  const nextStops = leg?.type === 'bus' ? [leg.from, leg.to] : leg ? [leg.to] : [];
  const finished = state.status === 'arrived';

  return (
    <Screen title="Viagem ativa" subtitle={req?.title}>
      <TransitMap height={240} paths={paths} points={points} user={user_} />
      <Card style={{ marginTop: 12, borderColor: toneColor, borderWidth: 2 }}>
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {leg?.type === 'bus' && <LineBadge code={leg.line.code} color={leg.line.color ?? theme.colors.primary} />}
          <T v="h3" color={toneColor} style={{ flex: 1 }}>
            {banner}
          </T>
          <SpeakButton text={banner} />
        </View>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <Pill label={`Etapa ${Math.min(state.legIndex + 1, plan.legs.length)} de ${plan.legs.length}`} />
          <Pill label={`${formatDistance(state.distanceM)} percorridos`} tone="green" />
          {state.boarding === 'unconfirmed' && <Pill label="Embarque não confirmado" tone="amber" />}
        </View>
      </Card>

      {state.status === 'off_route' && (
        <View style={{ marginTop: 10, gap: 8 }}>
          <AlertBanner
            kind="detour"
            title="Você saiu do trajeto"
            message={countdown !== null ? `Recalculando em ${countdown} s…` : 'Quer uma nova rota a partir daqui?'}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Recalcular agora" icon="refresh" onPress={() => void recalc()} style={{ flex: 1 }} />
            {countdown !== null && <Button title="Cancelar" variant="ghost" onPress={() => setCountdown(null)} />}
          </View>
        </View>
      )}

      {gpsDenied && !simulating && <ErrorNote message="Permita o acesso à localização para acompanhar a viagem." />}
      {Platform.OS === 'web' && !simulating && !finished && (
        <T v="small" style={{ marginTop: 10 }}>
          No navegador, a viagem ativa funciona no modo demonstração. Use o APK para acompanhar pelo GPS.
        </T>
      )}
      {error && <ErrorNote message={error} />}
      {info && <SuccessNote message={info} />}

      {!finished && nextStops.length > 0 && (
        <Card style={{ marginTop: 12 }}>
          <T v="label" style={{ marginBottom: 6 }}>
            Próximas paradas
          </T>
          {nextStops.map((s, i) => (
            <T key={`${s.name}-${i}`} v="body">
              {i === 0 && leg?.type === 'bus' ? 'Embarque: ' : 'Descer em: '}
              {s.name}
            </T>
          ))}
        </Card>
      )}

      {finished ? (
        <Card style={{ marginTop: 12, gap: 10 }}>
          <T v="h3">Como foi o embarque?</T>
          {outcome ? (
            <SuccessNote message="Obrigado! Sua resposta ajuda a melhorar as previsões." />
          ) : (
            <View style={{ gap: 8 }}>
              <Button title="Deu certo" icon="check" variant="success" onPress={() => void sendOutcome('ok')} />
              <Button title="Perdi o ônibus" icon="clock" variant="secondary" onPress={() => void sendOutcome('missed')} />
              <Button title="Peguei o errado" icon="alert" variant="secondary" onPress={() => void sendOutcome('wrong_bus')} />
            </View>
          )}
          <Button
            title="Fechar"
            variant="ghost"
            onPress={() => {
              activeTripStore.clear();
              if (router.canGoBack()) router.back();
              else router.replace('/home');
            }}
          />
        </Card>
      ) : (
        <View style={{ gap: 8, marginTop: 12 }}>
          {demoAllowed && (
            <Button
              title={simulating ? 'Simulando percurso…' : 'Simular percurso (demonstração)'}
              icon="play"
              variant="secondary"
              onPress={() => setSimulating(true)}
              loading={simulating}
            />
          )}
          <Button title="Emergência" icon="phone" variant="danger" onPress={() => void emergency()} />
          <Button
            title="Encerrar viagem"
            variant="ghost"
            onPress={() => {
              stateRef.current = { ...state, status: 'arrived' };
              setState(stateRef.current);
            }}
          />
        </View>
      )}
    </Screen>
  );
}

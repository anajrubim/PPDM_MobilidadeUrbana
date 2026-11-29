import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type { AdminLineDetail, AdminLineStop, AdminStop } from '../../lib/admin-types';
import { lineFormErrors, routeStopsError, type LineFormValues } from '../../lib/admin-forms';
import { errorText } from '../../lib/api';
import { SERVICE_LABEL } from '../../lib/format';
import { useApi } from '../../lib/query';
import { palette } from '../../lib/theme';
import { Button, Card, Chip, ErrorNote, Field, SectionTitle, Segment, T } from '../ui';
import { RouteEditor } from './RouteEditor';

const COLORS = [palette.blue, palette.green, palette.amber, palette.red, palette.purple, palette.gold, '#16A085', '#2C3E50'];

export function emptyLine(): LineFormValues {
  return {
    code: '',
    name: '',
    origin: '',
    destination: '',
    serviceType: 'normal',
    color: palette.blue,
    status: 'active',
    headwayMin: '15',
    firstDeparture: '05:00',
    lastDeparture: '23:00',
  };
}
export function valuesOf(l: AdminLineDetail): LineFormValues {
  return {
    code: l.code,
    name: l.name,
    origin: l.origin,
    destination: l.destination,
    serviceType: l.serviceType,
    color: l.color,
    status: l.status,
    headwayMin: String(l.headwayMin),
    firstDeparture: l.firstDeparture,
    lastDeparture: l.lastDeparture,
  };
}

/** B-04 — formulário da linha em seções (dados, horários, trajeto). Coluna única no celular, duas no PC. */
export function LineForm({
  initial,
  initialStops,
  onSubmit,
  submitLabel,
}: {
  initial: LineFormValues;
  initialStops: AdminLineStop[];
  onSubmit: (body: object) => Promise<void>;
  submitLabel: string;
}) {
  const { width } = useWindowDimensions();
  const two = width >= 900;
  const [v, setV] = useState(initial);
  const [route, setRoute] = useState(initialStops);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const allStops = useApi<AdminStop[]>('/admin/stops');
  const errs = touched ? lineFormErrors(v) : {};
  const set = (k: keyof LineFormValues) => (t: string) => setV((cur) => ({ ...cur, [k]: t }));

  const submit = async () => {
    setTouched(true);
    const fe = lineFormErrors(v);
    const re = routeStopsError(route);
    if (Object.keys(fe).length || re) {
      setError(re ?? 'Confira os campos destacados');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        code: v.code.trim(),
        name: v.name.trim(),
        origin: v.origin.trim(),
        destination: v.destination.trim(),
        serviceType: v.serviceType,
        color: v.color,
        status: v.status,
        headwayMin: Number(v.headwayMin),
        firstDeparture: v.firstDeparture,
        lastDeparture: v.lastDeparture,
        stops: route.map((s) => ({ stopId: s.stopId, offsetMin: s.offsetMin })),
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const row = (a: React.ReactNode, b: React.ReactNode) =>
    two ? (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>{a}</View>
        <View style={{ flex: 1 }}>{b}</View>
      </View>
    ) : (
      <>
        {a}
        {b}
      </>
    );

  return (
    <View style={{ gap: 10 }}>
      <SectionTitle>Dados</SectionTitle>
      <Card style={{ gap: 10 }}>
        {row(
          <Field label="Número" value={v.code} onChangeText={set('code')} autoCapitalize="characters" maxLength={10} error={errs.code} />,
          <Field label="Nome" value={v.name} onChangeText={set('name')} maxLength={80} error={errs.name} />,
        )}
        {row(
          <Field label="Origem" value={v.origin} onChangeText={set('origin')} maxLength={80} error={errs.origin} />,
          <Field label="Destino" value={v.destination} onChangeText={set('destination')} maxLength={80} error={errs.destination} />,
        )}
        <T v="label">Tipo de serviço</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {(Object.keys(SERVICE_LABEL) as LineFormValues['serviceType'][]).map((s) => (
            <Chip key={s} label={SERVICE_LABEL[s]} active={v.serviceType === s} onPress={() => setV({ ...v, serviceType: s })} />
          ))}
        </View>
        <T v="label">Cor</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {COLORS.map((c) => (
            <Chip
              key={c}
              label={v.color.toUpperCase() === c.toUpperCase() ? '●' : ' '}
              active={v.color.toUpperCase() === c.toUpperCase()}
              onPress={() => setV({ ...v, color: c })}
            />
          ))}
          <View style={{ width: 130 }}>
            <Field label="Hex" value={v.color} onChangeText={set('color')} autoCapitalize="characters" maxLength={7} error={errs.color} />
          </View>
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: /^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : 'transparent',
            }}
          />
        </View>
        <Segment
          options={[
            { key: 'active', label: 'Ativa' },
            { key: 'inactive', label: 'Inativa' },
          ]}
          value={v.status}
          onChange={(s) => setV({ ...v, status: s })}
        />
      </Card>

      <SectionTitle>Horários</SectionTitle>
      <Card style={{ gap: 10 }}>
        {row(
          <Field
            label="Primeira saída (HH:MM)"
            value={v.firstDeparture}
            onChangeText={set('firstDeparture')}
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            error={errs.firstDeparture}
          />,
          <Field
            label="Última saída (HH:MM)"
            value={v.lastDeparture}
            onChangeText={set('lastDeparture')}
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            error={errs.lastDeparture}
          />,
        )}
        <Field
          label="Intervalo (min)"
          value={v.headwayMin}
          onChangeText={set('headwayMin')}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={3}
          error={errs.headwayMin}
        />
      </Card>

      <SectionTitle>Trajeto ({route.length} paradas)</SectionTitle>
      {allStops.data ? (
        <RouteEditor
          value={route}
          onChange={setRoute}
          stops={allStops.data}
          color={/^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : palette.blue}
        />
      ) : (
        <T v="small">Carregando paradas…</T>
      )}

      {error && <ErrorNote message={error} />}
      <Button title={submitLabel} icon="check" onPress={() => void submit()} loading={busy} style={{ marginTop: 8 }} />
    </View>
  );
}

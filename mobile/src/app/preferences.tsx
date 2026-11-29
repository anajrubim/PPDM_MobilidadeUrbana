import { Image, Platform, Pressable, View } from 'react-native';
import { MAP_PROVIDERS } from '../components/map/providers';
import { Card, Chip, Divider, Field, Screen, SectionTitle, Segment, SwitchRow, T } from '../components/ui';
import { isAvailable, UNAVAILABLE_REASON } from '../lib/capabilities';
import { usePreferences, type MapProviderId } from '../lib/preferences';
import { useApi } from '../lib/query';
import { useTheme } from '../lib/theme';
import { speak } from '../lib/tts';
import type { FareZone } from '../lib/types';
import { useState } from 'react';
import { formatDistance } from '../lib/geo';

const money = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;

/** D-08 — Preferências (US39 tema, US40 unidades, US41 zona, US43 dados, US44 mapa, US47 brilho, RF48 resumo, RF62 voz). */
export default function PreferencesScreen() {
  const theme = useTheme();
  const { prefs, update, pending } = usePreferences();
  const fares = useApi<{ zones: FareZone[] }>('/fares');
  const [summary, setSummary] = useState(prefs.dailySummaryTime ?? '');
  const summaryValid = /^([01]\d|2[0-3]):[0-5]\d$/.test(summary);
  const [summaryTried, setSummaryTried] = useState(false);

  return (
    <Screen
      title="Preferências"
      subtitle={pending ? 'Alterações serão enviadas quando a internet voltar' : 'Valem em todos os seus aparelhos'}
    >
      <View style={{ maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <SectionTitle>Aparência</SectionTitle>
        <Card style={{ gap: 12 }}>
          <T v="label">Tema</T>
          <Segment
            options={[
              { key: 'system', label: 'Sistema' },
              { key: 'light', label: 'Claro' },
              { key: 'dark', label: 'Escuro' },
            ]}
            value={prefs.theme}
            onChange={(v) => void update({ theme: v })}
          />
          <T v="label">Unidade de distância</T>
          <Segment
            options={[
              { key: 'km', label: 'Quilômetros' },
              { key: 'mi', label: 'Milhas' },
            ]}
            value={prefs.units}
            onChange={(v) => void update({ units: v })}
          />
          <T v="caption">Exemplo: 1.500 m = {formatDistance(1500, prefs.units)}</T>
        </Card>

        <SectionTitle>Mapa</SectionTitle>
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {[
              { id: 'auto' as MapProviderId, label: 'Automático', preview: null as string | null },
              ...MAP_PROVIDERS.map((p) => ({ id: p.id as MapProviderId, label: p.label, preview: p.preview })),
            ].map((p) => {
              const active = prefs.mapProvider === p.id;
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Mapa ${p.label}`}
                  onPress={() => void update({ mapProvider: p.id })}
                  style={{
                    width: 104,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                    overflow: 'hidden',
                    backgroundColor: theme.colors.surface,
                  }}
                >
                  {p.preview && !prefs.dataSaver ? (
                    <Image source={{ uri: p.preview }} style={{ width: 100, height: 64 }} accessibilityIgnoresInvertColors />
                  ) : (
                    <View
                      style={{ width: 100, height: 64, backgroundColor: theme.colors.tint, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <T v="caption">{p.id === 'auto' ? 'Segue o tema' : 'Sem prévia'}</T>
                    </View>
                  )}
                  <T v="caption" style={{ padding: 6, color: active ? theme.colors.primary : theme.colors.textSoft }} numberOfLines={1}>
                    {p.label}
                  </T>
                </Pressable>
              );
            })}
          </View>
          <T v="caption">“Automático” usa o OpenStreetMap. Se o mapa escolhido falhar, o app troca sozinho para outro.</T>
          <Divider />
          <SwitchRow
            icon="sun"
            title="Brilho automático nos mapas"
            subtitle={isAvailable('brightness') ? 'Ajusta o brilho da tela pela luz do ambiente' : UNAVAILABLE_REASON.brightness}
            value={prefs.autoBrightness}
            disabled={!isAvailable('brightness')}
            onChange={(v) => void update({ autoBrightness: v })}
          />
        </Card>

        <SectionTitle>Dados e tarifa</SectionTitle>
        <Card style={{ gap: 6 }}>
          <SwitchRow
            icon="wifioff"
            title="Economia de dados"
            subtitle="Menos atualizações automáticas, mapa mais leve e fotos só ao tocar"
            value={prefs.dataSaver}
            onChange={(v) => void update({ dataSaver: v })}
          />
          <Divider />
          <T v="label" style={{ marginTop: 8 }}>
            Minha zona tarifária
          </T>
          <T v="caption">Usada no custo das viagens quando a parada não tem zona.</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            <Chip label="Não definir" active={prefs.fareZoneId == null} onPress={() => void update({ fareZoneId: null })} />
            {(fares.data?.zones ?? []).map((z) => (
              <Chip
                key={z.id}
                label={`${z.name} · ${money(z.fareCents)}`}
                active={prefs.fareZoneId === z.id}
                onPress={() => void update({ fareZoneId: z.id })}
              />
            ))}
          </View>
        </Card>

        <SectionTitle>Acessibilidade e avisos</SectionTitle>
        <Card style={{ gap: 6 }}>
          <SwitchRow
            icon="speaker"
            title="Leitura em voz alta"
            subtitle={isAvailable('tts') ? 'Fala os eventos da viagem ativa (embarque, descida)' : UNAVAILABLE_REASON.tts}
            value={prefs.tts}
            disabled={!isAvailable('tts')}
            onChange={(v) => {
              void update({ tts: v });
              if (v) speak('Leitura em voz alta ativada.');
            }}
          />
          <Divider />
          <T v="label" style={{ marginTop: 8 }}>
            Resumo diário
          </T>
          <T v="caption">Uma notificação por dia com avisos das favoritas, próximos horários e viagens de ontem.</T>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginTop: 6 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Horário (HH:MM)"
                icon="clock"
                value={summary}
                placeholder="07:30"
                maxLength={5}
                keyboardType={Platform.OS === 'web' ? 'default' : 'numbers-and-punctuation'}
                inputMode="numeric"
                onChangeText={(v) => {
                  const d = v.replace(/[^\d]/g, '').slice(0, 4);
                  setSummary(d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d);
                }}
                error={(summary || summaryTried) && !summaryValid ? 'Use HH:MM, por exemplo 07:30' : null}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip
              label="Salvar horário"
              icon="check"
              active={summaryValid && summary === prefs.dailySummaryTime}
              onPress={() => {
                if (!summaryValid) {
                  setSummaryTried(true);
                  return;
                }
                void update({ dailySummaryTime: summary });
              }}
            />
            <Chip
              label="Desligar resumo"
              active={prefs.dailySummaryTime == null}
              onPress={() => {
                setSummary('');
                void update({ dailySummaryTime: null });
              }}
            />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

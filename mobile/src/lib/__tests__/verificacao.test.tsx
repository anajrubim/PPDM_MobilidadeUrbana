/**
 * Verificação independente da Sprint 3 — lacunas de teste automatizado encontradas na conferência da matriz
 * (US39, US40, US42, US44, US46, US47, RF62, US55, US54, ADR-007). Só a parte pura/lógica: câmera, microfone e
 * sensor de luz reais ficam no roteiro manual no aparelho (CHECKLIST-CELULAR, Etapa H).
 */
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import * as Speech from 'expo-speech';
import { router } from 'expo-router';
import { buildMapHtml, TILE_CACHE_NAME } from '../../components/map/html';
import { DATA_SAVER_MAX_ZOOM, MAP_PROVIDERS, providerChain, resolveProvider } from '../../components/map/providers';
import { api, ApiError } from '../api';
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, BRIGHTNESS_MIN_INTERVAL_MS, createBrightnessController, luxToBrightness } from '../brightness';
import { isAvailable } from '../capabilities';
import { distanceUnits, formatDistance, setDistanceUnits } from '../geo';
import { continueLogin, isSession, mfaFlow } from '../mfa-flow';
import { filterByServiceType } from '../offline';
import { syncQueue } from '../sync-queue';
import { applyTheme, darkTheme, lightTheme, theme, ThemeProvider, useTheme, type Theme } from '../theme';
import { arrivalPhrase, speak, stopSpeaking } from '../tts';
import { parseVoiceCommand } from '../voice';

jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));

/** Contraste WCAG 2.x entre duas cores #RRGGBB. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe('US39 — tema claro e escuro', () => {
  afterEach(() => applyTheme(false));

  it('tema escuro usa as cores definidas no plano (A-05)', () => {
    expect(darkTheme.dark).toBe(true);
    expect(darkTheme.colors).toMatchObject({
      bg: '#0F1720',
      surface: '#17212B',
      elevated: '#1E2A36',
      border: '#2A3846',
      text: '#E8EEF3',
      textSoft: '#A9B6C2',
      primary: '#4C9BD1',
    });
    expect(Object.keys(darkTheme.colors).sort()).toEqual(Object.keys(lightTheme.colors).sort());
  });

  it.each([
    ['claro', lightTheme],
    ['escuro', darkTheme],
  ] as [string, Theme][])('tema %s: texto com contraste AA (≥ 4,5:1) sobre fundo, cartão e elevado', (_n, t) => {
    for (const fg of [t.colors.text, t.colors.textSoft, t.colors.textFaint]) {
      for (const bg of [t.colors.bg, t.colors.surface, t.colors.elevated]) expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t.colors.primaryText, t.colors.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('applyTheme troca as cores do objeto `theme` no lugar (funções puras continuam válidas)', () => {
    const ref = theme;
    applyTheme(true);
    expect(ref.dark).toBe(true);
    expect(ref.colors.bg).toBe(darkTheme.colors.bg);
    applyTheme(false);
    expect(ref.colors.bg).toBe(lightTheme.colors.bg);
  });

  function Probe() {
    const t = useTheme();
    return <Text>{`${t.dark ? 'escuro' : 'claro'} ${t.colors.bg}`}</Text>;
  }

  it('ThemeProvider aplica o modo escolhido e "system" segue o aparelho', async () => {
    const rn = jest.requireActual<typeof import('react-native')>('react-native');
    const spy = jest.spyOn(rn, 'useColorScheme');
    spy.mockReturnValue('light');
    const { rerender } = await render(
      <ThemeProvider mode="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(await screen.findByText(`escuro ${darkTheme.colors.bg}`)).toBeTruthy();
    await rerender(
      <ThemeProvider mode="light">
        <Probe />
      </ThemeProvider>,
    );
    expect(await screen.findByText(`claro ${lightTheme.colors.bg}`)).toBeTruthy();
    spy.mockReturnValue('dark');
    await rerender(
      <ThemeProvider mode="system">
        <Probe />
      </ThemeProvider>,
    );
    expect(await screen.findByText(`escuro ${darkTheme.colors.bg}`)).toBeTruthy();
    spy.mockRestore();
  });
});

describe('US40 — quilômetros ou milhas', () => {
  afterEach(() => setDistanceUnits('km'));
  it('milhas: pés abaixo de 1000 ft, depois milhas com vírgula', () => {
    expect(formatDistance(100, 'mi')).toBe('328 ft');
    expect(formatDistance(300, 'mi')).toBe('984 ft');
    expect(formatDistance(1609.344, 'mi')).toBe('1,0 mi');
    expect(formatDistance(8000, 'mi')).toBe('5,0 mi');
    expect(formatDistance(20_000, 'mi')).toBe('12 mi');
  });
  it('a unidade das Preferências vale como padrão em todas as telas', () => {
    expect(distanceUnits()).toBe('km');
    expect(formatDistance(1500)).toBe('1,5 km');
    setDistanceUnits('mi');
    expect(distanceUnits()).toBe('mi');
    expect(formatDistance(1500)).toBe('0,9 mi');
    expect(formatDistance(1500, 'km')).toBe('1,5 km');
  });
});

describe('US42 — filtro por tipo de serviço', () => {
  const l = (id: number, serviceType: string, isFavorite = false) => ({ id, serviceType, isFavorite });
  const all = [l(1, 'normal', true), l(2, 'executivo'), l(3, 'noturno', true), l(4, 'expresso'), l(5, 'normal')];
  it('sem tipo escolhido mostra todas', () => {
    expect(filterByServiceType(all, []).map((x) => x.id)).toEqual([1, 2, 3, 4, 5]);
  });
  it('tipos combináveis entre si', () => {
    expect(filterByServiceType(all, ['normal']).map((x) => x.id)).toEqual([1, 5]);
    expect(filterByServiceType(all, ['executivo', 'noturno']).map((x) => x.id)).toEqual([2, 3]);
  });
  it('combinável com "só favoritas" e sem resultado vira lista vazia', () => {
    expect(filterByServiceType(all, [], true).map((x) => x.id)).toEqual([1, 3]);
    expect(filterByServiceType(all, ['normal', 'noturno'], true).map((x) => x.id)).toEqual([1, 3]);
    expect(filterByServiceType(all, ['expresso'], true)).toEqual([]);
  });
});

describe('US44 — provedores de mapa', () => {
  it('sem chave do Google, só provedores sem chave; todos com atribuição e miniatura', () => {
    expect(MAP_PROVIDERS.map((p) => p.id)).toEqual(['osm', 'esri', 'esri_sat', 'carto_light', 'carto_dark']);
    for (const p of MAP_PROVIDERS) {
      expect(p.attribution.length).toBeGreaterThan(5);
      expect(p.preview).toMatch(/^https:\/\//);
      expect(p.preview).not.toMatch(/[{}]/);
      expect(p.maxZoom).toBeGreaterThanOrEqual(DATA_SAVER_MAX_ZOOM);
    }
  });
  it('"Automático" segue o tema; escolha desconhecida ou Google sem chave cai no OSM', () => {
    expect(resolveProvider('auto', false).id).toBe('osm');
    expect(resolveProvider(null, true).id).toBe('carto_dark');
    expect(resolveProvider('esri_sat', false).id).toBe('esri_sat');
    expect(resolveProvider('google', false).id).toBe('osm');
    expect(resolveProvider('xyz', true).id).toBe('osm');
  });
  it('reserva: o escolhido, depois OSM e Esri, sem repetir', () => {
    expect(providerChain(resolveProvider('carto_light', false)).map((p) => p.id)).toEqual(['carto_light', 'osm', 'esri']);
    expect(providerChain(resolveProvider('osm', false)).map((p) => p.id)).toEqual(['osm', 'esri']);
  });
  it('página do mapa usa o provedor escolhido, cache separado e cores escuras', () => {
    const dark = buildMapHtml({ provider: 'auto', dark: true });
    expect(dark).toContain('basemaps.cartocdn.com/dark_all');
    expect(dark).toContain(`${TILE_CACHE_NAME}-carto_dark`);
    expect(dark).toContain('#1E2A36');
    const light = buildMapHtml({ provider: 'osm' });
    expect(light).not.toContain('dark_all');
    expect(light).not.toContain(`${TILE_CACHE_NAME}-`);
  });
});

describe('RF62 — leitura em voz alta', () => {
  beforeEach(() => jest.clearAllMocks());
  it('frase da previsão', () => {
    expect(arrivalPhrase('232', 5)).toBe('Linha 232 chega em 5 minutos.');
    expect(arrivalPhrase('232', 1)).toBe('Linha 232 chega em 1 minuto.');
    expect(arrivalPhrase('232', 0)).toBe('Linha 232 chegando agora.');
    expect(arrivalPhrase('08', null)).toBe('Linha 08 sem previsão.');
  });
  it('fala em pt-BR interrompendo a fala anterior; texto vazio não fala', () => {
    speak('Linha 232 chega em 5 minutos.');
    expect(Speech.stop).toHaveBeenCalled();
    expect(Speech.speak).toHaveBeenCalledWith('Linha 232 chega em 5 minutos.', expect.objectContaining({ language: 'pt-BR' }));
    jest.clearAllMocks();
    speak('   ');
    expect(Speech.speak).not.toHaveBeenCalled();
    stopSpeaking();
    expect(Speech.stop).toHaveBeenCalledTimes(1);
  });
  it('erro do mecanismo de voz não quebra a tela', () => {
    (Speech.speak as jest.Mock).mockImplementationOnce(() => {
      throw new Error('sem voz');
    });
    expect(() => speak('oi')).not.toThrow();
  });
});

describe('US46 — comandos de voz (parseVoiceCommand)', () => {
  it('"linha 232" abre a linha (também por extenso e com letra)', () => {
    expect(parseVoiceCommand('linha 232')).toEqual({ kind: 'line', code: '232' });
    expect(parseVoiceCommand('Abrir linha 175 b')).toEqual({ kind: 'line', code: '175B' });
    expect(parseVoiceCommand('ônibus zero oito')).toEqual({ kind: 'line', code: '08' });
    expect(parseVoiceCommand('Linha dois três dois.')).toEqual({ kind: 'line', code: '232' });
  });
  it('"ponto <nome>" busca a parada mantendo acentos', () => {
    expect(parseVoiceCommand('ponto Praça da Matriz')).toEqual({ kind: 'stop', query: 'Praça da Matriz' });
    expect(parseVoiceCommand('parada do Terminal')).toEqual({ kind: 'stop', query: 'Terminal' });
  });
  it('"como chegar em <lugar>" vai para o planejador', () => {
    expect(parseVoiceCommand('Como chegar ao Shopping Colinas')).toEqual({ kind: 'plan', destination: 'Shopping Colinas' });
    expect(parseVoiceCommand('quero ir para a Rodoviária')).toEqual({ kind: 'plan', destination: 'Rodoviária' });
  });
  it('o resto vira texto da busca', () => {
    expect(parseVoiceCommand('Shopping')).toEqual({ kind: 'search', text: 'Shopping' });
    expect(parseVoiceCommand('   ')).toEqual({ kind: 'search', text: '' });
  });
});

describe('US47 — brilho automático (lógica pura)', () => {
  it('lux → brilho entre 0,3 e 1,0 em escala logarítmica', () => {
    expect(luxToBrightness(0)).toBe(BRIGHTNESS_MIN);
    expect(luxToBrightness(10)).toBeCloseTo(0.3);
    expect(luxToBrightness(100)).toBeCloseTo(0.3 + 0.7 / 3);
    expect(luxToBrightness(10_000)).toBeCloseTo(BRIGHTNESS_MAX);
    expect(luxToBrightness(100_000)).toBe(BRIGHTNESS_MAX);
  });
  it('no máximo um ajuste a cada 2 s, com histerese e média móvel', () => {
    const c = createBrightnessController();
    expect(c.next(10, 0)).toBe(0.3);
    expect(c.next(10_000, 500)).toBeNull(); // antes de 2 s
    const v = c.next(10_000, BRIGHTNESS_MIN_INTERVAL_MS + 1);
    // média móvel: sobe aos poucos, não salta direto para 1,0
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(0.3);
    expect(v!).toBeLessThan(1);
    // variação pequena (< histerese) não mexe no brilho
    const c2 = createBrightnessController();
    c2.next(1000, 0);
    expect(c2.next(1100, 5000)).toBeNull();
  });
  it('só existe no Android nativo (ADR-007)', () => {
    expect(isAvailable('brightness', 'android')).toBe(true);
    expect(isAvailable('brightness', 'ios')).toBe(false);
    expect(isAvailable('lightSensor', 'web')).toBe(false);
  });
});

describe('ADR-007 — recursos por plataforma', () => {
  const g = globalThis as unknown as { webkitSpeechRecognition?: unknown };
  afterEach(() => delete g.webkitSpeechRecognition);
  it('voz no navegador só com Web Speech API', () => {
    expect(isAvailable('voice', 'web')).toBe(false);
    g.webkitSpeechRecognition = function Rec() {};
    expect(isAvailable('voice', 'web')).toBe(true);
  });
  it('compartilhar e vibrar só no aparelho', () => {
    expect(isAvailable('share', 'web')).toBe(false);
    expect(isAvailable('share', 'android')).toBe(true);
    expect(isAvailable('haptics', 'ios')).toBe(true);
  });
});

describe('US55 — passo do 2FA no login (mfa-flow)', () => {
  const user = { id: 'u1', name: 'Ana', email: 'a@a.com', role: 'user' } as never;
  beforeEach(() => {
    jest.clearAllMocks();
    mfaFlow.clear();
  });
  it('sem 2FA entra direto e vai para o destino', async () => {
    const signIn = jest.fn(async () => undefined);
    const r = { token: 't', user };
    expect(isSession(r)).toBe(true);
    await continueLogin(r, signIn, '/admin');
    expect(signIn).toHaveBeenCalledWith('t', user);
    expect(router.replace).toHaveBeenCalledWith('/admin');
    expect(mfaFlow.get()).toBeNull();
  });
  it('com 2FA guarda o token só em memória e pede o código', async () => {
    const signIn = jest.fn();
    await continueLogin({ mfaRequired: true, mfaToken: 'm1' }, signIn);
    expect(signIn).not.toHaveBeenCalled();
    expect(mfaFlow.get()).toEqual({ kind: 'verify', token: 'm1', next: '/home' });
    expect(router.push).toHaveBeenCalledWith('/login-mfa');
    mfaFlow.clear();
    expect(mfaFlow.get()).toBeNull();
  });
  it('admin sem 2FA vai para a configuração', async () => {
    await continueLogin({ mfaSetupRequired: true, mfaToken: 's1' }, jest.fn(), '/admin');
    expect(mfaFlow.get()).toEqual({ kind: 'setup', token: 's1', next: '/admin' });
    expect(router.push).toHaveBeenCalledWith('/security?setup=1');
  });
});

describe('US54 — fila de sincronização (reenvio)', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await syncQueue.clear();
  });
  it('erro definitivo (4xx) descarta o item e segue; falta de rede para e mantém o resto', async () => {
    await syncQueue.enqueue({ method: 'DELETE', path: '/me/favorites/1' });
    await syncQueue.enqueue({ method: 'POST', path: '/me/trips', body: { lineId: 2 } });
    await syncQueue.enqueue({ method: 'PATCH', path: '/me/preferences', body: { theme: 'dark' } });
    jest.spyOn(api, 'del').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'x'));
    const post = jest.spyOn(api, 'post').mockRejectedValue(new ApiError(0, 'NETWORK', 'sem rede'));
    const patch = jest.spyOn(api, 'patch').mockResolvedValue(undefined as never);
    expect(await syncQueue.flush()).toBe(0);
    expect(await syncQueue.size()).toBe(2);
    expect(patch).not.toHaveBeenCalled();
    post.mockResolvedValue(undefined as never);
    expect(await syncQueue.flush()).toBe(2);
    expect(post).toHaveBeenCalledWith('/me/trips', { lineId: 2 });
    expect(patch).toHaveBeenCalledWith('/me/preferences', { theme: 'dark' });
    expect(await syncQueue.size()).toBe(0);
  });
  it('dois reenvios ao mesmo tempo não duplicam; quem escuta recebe o tamanho', async () => {
    const sizes: number[] = [];
    const off = syncQueue.subscribe((n) => sizes.push(n));
    await syncQueue.enqueue({ method: 'PUT', path: '/me/favorites/3', key: 'fav-3' });
    const put = jest.spyOn(api, 'put').mockResolvedValue(undefined as never);
    const [a, b] = await Promise.all([syncQueue.flush(), syncQueue.flush()]);
    expect([a, b]).toEqual([1, 1]);
    expect(put).toHaveBeenCalledTimes(1);
    expect(sizes).toEqual([1, 0]);
    off();
  });
});

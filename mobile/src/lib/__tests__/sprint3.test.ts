import AsyncStorage from '@react-native-async-storage/async-storage';
import { navModeFor } from '../../components/admin/AdminShell';
import { linePoints, niceMax, shortDate, tickIndexes } from '../../components/admin/charts/scale';
import { brDateTimeToIso, isoToBr, lineFormErrors, nextOffset, periodRange, routeStopsError, type LineFormValues } from '../admin-forms';
import { reportFileName } from '../admin-files';
import { api, ApiError } from '../api';
import { cardDigits, isValidCardNumber, RECHARGE_OPTIONS } from '../cards';
import { MAX_ROUTE_STOPS, MAX_ROUTES, MIN_ROUTE_STOPS, moveStop, planFromRoute, routeError } from '../custom-routes';
import { dataSaver, estimateSavedBytes, SAVER_LIVE_MS, SAVER_OTHER_MS, saverInterval } from '../data-saver';
import { EMERGENCY_SHARE_MIN, emergencyMessage } from '../emergency';
import { FAVORITE_COLORS, FAVORITE_ICONS } from '../favorites';
import { formatMoney, parseMoney } from '../format';
import { offlineStale, shouldRefresh } from '../network-version';
import { onboarding } from '../onboarding';
import { fitWithin, PHOTO_MAX_SIDE } from '../photos';
import { levelProgress } from '../points';
import { parseStopQr } from '../qr';
import { sendOrQueue, syncQueue } from '../sync-queue';
import { palette } from '../theme';
import type { CustomRoute, LineDetail } from '../types';

describe('US43 — economia de dados', () => {
  afterEach(() => dataSaver.set(false));
  it('desligada: mantém o intervalo original', () => {
    expect(saverInterval(5000, false)).toBe(5000);
    expect(saverInterval(false, false)).toBe(false);
  });
  it('ligada: "ao vivo" vai para 15 s e o resto para no mínimo 60 s', () => {
    expect(saverInterval(5000, true)).toBe(SAVER_LIVE_MS);
    expect(saverInterval(10_000, true)).toBe(SAVER_LIVE_MS);
    expect(saverInterval(15_000, true)).toBe(SAVER_OTHER_MS);
    expect(saverInterval(30_000, true)).toBe(SAVER_OTHER_MS);
    expect(saverInterval(120_000, true)).toBe(120_000);
  });
  it('ligada: sem atualização automática continua sem', () => {
    expect(saverInterval(false, true)).toBe(false);
    expect(saverInterval(undefined, true)).toBeUndefined();
    expect(saverInterval(0, true)).toBe(0);
  });
  it('estima os bytes evitados (H-06)', () => {
    // 10 min: 120 requisições a cada 5 s × 40 a cada 15 s → 80 a menos × 1000 B
    expect(estimateSavedBytes(5000, 15_000, 10, 1000)).toBe(80_000);
    expect(estimateSavedBytes(15_000, 5000, 10, 1000)).toBe(0);
    expect(estimateSavedBytes(5000, 5000, 10, 1000)).toBe(0);
  });
  it('avisa quem escuta só quando o valor muda', () => {
    const fn = jest.fn();
    const off = dataSaver.subscribe(fn);
    dataSaver.set(true);
    dataSaver.set(true);
    expect(dataSaver.isOn()).toBe(true);
    dataSaver.set(false);
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    dataSaver.set(true);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

/** Módulos novos (estado interno zerado) dentro de jest.isolateModules. */
function freshModules() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const mod = require('@react-native-async-storage/async-storage') as { default?: typeof AsyncStorage };
  const nv = require('../network-version') as typeof import('../network-version');
  const { queryClient } = require('../query') as typeof import('../query');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { storage: (mod.default ?? mod) as typeof AsyncStorage, ...nv, queryClient };
}

describe('A-04 — versão da rede', () => {
  beforeEach(() => AsyncStorage.clear());
  it('só recarrega quando já havia uma versão e ela mudou', () => {
    expect(shouldRefresh(null, 3)).toBe(false);
    expect(shouldRefresh(3, 3)).toBe(false);
    expect(shouldRefresh(3, 4)).toBe(true);
    expect(shouldRefresh(5, 4)).toBe(true);
  });
  it('marca e limpa o aviso de download offline desatualizado', async () => {
    expect(await offlineStale.get()).toBe(false);
    await AsyncStorage.setItem('dmr.offline.stale', '1');
    expect(await offlineStale.get()).toBe(true);
    await offlineStale.clear();
    expect(await offlineStale.get()).toBe(false);
  });
  it('primeira versão vista só é guardada; uma nova versão invalida o cache e marca o offline', async () => {
    await jest.isolateModulesAsync(async () => {
      const { storage, observeNetworkVersion, offlineStale: stale, queryClient } = freshModules();
      await storage.clear();
      const spy = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
      await observeNetworkVersion(7);
      expect(await storage.getItem('dmr.network.version')).toBe('7');
      expect(spy).not.toHaveBeenCalled();
      expect(await stale.get()).toBe(false);
      await observeNetworkVersion(7);
      expect(spy).not.toHaveBeenCalled();
      await observeNetworkVersion(8);
      expect(await storage.getItem('dmr.network.version')).toBe('8');
      expect(await stale.get()).toBe(true);
      expect(spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0])).toEqual([
        'lines',
        'stops',
        'plan',
        'network',
        'routes',
      ]);
    });
  });
  it('versão salva de uma sessão anterior também dispara a recarga', async () => {
    await jest.isolateModulesAsync(async () => {
      const { storage, observeNetworkVersion, queryClient } = freshModules();
      await storage.clear();
      await storage.setItem('dmr.network.version', '2');
      const spy = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
      await observeNetworkVersion(3);
      expect(spy).toHaveBeenCalledTimes(5);
    });
  });
});

describe('US49 — cartão de transporte', () => {
  it('extrai só os dígitos, no máximo 20', () => {
    expect(cardDigits('1234 5678-90')).toBe('1234567890');
    expect(cardDigits('abc')).toBe('');
    expect(cardDigits('1'.repeat(25))).toHaveLength(20);
  });
  it('número válido tem de 8 a 20 dígitos', () => {
    expect(isValidCardNumber('1234567')).toBe(false);
    expect(isValidCardNumber('12345678')).toBe(true);
    expect(isValidCardNumber('1'.repeat(20))).toBe(true);
    expect(isValidCardNumber('1'.repeat(21))).toBe(false);
    expect(isValidCardNumber('1234 5678')).toBe(false);
  });
  it('opções de recarga entre R$ 10 e R$ 200, em ordem', () => {
    expect(RECHARGE_OPTIONS[0]).toBe(1000);
    expect(RECHARGE_OPTIONS.at(-1)).toBe(20000);
    expect([...RECHARGE_OPTIONS].sort((a, b) => a - b)).toEqual(RECHARGE_OPTIONS);
    expect(RECHARGE_OPTIONS.map(formatMoney)).toEqual(['R$ 10,00', 'R$ 20,00', 'R$ 50,00', 'R$ 100,00', 'R$ 200,00']);
  });
});

describe('F-06 — rotas personalizadas', () => {
  const stop = (id: number, lat = -23.5 - id / 1000) => ({ id, code: `P${id}`, name: `Parada ${id}`, lat, lng: -46.6 });
  it('limites iguais aos da API', () => {
    expect([MIN_ROUTE_STOPS, MAX_ROUTE_STOPS, MAX_ROUTES]).toEqual([2, 15, 20]);
  });
  it('move a parada para cima e para baixo sem alterar a lista original', () => {
    const list = ['a', 'b', 'c'];
    expect(moveStop(list, 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveStop(list, 1, 1)).toEqual(['a', 'c', 'b']);
    expect(list).toEqual(['a', 'b', 'c']);
  });
  it('mover além das pontas devolve a mesma lista', () => {
    const list = ['a', 'b'];
    expect(moveStop(list, 0, -1)).toBe(list);
    expect(moveStop(list, 1, 1)).toBe(list);
  });
  it('valida nome, quantidade e repetição em seguida', () => {
    const s = (...ids: number[]) => ids.map((id) => ({ id }));
    expect(routeError('  ', s(1, 2))).toBe('Dê um nome à rota');
    expect(routeError('Casa', s(1))).toBe('Escolha ao menos 2 paradas');
    expect(routeError('Casa', s(...Array.from({ length: 16 }, (_, i) => i)))).toBe('No máximo 15 paradas');
    expect(routeError('Casa', s(1, 1, 2))).toBe('A mesma parada não pode se repetir em seguida');
    expect(routeError('Casa', s(1, 2, 1))).toBeNull();
    expect(routeError('Casa', s(...Array.from({ length: 15 }, (_, i) => i)))).toBeNull();
  });
  it('plano: trecho de ônibus segue as paradas da linha; trecho a pé é reta', () => {
    const [a, b, c, d] = [stop(1), stop(2), stop(3), stop(4)];
    const route: CustomRoute = {
      id: 'r1',
      name: 'Casa → Trabalho',
      stops: [a, c, d],
      createdAt: '',
      updatedAt: '',
      segments: [
        {
          type: 'bus',
          fromStopId: 1,
          toStopId: 3,
          line: { id: 5, code: '500', name: 'L', color: '#111111' },
          rideMin: 10,
          nextDepartures: [],
        },
        { type: 'walk', fromStopId: 3, toStopId: 4, distanceM: 120, durationMin: 2, long: false },
      ],
    };
    const lines = new Map([[5, { id: 5, stops: [a, b, c, d] } as unknown as LineDetail]]);
    const plan = planFromRoute(route, lines);
    expect(plan.destination).toEqual({ name: 'Parada 4', lat: d.lat, lng: d.lng });
    expect(plan.legs).toHaveLength(2);
    const bus = plan.legs[0]!;
    expect(bus.type).toBe('bus');
    if (bus.type === 'bus') {
      expect(bus.line).toEqual({ id: 5, code: '500', color: '#111111' });
      expect(bus.stops!.map((s) => s.id)).toEqual([1, 2, 3]);
      expect(bus.path).toEqual([a, b, c].map((s) => [s.lat, s.lng]));
    }
    expect(plan.legs[1]).toMatchObject({ type: 'walk', from: c, to: d, distanceM: 120 });
  });
  it('plano: linha não carregada ou fora de ordem usa só os dois pontos; segmento inválido é ignorado', () => {
    const [a, b] = [stop(1), stop(2)];
    const route: CustomRoute = {
      id: 'r2',
      name: 'X',
      stops: [a, b],
      createdAt: '',
      updatedAt: '',
      segments: [
        {
          type: 'bus',
          fromStopId: 1,
          toStopId: 2,
          line: { id: 9, code: '9', name: 'L', color: '#000000' },
          rideMin: 5,
          nextDepartures: [],
        },
        { type: 'walk', fromStopId: 1, toStopId: 77, distanceM: 1, durationMin: 1, long: false },
      ],
    };
    expect(planFromRoute(route, new Map()).legs).toHaveLength(1);
    const reversed = new Map([[9, { id: 9, stops: [b, a] } as unknown as LineDetail]]);
    const leg = planFromRoute(route, reversed).legs[0]!;
    expect(leg.type === 'bus' && leg.stops!.map((s) => s.id)).toEqual([1, 2]);
  });
  it('plano sem segmentos: sem pernas, destino na última parada', () => {
    const route: CustomRoute = { id: 'r3', name: 'X', stops: [stop(1), stop(2)], createdAt: '', updatedAt: '' };
    expect(planFromRoute(route, new Map())).toMatchObject({ legs: [], destination: { name: 'Parada 2' } });
  });
});

describe('B-04 — formulários do painel', () => {
  const st = (...pairs: [number, number][]) => pairs.map(([stopId, offsetMin]) => ({ stopId, offsetMin }));
  it('trajeto precisa de 2 paradas e começar em 0 min', () => {
    expect(routeStopsError(st([1, 0]))).toBe('A linha precisa de pelo menos 2 paradas');
    expect(routeStopsError(st([1, 3], [2, 5]))).toBe('A primeira parada tem 0 minutos');
  });
  it('rejeita parada repetida em seguida e minutos decrescentes, indicando a posição', () => {
    expect(routeStopsError(st([1, 0], [2, 3], [2, 5]))).toBe('Parada repetida em seguida (posição 3)');
    expect(routeStopsError(st([1, 0], [2, 5], [3, 4]))).toBe('Os minutos precisam crescer ao longo do trajeto (posição 3)');
  });
  it('trajeto válido (minutos iguais são aceitos)', () => {
    expect(routeStopsError(st([1, 0], [2, 0], [1, 4]))).toBeNull();
  });
  it('sugere minutos da próxima parada: último + 2', () => {
    expect(nextOffset([])).toBe(0);
    expect(nextOffset([{ offsetMin: 0 }, { offsetMin: 7 }])).toBe(9);
  });

  const valid: LineFormValues = {
    code: '101-A',
    name: 'Centro',
    origin: 'Terminal',
    destination: 'Bairro',
    serviceType: 'normal',
    color: '#1B4F72',
    status: 'active',
    headwayMin: '15',
    firstDeparture: '05:00',
    lastDeparture: '23:00',
  };
  it('formulário de linha válido não tem erros', () => {
    expect(lineFormErrors(valid)).toEqual({});
    expect(lineFormErrors({ ...valid, code: 'Ônibus1' })).toEqual({});
  });
  it('erros por campo', () => {
    const e = lineFormErrors({
      ...valid,
      code: 'ABCDEFGHIJK',
      name: 'a',
      origin: ' ',
      destination: '',
      color: '#12345',
      headwayMin: '1',
      firstDeparture: '24:00',
      lastDeparture: '5:00',
    });
    expect(Object.keys(e).sort()).toEqual([
      'code',
      'color',
      'destination',
      'firstDeparture',
      'headwayMin',
      'lastDeparture',
      'name',
      'origin',
    ]);
    expect(e.lastDeparture).toBe('Use HH:MM');
  });
  it('código não aceita espaço nem símbolos', () => {
    expect(lineFormErrors({ ...valid, code: '10 1' }).code).toBeDefined();
    expect(lineFormErrors({ ...valid, code: '10_1' }).code).toBeDefined();
  });
  it('intervalo entre 2 e 240 minutos inteiros', () => {
    expect(lineFormErrors({ ...valid, headwayMin: '2' }).headwayMin).toBeUndefined();
    expect(lineFormErrors({ ...valid, headwayMin: '240' }).headwayMin).toBeUndefined();
    expect(lineFormErrors({ ...valid, headwayMin: '241' }).headwayMin).toBe('Entre 2 e 240 minutos');
    expect(lineFormErrors({ ...valid, headwayMin: '7.5' }).headwayMin).toBe('Entre 2 e 240 minutos');
    expect(lineFormErrors({ ...valid, headwayMin: 'abc' }).headwayMin).toBe('Entre 2 e 240 minutos');
  });
  it('última saída antes da primeira', () => {
    expect(lineFormErrors({ ...valid, firstDeparture: '10:00', lastDeparture: '09:59' }).lastDeparture).toBe('Depois da primeira saída');
    expect(lineFormErrors({ ...valid, firstDeparture: 'x', lastDeparture: '09:59' }).lastDeparture).toBeUndefined();
  });
  it('data e hora BR → ISO com fuso de São Paulo', () => {
    expect(brDateTimeToIso('05/11/2026 14:30')).toBe('2026-11-05T14:30:00-03:00');
    expect(brDateTimeToIso('  29/02/2028   00:00 ')).toBe('2028-02-29T00:00:00-03:00');
  });
  it('rejeita datas inválidas e formatos errados', () => {
    expect(brDateTimeToIso('31/02/2026 10:00')).toBeNull();
    expect(brDateTimeToIso('29/02/2026 10:00')).toBeNull();
    expect(brDateTimeToIso('31/04/2026 10:00')).toBeNull();
    expect(brDateTimeToIso('10/13/2026 10:00')).toBeNull();
    expect(brDateTimeToIso('10/10/2026 25:00')).toBeNull();
    expect(brDateTimeToIso('5/11/2026 14:30')).toBeNull();
    expect(brDateTimeToIso('2026-11-05 14:30')).toBeNull();
    expect(brDateTimeToIso('')).toBeNull();
  });
  it('ISO → data e hora BR (ida e volta)', () => {
    expect(isoToBr('2026-11-05T17:30:00Z')).toBe('05/11/2026 14:30');
    expect(isoToBr('2026-01-01T01:00:00Z')).toBe('31/12/2025 22:00');
    expect(isoToBr(brDateTimeToIso('01/03/2027 08:05')!)).toBe('01/03/2027 08:05');
  });
  it('período de N dias terminando hoje (inclusive)', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(periodRange(7, now)).toEqual({ from: '2026-11-22', to: '2026-11-28' });
    expect(periodRange(1, now)).toEqual({ from: '2026-11-28', to: '2026-11-28' });
    expect(periodRange(30, now).from).toBe('2026-10-30');
  });
  it('nome padrão do relatório exportado', () => {
    const d = new Date('2026-11-05T10:00:00Z');
    expect(reportFileName('uso', d, 'csv')).toBe('relatorio-uso-2026-11-05.csv');
    expect(reportFileName('avaliacoes', d, 'json')).toBe('relatorio-avaliacoes-2026-11-05.json');
  });
});

describe('US41 — valores em reais', () => {
  it('formata centavos com separador de milhar', () => {
    expect(formatMoney(0)).toBe('R$ 0,00');
    expect(formatMoney(5)).toBe('R$ 0,05');
    expect(formatMoney(590)).toBe('R$ 5,90');
    expect(formatMoney(123456)).toBe('R$ 1.234,56');
    expect(formatMoney(123456789)).toBe('R$ 1.234.567,89');
  });
  it('lê valores digitados com vírgula, ponto ou "R$"', () => {
    expect(parseMoney('5,90')).toBe(590);
    expect(parseMoney('5.9')).toBe(590);
    expect(parseMoney('R$ 12')).toBe(1200);
    expect(parseMoney(' R$12,05 ')).toBe(1205);
    expect(parseMoney('0,5')).toBe(50);
  });
  it('rejeita valores inválidos', () => {
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('5,999')).toBeNull();
    expect(parseMoney('12345')).toBeNull();
    expect(parseMoney('1.234,56')).toBeNull();
  });
  it('ida e volta formatar → ler', () => {
    expect(parseMoney(formatMoney(4450))).toBe(4450);
  });
});

describe('US45 — QR do ponto', () => {
  it('link do app (deep link) e link web com id', () => {
    expect(parseStopQr('mobilidade://stops/12')).toEqual({ kind: 'id', id: 12 });
    expect(parseStopQr('MOBILIDADE://stops/12/')).toEqual({ kind: 'id', id: 12 });
    expect(parseStopQr('https://app.exemplo.com/stops/34?x=1')).toEqual({ kind: 'id', id: 34 });
    expect(parseStopQr('http://localhost/web/stops/5/#mapa')).toEqual({ kind: 'id', id: 5 });
  });
  it('link público impresso com o código', () => {
    expect(parseStopQr('https://exemplo.com/p/p001')).toEqual({ kind: 'code', code: 'P001' });
    expect(parseStopQr('  https://exemplo.com/sub/p/AB-12/?utm=qr ')).toEqual({ kind: 'code', code: 'AB-12' });
  });
  it('código digitado', () => {
    expect(parseStopQr('P001')).toEqual({ kind: 'code', code: 'P001' });
    expect(parseStopQr('ab-12')).toEqual({ kind: 'code', code: 'AB12' });
  });
  it('lixo não é reconhecido', () => {
    expect(parseStopQr('')).toBeNull();
    expect(parseStopQr('   ')).toBeNull();
    expect(parseStopQr('olá mundo')).toBeNull();
    expect(parseStopQr('mobilidade://stops/abc')).toBeNull();
    expect(parseStopQr('https://exemplo.com/linhas/3')).toBeNull();
    expect(parseStopQr('ftp://exemplo.com/stops/3')).toBeNull();
    expect(parseStopQr('12345')).toBeNull();
    expect(parseStopQr('ABCDE1')).toBeNull();
  });
});

describe('G-04 — mensagem de emergência', () => {
  const url = 'https://exemplo.com/s/abc';
  it('cumprimenta o contato pelo primeiro nome', () => {
    expect(emergencyMessage('Maria da Silva', url, { name: 'João Souza', phone: null, email: null })).toBe(
      `João, EMERGÊNCIA: Maria pediu ajuda pelo Mobilidade Urbana. Localização em tempo real (2 h): ${url}`,
    );
  });
  it('sem contato e com contexto da viagem', () => {
    expect(emergencyMessage('Ana', url, null, 'Na linha 101')).toBe(
      `EMERGÊNCIA: Ana pediu ajuda pelo Mobilidade Urbana. Na linha 101. Localização em tempo real (2 h): ${url}`,
    );
  });
  it('o link dura 2 h', () => {
    expect(EMERGENCY_SHARE_MIN).toBe(120);
  });
});

describe('US57 — progresso no nível', () => {
  const levels = [
    { name: 'Prata', min: 100 },
    { name: 'Bronze', min: 0 },
    { name: 'Ouro', min: 300 },
  ];
  it('fração dentro do nível atual (níveis fora de ordem)', () => {
    expect(levelProgress({ points: 50, levels, nextLevel: 'Prata' })).toBe(0.5);
    expect(levelProgress({ points: 200, levels, nextLevel: 'Ouro' })).toBe(0.5);
    expect(levelProgress({ points: 100, levels, nextLevel: 'Ouro' })).toBe(0);
  });
  it('último nível = completo; sem níveis = 0', () => {
    expect(levelProgress({ points: 500, levels, nextLevel: null })).toBe(1);
    expect(levelProgress({ points: 10, levels: [], nextLevel: null })).toBe(0);
  });
  it('limita entre 0 e 1', () => {
    expect(levelProgress({ points: 400, levels, nextLevel: 'Prata' })).toBe(0);
    expect(levelProgress({ points: -10, levels, nextLevel: 'Prata' })).toBe(0);
  });
});

describe('E-02 — redução da foto', () => {
  it('mantém fotos pequenas', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE)).toEqual({ width: 1600, height: 1600 });
  });
  it('reduz pelo lado maior mantendo a proporção', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(1000, 333, 500)).toEqual({ width: 500, height: 167 });
  });
});

describe('US56 — tutorial na primeira abertura', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });
  it('marcar como visto grava no aparelho e, logado, na conta', async () => {
    const post = jest.spyOn(api, 'post').mockResolvedValue(undefined as never);
    onboarding.reset();
    expect(await onboarding.seen()).toBe(false);
    await onboarding.markSeen(true);
    expect(await onboarding.seen()).toBe(true);
    expect(await AsyncStorage.getItem('dmr.onboarded')).toBe('1');
    expect(post).toHaveBeenCalledWith('/me/onboarded');
  });
  it('sem login não chama a API; falha da API não quebra', async () => {
    const post = jest.spyOn(api, 'post').mockRejectedValue(new Error('x'));
    await onboarding.markSeen(false);
    expect(post).not.toHaveBeenCalled();
    await expect(onboarding.markSeen(true)).resolves.toBeUndefined();
  });
  it('"Ver tutorial" faz aparecer de novo', async () => {
    await onboarding.markSeen(false);
    onboarding.reset();
    expect(await onboarding.seen()).toBe(false);
  });
});

describe('RF47/US54 — favoritas', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await syncQueue.clear();
  });
  it('12 ícones e 8 cores, sem repetição', () => {
    expect(FAVORITE_ICONS).toHaveLength(12);
    expect(new Set(FAVORITE_ICONS).size).toBe(12);
    expect(FAVORITE_COLORS).toHaveLength(8);
    expect(new Set(FAVORITE_COLORS).size).toBe(8);
    expect(FAVORITE_COLORS[0]).toBe(palette.blue);
    FAVORITE_COLORS.forEach((c) => expect(c).toMatch(/^#[0-9A-Fa-f]{6}$/));
  });
  it('com internet envia na hora', async () => {
    const put = jest.spyOn(api, 'put').mockResolvedValue(undefined as never);
    expect(await sendOrQueue({ method: 'PUT', path: '/me/favorites/3', key: 'fav-3' })).toBe(true);
    expect(put).toHaveBeenCalledWith('/me/favorites/3', undefined);
    expect(await syncQueue.size()).toBe(0);
  });
  it('sem internet guarda na fila; a mesma chave substitui a anterior', async () => {
    jest.spyOn(api, 'put').mockRejectedValue(new ApiError(0, 'NETWORK', 'sem rede'));
    jest.spyOn(api, 'del').mockRejectedValue(new ApiError(0, 'NETWORK', 'sem rede'));
    expect(await sendOrQueue({ method: 'PUT', path: '/me/favorites/3', key: 'fav-3' })).toBe(false);
    expect(await sendOrQueue({ method: 'DELETE', path: '/me/favorites/3', key: 'fav-3' })).toBe(false);
    expect(await syncQueue.size()).toBe(1);
  });
  it('erro definitivo da API é repassado e não entra na fila', async () => {
    jest.spyOn(api, 'del').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Linha não encontrada'));
    await expect(sendOrQueue({ method: 'DELETE', path: '/me/favorites/9', key: 'fav-9' })).rejects.toMatchObject({ status: 404 });
    expect(await syncQueue.size()).toBe(0);
  });
  it('fila reenviada quando a conexão volta, na ordem', async () => {
    const put = jest.spyOn(api, 'put').mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x'));
    await sendOrQueue({ method: 'PUT', path: '/me/favorites/1', key: 'fav-1' });
    put.mockResolvedValue(undefined as never);
    expect(await syncQueue.flush()).toBe(1);
    expect(put).toHaveBeenLastCalledWith('/me/favorites/1', undefined);
    expect(await syncQueue.size()).toBe(0);
  });
});

describe('C-04 — gráficos do painel', () => {
  it('teto redondo do eixo Y', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-3)).toBe(1);
    expect(niceMax(1)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(420)).toBe(500);
    expect(niceMax(5000)).toBe(5000);
  });
  it('pontos da série dentro da área', () => {
    expect(linePoints([], 100, 50)).toEqual([]);
    expect(linePoints([5], 100, 50, 10)).toEqual([{ x: 50, y: 25 }]);
    expect(linePoints([0, 10, -2], 100, 50, 10)).toEqual([
      { x: 0, y: 50 },
      { x: 50, y: 0 },
      { x: 100, y: 50 },
    ]);
  });
  it('rótulo curto da data', () => {
    expect(shortDate('2026-11-05', false)).toBe('05/11');
    expect(shortDate('2026-11-05', true)).toBe('5');
  });
  it('no máximo N rótulos no eixo X, incluindo as pontas', () => {
    expect(tickIndexes(0, 5)).toEqual([]);
    expect(tickIndexes(3, 5)).toEqual([0, 1, 2]);
    expect(tickIndexes(30, 4)).toEqual([0, 10, 19, 29]);
  });
  it('navegação do painel: barra lateral, gaveta ou abas', () => {
    expect(navModeFor(1280)).toBe('sidebar');
    expect(navModeFor(1024)).toBe('sidebar');
    expect(navModeFor(1023)).toBe('drawer');
    expect(navModeFor(600)).toBe('drawer');
    expect(navModeFor(599)).toBe('tabs');
    expect(navModeFor(360)).toBe('tabs');
  });
});

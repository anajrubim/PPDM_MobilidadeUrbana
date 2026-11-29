/**
 * Verificação independente da Sprint 3 — telas sem teste automatizado: RF27 (atalho "Avisar quando estiver
 * chegando" na linha favorita), RF68 (primeiro/último ônibus na linha e por linha no ponto) e RF62 ("ouvir" a
 * contagem do "Ao vivo").
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import type { LineDetail, StopDetail } from '../../lib/types';

const mockData: { current: unknown } = { current: null };
const mockParams: { current: Record<string, string> } = { current: {} };

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams.current,
  useIsFocused: () => true,
  useSegments: () => [],
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../lib/query', () => ({
  useApi: (path: string | null) => ({
    data: path && !path.includes('/vehicles') ? mockData.current : undefined,
    isLoading: false,
    error: null,
    savedAt: null,
    refetch: jest.fn(),
  }),
}));
jest.mock('../../lib/app-state', () => ({ useApp: () => ({ user: { id: 'u1', name: 'Ana', role: 'user' } }) }));
jest.mock('../../lib/favorites', () => ({ useToggleFavorite: () => ({ mutate: jest.fn(), isPending: false }) }));
jest.mock('../../lib/network', () => ({ useOnline: () => true }));
jest.mock('../../lib/location', () => ({ useCurrentLocation: () => ({ position: null }) }));
jest.mock('../map', () => ({ TransitMap: () => null }));
jest.mock('../StopPhotos', () => ({ StopPhotos: () => null }));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));

/* eslint-disable @typescript-eslint/no-require-imports */
const LineScreen = (require('../../app/lines/[id]/index') as { default: () => React.JSX.Element }).default;
const StopScreen = (require('../../app/stops/[id]') as { default: () => React.JSX.Element }).default;
const LiveScreen = (require('../../app/live/[lineId]') as { default: () => React.JSX.Element }).default;
/* eslint-enable @typescript-eslint/no-require-imports */

const stop = (id: number, offsetMin: number) => ({
  id,
  code: `P${id}`,
  name: `Parada ${id}`,
  lat: -23.2 - id / 1000,
  lng: -45.9,
  seq: id,
  offsetMin,
  linesCount: 1,
  nextArrival: null,
});

function lineDetail(isFavorite: boolean): LineDetail {
  return {
    id: 3,
    code: '101',
    name: 'Centro ↔ Bairro',
    origin: 'Centro',
    destination: 'Bairro',
    mode: 'bus',
    serviceType: 'normal',
    status: 'active',
    color: '#1B4F72',
    headwayMin: 15,
    firstDeparture: '05:00',
    lastDeparture: '23:00',
    stopsCount: 2,
    operating: true,
    isFavorite,
    rating: { average: null, count: 0 },
    shape: [
      [-23.201, -45.9],
      [-23.202, -45.9],
    ],
    lengthM: 200,
    durationMin: 7,
    stops: [stop(1, 0), stop(2, 7)],
    vehiclesCount: 0,
    alerts: [],
  } as unknown as LineDetail;
}

describe('RF27/RF68 — tela da linha', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams.current = { id: '3' };
  });
  it('favorita: mostra primeiro/último ônibus e o atalho que abre o alerta de chegada já com a linha', async () => {
    mockData.current = lineDetail(true);
    await render(<LineScreen />);
    expect(screen.getByText(/Primeiro 05:00 · Último 23:00/)).toBeTruthy();
    fireEvent.press(screen.getByText('Avisar quando estiver chegando'));
    expect(router.push).toHaveBeenCalledWith('/alerts/new?lineId=3');
  });
  it('linha que não é favorita não mostra o atalho', async () => {
    mockData.current = lineDetail(false);
    await render(<LineScreen />);
    expect(screen.queryByText('Avisar quando estiver chegando')).toBeNull();
  });
});

describe('RF68 — tela do ponto', () => {
  it('cada linha mostra o primeiro e o último ônibus naquele ponto', async () => {
    mockParams.current = { id: '2' };
    mockData.current = {
      id: 2,
      code: 'P2',
      name: 'Parada 2',
      lat: -23.2,
      lng: -45.9,
      zoneId: null,
      lines: [
        {
          id: 3,
          code: '101',
          name: 'Centro ↔ Bairro',
          color: '#1B4F72',
          serviceType: 'normal',
          firstDeparture: '05:00',
          lastDeparture: '23:00',
          headwayMin: 15,
          arrivals: [],
          inMaintenance: false,
          firstAtStop: '05:07',
          lastAtStop: '23:07',
          timetable: [],
          offsets: [7],
          alerts: [],
        },
      ],
    } as unknown as StopDetail;
    await render(<StopScreen />);
    expect(screen.getAllByText(/05:07/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/23:07/).length).toBeGreaterThan(0);
  });
});

describe('RF62 — ouvir a contagem do "Ao vivo"', () => {
  it('o botão "Ouvir em voz alta" lê a previsão da linha no ponto escolhido', async () => {
    jest.clearAllMocks();
    mockParams.current = { lineId: '3', stopId: '2' };
    mockData.current = lineDetail(true);
    await render(<LiveScreen />);
    fireEvent.press(screen.getAllByLabelText('Ouvir em voz alta')[0]!);
    expect(Speech.speak).toHaveBeenCalledWith('Linha 101 sem previsão. Ponto Parada 2.', expect.objectContaining({ language: 'pt-BR' }));
  });
});

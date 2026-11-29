import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { DataList, type Column } from '../admin/DataList';
import { KpiGrid } from '../admin/Kpi';
import { LineCard } from '../LineCard';
import type { LineSummary } from '../../lib/types';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const line: LineSummary = {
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
  stopsCount: 12,
  operating: true,
  isFavorite: true,
  rating: { average: null, count: 0 },
};

/** Cor de fundo do selo da linha (View que envolve o código). */
const badgeColor = (code: string) => StyleSheet.flatten(screen.getByText(code).parent?.props.style)?.backgroundColor;

describe('LineCard — Sprint 3', () => {
  it('RF47: usa a cor escolhida para a favorita no selo da linha', async () => {
    await render(<LineCard line={line} favStyle={{ icon: 'home', color: '#E74C3C' }} />);
    expect(badgeColor('101')).toBe('#E74C3C');
  });
  it('sem estilo de favorita usa a cor da linha', async () => {
    await render(<LineCard line={line} favStyle={{ icon: null, color: null }} />);
    expect(badgeColor('101')).toBe('#1B4F72');
  });
  it('linha em manutenção mostra o aviso no lugar de "fora de operação"', async () => {
    await render(<LineCard line={{ ...line, operating: false, inMaintenance: true }} />);
    expect(screen.getByText('Em manutenção')).toBeTruthy();
    expect(screen.queryByText('Fora de operação')).toBeNull();
  });
  it('linha normal sem avaliações não mostra selos', async () => {
    await render(<LineCard line={line} />);
    expect(screen.queryByText('Em manutenção')).toBeNull();
    expect(screen.queryByText(/★/)).toBeNull();
  });
  it('fora de operação e não favorita: sem botão de favoritar', async () => {
    await render(<LineCard line={{ ...line, operating: false, isFavorite: false }} onToggleFavorite={jest.fn()} />);
    expect(screen.queryByLabelText('Favoritar 101')).toBeNull();
  });
  it('fora de operação mas favorita: ainda dá para remover', async () => {
    await render(<LineCard line={{ ...line, operating: false }} onToggleFavorite={jest.fn()} />);
    expect(screen.getByLabelText('Remover 101 dos favoritos')).toBeTruthy();
  });
});

describe('KpiGrid — indicadores do painel', () => {
  it('mostra valor e rótulo de cada indicador e abre o detalhe ao tocar', async () => {
    const onPress = jest.fn();
    await render(
      <KpiGrid
        items={[
          { label: 'Linhas ativas', value: '42', icon: 'bus', onPress },
          { label: 'Paradas', value: '310', icon: 'pin' },
        ]}
      />,
    );
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('Linhas ativas')).toBeTruthy();
    expect(screen.getByText('310')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Linhas ativas: 42'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('DataList — tabela/cartões do painel', () => {
  type Row = { id: number; name: string; code: string };
  const columns: Column<Row>[] = [
    { key: 'code', label: 'Código', render: (r) => <Text>{r.code}</Text> },
    { key: 'name', label: 'Nome', render: (r) => <Text>{r.name}</Text> },
  ];
  it('lista vazia mostra a mensagem padrão', async () => {
    await render(<DataList rows={[]} columns={columns} keyOf={(r) => r.id} />);
    expect(screen.getByText('Nada encontrado.')).toBeTruthy();
  });
  it('lista vazia com mensagem própria', async () => {
    await render(<DataList rows={[]} columns={columns} keyOf={(r) => r.id} empty="Nenhuma linha cadastrada." />);
    expect(screen.getByText('Nenhuma linha cadastrada.')).toBeTruthy();
  });
  it('mostra as linhas, ações e abre a linha tocada', async () => {
    const onPress = jest.fn();
    const rows: Row[] = [
      { id: 1, name: 'Centro', code: '101' },
      { id: 2, name: 'Aeroporto', code: 'E50' },
    ];
    await render(
      <DataList rows={rows} columns={columns} keyOf={(r) => r.id} onPress={onPress} rowActions={(r) => <Text>Editar {r.code}</Text>} />,
    );
    expect(screen.getByText('Centro')).toBeTruthy();
    expect(screen.getByText('E50')).toBeTruthy();
    expect(screen.getByText('Editar 101')).toBeTruthy();
    await fireEvent.press(screen.getByText('Aeroporto'));
    expect(onPress).toHaveBeenCalledWith(rows[1]);
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN, adminToken, API, auth, collectErrors, createUser, freshTotp, openAdmin, totp, useToken, visible } from './helpers';

/**
 * Sprint 3 — painel administrativo (B-01…B-04, US32–US38, US41, C-06/C-07, RF63, RQ-ADM-MOBILE) no app web contra a API real.
 * Roda nos 3 projetos (PC, Pixel 7 e iPhone 13): no celular o painel usa barra inferior e cartões; no PC, barra lateral e tabela.
 */
let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = collectErrors(page);
  page.on('dialog', (d) => void d.accept());
});
test.afterEach(() => {
  if (errors.length) console.log('ERROS:', JSON.stringify(errors).slice(0, 1500));
  expect(errors, 'erros no console/página').toEqual([]);
});

const CSV_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/csv-modelos');
const uid = () => `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 36 ** 2).toString(36)}`.toUpperCase();

async function stopIdByName(request: APIRequestContext, name: string): Promise<number> {
  const res = await request.get(`${API}/api/v1/stops?q=${encodeURIComponent(name)}&sort=name`);
  return (await res.json()).data.find((s: { name: string }) => s.name === name).id;
}

/** Cria uma linha pela API do painel (código único, 2 paradas). */
async function apiCreateLine(request: APIRequestContext, over: Record<string, unknown> = {}) {
  const t = await adminToken(request);
  const code = `T${uid()}`.slice(0, 8);
  const body = {
    code,
    name: `Linha teste ${code}`,
    origin: 'Terminal Central',
    destination: 'Praça da Matriz',
    serviceType: 'normal',
    color: '#2E86C1',
    status: 'inactive',
    headwayMin: 20,
    firstDeparture: '06:00',
    lastDeparture: '22:00',
    stops: [
      { stopId: await stopIdByName(request, 'Terminal Central'), offsetMin: 0 },
      { stopId: await stopIdByName(request, 'Praça da Matriz'), offsetMin: 6 },
    ],
    ...over,
  };
  const res = await request.post(`${API}/api/v1/admin/lines`, { headers: auth(t), data: body });
  expect(res.status()).toBe(201);
  return { id: (await res.json()).data.id as number, code: body.code as string, name: body.name as string };
}
async function apiDeleteLine(request: APIRequestContext, id: number) {
  await request.delete(`${API}/api/v1/admin/lines/${id}`, { headers: auth(await adminToken(request)) }).catch(() => undefined);
}

/** Remove a linha 901 e a parada P900 dos modelos CSV (a rede volta ao estado do seed). */
async function removeCsvSample(request: APIRequestContext) {
  const t = await adminToken(request);
  const lines = (await (await request.get(`${API}/api/v1/admin/lines?q=901`, { headers: auth(t) })).json()).data as {
    id: number;
    code: string;
    archivedAt: string | null;
  }[];
  for (const l of lines.filter((x) => x.code === '901' && !x.archivedAt))
    await request.delete(`${API}/api/v1/admin/lines/${l.id}`, { headers: auth(t) });
  const stops = (await (await request.get(`${API}/api/v1/admin/stops?q=P900`, { headers: auth(t) })).json()).data as {
    id: number;
    code: string;
  }[];
  for (const s of stops.filter((x) => x.code === 'P900')) await request.delete(`${API}/api/v1/admin/stops/${s.id}`, { headers: auth(t) });
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 600;

// ---------------------------------------------------------------------------------------------
// Login com 2FA e controle de acesso
// ---------------------------------------------------------------------------------------------

test('US32/US55 — admin entra no painel com senha e código do app autenticador', async ({ page }) => {
  await page.goto('/admin', { waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(visible(page.getByText('A verificação em duas etapas é obrigatória para administradores.'))).toBeVisible();
  await visible(page.getByLabel('E-mail')).fill(ADMIN.email);
  await visible(page.getByLabel('Senha')).fill(ADMIN.password);
  await visible(page.getByRole('button', { name: 'Entrar' })).click();
  await expect(page).toHaveURL(/\/login-mfa$/);
  await expect(visible(page.getByText('Verificação em duas etapas')).first()).toBeVisible();
  await visible(page.getByLabel('Código de 6 números')).fill(await freshTotp(ADMIN.totpSecret));
  await visible(page.getByRole('button', { name: 'Confirmar' })).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(visible(page.getByText('Indicadores da operação'))).toBeVisible();
  await expect(visible(page.getByText('Linhas ativas'))).toBeVisible();
});

test('US55 — código 2FA errado é recusado e o admin continua fora do painel', async ({ page }) => {
  await page.goto('/admin/login');
  await visible(page.getByLabel('E-mail')).fill(ADMIN.email);
  await visible(page.getByLabel('Senha')).fill(ADMIN.password);
  await visible(page.getByRole('button', { name: 'Entrar' })).click();
  await expect(page).toHaveURL(/\/login-mfa$/);
  // Código válido no formato, mas que não é o atual (nem os vizinhos da janela de ±30 s)
  const valid = new Set([-1, 0, 1].map((d) => totp(ADMIN.totpSecret, Math.floor(Date.now() / 30_000) + d)));
  let wrong = '000000';
  for (let n = 0; valid.has(wrong); n++) wrong = String(123456 + n).padStart(6, '0');
  const confirm = visible(page.getByRole('button', { name: 'Confirmar' }));
  // Menos de 6 números: o botão fica desabilitado
  await visible(page.getByLabel('Código de 6 números')).fill('123');
  await expect(confirm).toBeDisabled();
  await visible(page.getByLabel('Código de 6 números')).fill(wrong);
  await confirm.click();
  await expect(visible(page.getByText('Código incorreto'))).toBeVisible();
  await expect(page).toHaveURL(/\/login-mfa$/);
  expect(await page.evaluate(() => localStorage.getItem('dmr.token'))).toBeNull();
});

test('B-02 — usuário comum não acessa o painel (nem pela URL, nem pelo login do painel)', async ({ page, request }) => {
  const u = await createUser(request, 'Comum Sem Painel');
  await useToken(page, u.token);
  await page.goto('/admin/lines');
  await expect(visible(page.getByText('Acesso restrito'))).toBeVisible();
  await expect(visible(page.getByText('Esta área é só para a equipe de operação. Entre com uma conta de administrador.'))).toBeVisible();
  // A API também barra
  expect((await request.get(`${API}/api/v1/admin/overview`, { headers: auth(u.token) })).status()).toBe(403);
  await visible(page.getByRole('button', { name: 'Voltar ao app' })).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.goto('/admin/login');
  await visible(page.getByLabel('E-mail')).fill(u.email);
  await visible(page.getByLabel('Senha')).fill(u.password);
  await visible(page.getByRole('button', { name: 'Entrar' })).click();
  await expect(visible(page.getByText('Esta conta não tem acesso ao painel.'))).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// Visão geral e navegação responsiva
// ---------------------------------------------------------------------------------------------

test('US32 — visão geral mostra os indicadores da operação iguais aos da API', async ({ page, request }) => {
  const k = (await (await request.get(`${API}/api/v1/admin/overview`, { headers: auth(await adminToken(request)) })).json()).data;
  await openAdmin(page, request);
  for (const label of [
    'Usuários ativos (7 dias)',
    'Usuários ativos (30 dias)',
    'Avaliação média',
    'Denúncias abertas',
    'Fotos aguardando',
    'Sugestões abertas',
    'Manutenções programadas',
  ]) {
    await expect(visible(page.getByText(label, { exact: true }))).toBeVisible();
  }
  await expect(visible(page.getByRole('button', { name: `Linhas ativas: ${k.activeLines}` }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: new RegExp(`^Denúncias abertas: \\d+$`) }))).toBeVisible();
  // Indicador clicável leva à seção
  await visible(page.getByRole('button', { name: /^Linhas ativas: / })).click();
  await expect(page).toHaveURL(/\/admin\/lines$/);
  await expect(visible(page.getByText(/^\d+ linhas$/))).toBeVisible();
});

test('RQ-ADM-MOBILE — no PC o painel tem barra lateral fixa', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page, request);
  const nav = page.getByRole('link', { name: 'Tarifas' });
  await expect(visible(nav)).toBeVisible();
  for (const label of [
    'Visão geral',
    'Linhas',
    'Paradas',
    'Importar CSV',
    'Manutenções',
    'Comunicados',
    'Relatórios',
    'Moderação',
    'Auditoria',
  ]) {
    await expect(visible(page.getByRole('link', { name: label }))).toBeVisible();
  }
  await expect(visible(page.getByRole('tab', { name: 'Mais' }))).toHaveCount(0);
  await expect(visible(page.getByRole('button', { name: 'Abrir menu' }))).toHaveCount(0);
  await visible(nav).click();
  await expect(page).toHaveURL(/\/admin\/fares$/);
  await expect(visible(page.getByText('Zonas e valores da passagem'))).toBeVisible();
});

test('RQ-ADM-MOBILE — no celular o painel tem barra inferior com "Mais"', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, request);
  for (const label of ['Visão geral', 'Linhas', 'Comunicados', 'Mais'])
    await expect(visible(page.getByRole('tab', { name: label }))).toBeVisible();
  // Sem barra lateral
  await expect(visible(page.getByRole('link', { name: 'Auditoria' }))).toHaveCount(0);
  await visible(page.getByRole('tab', { name: 'Linhas' })).click();
  await expect(page).toHaveURL(/\/admin\/lines$/);
  await expect(visible(page.getByRole('tab', { name: 'Linhas' }))).toHaveAttribute('aria-selected', 'true');
  await visible(page.getByRole('tab', { name: 'Mais' })).click();
  await expect(page).toHaveURL(/\/admin\/more$/);
  for (const label of ['Paradas', 'Importar CSV', 'Manutenções', 'Relatórios', 'Moderação', 'Tarifas', 'Auditoria']) {
    await expect(visible(page.getByRole('button', { name: label, exact: true }))).toBeVisible();
  }
  await visible(page.getByRole('button', { name: 'Auditoria', exact: true })).click();
  await expect(page).toHaveURL(/\/admin\/audit$/);
  await expect(visible(page.getByRole('tab', { name: 'Mais' }))).toHaveAttribute('aria-selected', 'true');
});

test('RQ-ADM-MOBILE — em tablet o menu do painel abre numa gaveta', async ({ page, request }) => {
  await page.setViewportSize({ width: 800, height: 1000 });
  await openAdmin(page, request);
  await expect(visible(page.getByRole('link', { name: 'Moderação' }))).toHaveCount(0);
  await expect(visible(page.getByRole('tab', { name: 'Mais' }))).toHaveCount(0);
  await visible(page.getByRole('button', { name: 'Abrir menu' })).click();
  await visible(page.getByRole('link', { name: 'Moderação' })).click();
  await expect(page).toHaveURL(/\/admin\/moderation$/);
  await expect(visible(page.getByRole('link', { name: 'Moderação' }))).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------
// Linhas (US33)
// ---------------------------------------------------------------------------------------------

test('US33 — criar linha com dados, horários e trajeto pelo formulário', async ({ page, request }) => {
  const code = `N${uid()}`.slice(0, 7);
  await openAdmin(page, request, '/admin/lines/new');
  await expect(visible(page.getByText('Dados, horários e trajeto'))).toBeVisible();
  // Sem dados: validação na tela
  await visible(page.getByRole('button', { name: 'Criar linha' })).click();
  await expect(visible(page.getByText('A linha precisa de pelo menos 2 paradas')).first()).toBeVisible();
  await expect(visible(page.getByText('Use até 10 letras, números ou hífen'))).toBeVisible();

  await visible(page.getByLabel('Número')).fill(code);
  await visible(page.getByLabel('Nome', { exact: true })).fill(`Teste E2E ${code}`);
  await visible(page.getByLabel('Origem')).fill('Terminal Central');
  await visible(page.getByLabel('Destino')).fill('Praça da Matriz');
  await visible(page.getByRole('button', { name: 'Executivo' })).click();
  await visible(page.getByRole('tab', { name: 'Inativa' })).click();
  await visible(page.getByLabel('Intervalo (min)')).fill('25');
  const search = visible(page.getByLabel('Buscar parada para incluir no trajeto'));
  await search.fill('Terminal Central');
  await visible(page.getByRole('button', { name: 'Incluir Terminal Central' })).click();
  await search.fill('Matriz');
  await visible(page.getByRole('button', { name: 'Incluir Praça da Matriz' })).click();
  await expect(visible(page.getByText('Trajeto (2 paradas)'))).toBeVisible();
  await visible(page.getByLabel('Minutos desde o início até Praça da Matriz')).fill('7');

  await visible(page.getByRole('button', { name: 'Criar linha' })).click();
  await expect(page).toHaveURL(/\/admin\/lines\/\d+$/);
  const id = Number(page.url().split('/').pop());
  try {
    await expect(visible(page.getByText(`Linha ${code}`))).toBeVisible();
    const l = (await (await request.get(`${API}/api/v1/admin/lines/${id}`, { headers: auth(await adminToken(request)) })).json()).data;
    expect(l).toMatchObject({ code, serviceType: 'executivo', status: 'inactive', headwayMin: 25 });
    expect(l.stops.map((s: { name: string; offsetMin: number }) => [s.name, s.offsetMin])).toEqual([
      ['Terminal Central', 0],
      ['Praça da Matriz', 7],
    ]);
  } finally {
    await apiDeleteLine(request, id);
  }
});

test('US33 — editar linha: nome e horários salvos com aviso de sucesso', async ({ page, request }) => {
  const line = await apiCreateLine(request);
  try {
    await openAdmin(page, request, `/admin/lines/${line.id}`);
    await expect(visible(page.getByText(`Linha ${line.code}`))).toBeVisible();
    await visible(page.getByLabel('Nome', { exact: true })).fill(`Editada ${line.code}`);
    await visible(page.getByLabel('Última saída (HH:MM)')).fill('21:30');
    await visible(page.getByRole('button', { name: 'Salvar alterações' })).click();
    await expect(visible(page.getByText('Linha atualizada. O app dos usuários recebe a mudança na próxima consulta.'))).toBeVisible();
    const l = (await (await request.get(`${API}/api/v1/admin/lines/${line.id}`, { headers: auth(await adminToken(request)) })).json()).data;
    expect(l).toMatchObject({ name: `Editada ${line.code}`, lastDeparture: '21:30' });
    // Horário inválido não chega à API
    await visible(page.getByLabel('Última saída (HH:MM)')).fill('05:00');
    await visible(page.getByRole('button', { name: 'Salvar alterações' })).click();
    await expect(visible(page.getByText('Depois da primeira saída'))).toBeVisible();
  } finally {
    await apiDeleteLine(request, line.id);
  }
});

test('US33 — linha com favoritas é arquivada (histórico preservado) e some para os usuários', async ({ page, request }) => {
  const line = await apiCreateLine(request, { status: 'active' });
  const fan = await createUser(request, 'Fã da Linha');
  expect((await request.put(`${API}/api/v1/me/favorites/${line.id}`, { headers: auth(fan.token) })).status()).toBeLessThan(300);
  await openAdmin(page, request, `/admin/lines/${line.id}`);
  await visible(page.getByRole('button', { name: 'Excluir' })).click();
  await expect(visible(page.getByText('Arquivar linha?'))).toBeVisible();
  await expect(visible(page.getByText('Favoritas: 1'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Arquivar' })).click();
  await expect(page).toHaveURL(/\/admin\/lines\?done=archived$/);
  await expect(visible(page.getByText('Linha arquivada: o histórico foi preservado.'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Arquivadas' })).click();
  await expect(visible(page.getByText(line.name))).toBeVisible();
  await expect(visible(page.getByText('Arquivada', { exact: true })).first()).toBeVisible();
  const pub = (await (await request.get(`${API}/api/v1/lines?q=${line.code}`)).json()).data as { code: string }[];
  expect(pub.find((l) => l.code === line.code)).toBeUndefined();
});

test('US33 — linha sem dados ligados é excluída de vez; busca e filtros da lista', async ({ page, request }) => {
  const line = await apiCreateLine(request);
  await openAdmin(page, request, '/admin/lines');
  await visible(page.getByLabel('Buscar linha')).fill(line.code);
  await expect(visible(page.getByText('1 linhas'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Ativas', exact: true })).click();
  await expect(visible(page.getByText('Nenhuma linha com esses filtros.'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Inativas' })).click();
  await visible(page.getByText(line.name)).click();
  await expect(page).toHaveURL(new RegExp(`/admin/lines/${line.id}$`));
  await visible(page.getByRole('button', { name: 'Excluir' })).click();
  await expect(visible(page.getByText('Excluir linha?'))).toBeVisible();
  await expect(visible(page.getByText('Nenhum dado depende desta linha. Ela será excluída definitivamente.'))).toBeVisible();
  await visible(page.getByRole('alert').getByRole('button', { name: 'Excluir' })).click();
  await expect(page).toHaveURL(/\/admin\/lines\?done=deleted$/);
  await expect(visible(page.getByText('Linha excluída.'))).toBeVisible();
  expect((await request.get(`${API}/api/v1/admin/lines/${line.id}`, { headers: auth(await adminToken(request)) })).status()).toBe(404);
});

// ---------------------------------------------------------------------------------------------
// Paradas e QR (US33, C-07)
// ---------------------------------------------------------------------------------------------

test('C-07 — QR Code da parada: imagem, link /p/<código> e PNG para baixar', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/stops');
  await expect(visible(page.getByText(/^\d+ paradas$/))).toBeVisible();
  await visible(page.getByLabel('Buscar parada')).fill('Praça da Matriz');
  await expect(visible(page.getByText('1 paradas'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'QR', exact: true })).click();
  await expect(visible(page.getByText('QR do ponto P006'))).toBeVisible();
  await expect(visible(page.getByText(/\/p\/P006$/))).toBeVisible();
  await expect(visible(page.getByRole('img', { name: 'QR Code do ponto Praça da Matriz' }))).toBeVisible();
  const download = page.waitForEvent('download');
  await visible(page.getByRole('button', { name: 'Baixar PNG' })).click();
  expect((await download).suggestedFilename()).toBe('qr-P006.png');
  await visible(page.getByRole('button', { name: 'Cancelar' }))
    .last()
    .click();
  await expect(visible(page.getByText('QR do ponto P006'))).toHaveCount(0);
});

test('US33 — cadastrar, editar e excluir parada com zona tarifária', async ({ page, request }) => {
  const code = `E${uid()}`.slice(0, 8);
  await openAdmin(page, request, '/admin/stops');
  await visible(page.getByRole('button', { name: 'Nova' })).click();
  await expect(visible(page.getByText('Nova parada'))).toBeVisible();
  await visible(page.getByLabel('Código')).fill(code);
  await visible(page.getByLabel('Nome', { exact: true })).fill(`Parada E2E ${code}`);
  await visible(page.getByLabel('Latitude')).fill('-23,1901');
  await visible(page.getByLabel('Longitude')).fill('-45,8861');
  await visible(page.getByRole('button', { name: /^B · / })).click();
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(visible(page.getByText('Parada criada.'))).toBeVisible();

  await visible(page.getByLabel('Buscar parada')).fill(code);
  await expect(visible(page.getByText(`Parada E2E ${code}`))).toBeVisible();
  await expect(visible(page.getByText('1 paradas'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Editar' })).click();
  await expect(visible(page.getByText('Editar parada'))).toBeVisible();
  await visible(page.getByLabel('Nome', { exact: true })).fill(`Parada E2E ${code} (nova)`);
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(visible(page.getByText('Parada atualizada.'))).toBeVisible();
  await expect(visible(page.getByText(`Parada E2E ${code} (nova)`))).toBeVisible();
  const s = (await (await request.get(`${API}/api/v1/admin/stops?q=${code}`, { headers: auth(await adminToken(request)) })).json()).data[0];
  expect(s).toMatchObject({ code, name: `Parada E2E ${code} (nova)` });
  expect(s.lat).toBeCloseTo(-23.1901, 4);

  await visible(page.getByRole('button', { name: 'Excluir' })).click();
  await expect(visible(page.getByText('Excluir parada?'))).toBeVisible();
  await visible(page.getByRole('alert').getByRole('button', { name: 'Excluir' })).click();
  await expect(visible(page.getByText('Parada excluída.'))).toBeVisible();
  await expect(visible(page.getByText('0 paradas'))).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// Importação CSV (US34)
// ---------------------------------------------------------------------------------------------

async function chooseCsv(page: Page, index: number, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await visible(page.getByRole('button', { name: /^(Escolher|Trocar)$/ }))
    .nth(index)
    .click();
  await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer });
}

test('US34 — importação CSV: pré-visualização com erro bloqueia; arquivos corretos são aplicados', async ({ page, request }) => {
  await removeCsvSample(request);
  await openAdmin(page, request, '/admin/import');
  await expect(visible(page.getByRole('button', { name: 'Pré-visualizar' }))).toBeDisabled();
  // Arquivo de paradas com latitude inválida e linha com cor inválida
  await chooseCsv(page, 0, 'paradas.csv', Buffer.from('codigo;nome;lat;lng;zona\nP900;Praça Nova;abc;-45.8870;A\n'));
  await chooseCsv(
    page,
    1,
    'linhas.csv',
    Buffer.from(
      'numero;nome;origem;destino;tipo_servico;cor;primeira_saida;ultima_saida;intervalo_min;status\n901;Praça Nova - Terminal;Praça Nova;Terminal Central;normal;azul;05:30;22:30;20;ativa\n',
    ),
  );
  await expect(visible(page.getByText('Selecionado: paradas.csv'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Pré-visualizar' })).click();
  await expect(visible(page.getByText(/^\d+ erro\(s\)$/))).toBeVisible();
  await expect(visible(page.getByText(/^paradas\.csv, linha 2/)).first()).toBeVisible();
  await expect(visible(page.getByText(/^linhas\.csv, linha 2/)).first()).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Confirmar importação' }))).toBeDisabled();
  expect((await (await request.get(`${API}/api/v1/stops?q=Praça%20Nova`)).json()).data).toHaveLength(0);

  // Troca pelos modelos corretos de docs/csv-modelos
  await chooseCsv(page, 0, 'paradas.csv', readFileSync(path.join(CSV_DIR, 'paradas.csv')));
  await chooseCsv(page, 1, 'linhas.csv', readFileSync(path.join(CSV_DIR, 'linhas.csv')));
  await chooseCsv(page, 2, 'linha_paradas.csv', readFileSync(path.join(CSV_DIR, 'linha_paradas.csv')));
  await visible(page.getByRole('button', { name: 'Pré-visualizar' })).click();
  await expect(visible(page.getByText('Sem erros'))).toBeVisible();
  await expect(visible(page.getByText('Paradas: 1 novas · 0 alteradas · 0 iguais'))).toBeVisible();
  await expect(visible(page.getByText('Linhas: 1 novas · 0 alteradas · 0 iguais'))).toBeVisible();
  await expect(visible(page.getByText('Trajetos substituídos: 1'))).toBeVisible();
  try {
    await visible(page.getByRole('button', { name: 'Confirmar importação' })).click();
    await expect(
      visible(page.getByText('Importação concluída. A rede foi atualizada e o app dos usuários recebe as mudanças.')),
    ).toBeVisible();
    const pub = (await (await request.get(`${API}/api/v1/lines?q=901`)).json()).data as { code: string; name: string }[];
    expect(pub.find((l) => l.code === '901')?.name).toBe('Praça Nova - Terminal');
  } finally {
    await removeCsvSample(request);
  }
});

test('US34 — baixar o modelo CSV de paradas com o cabeçalho esperado', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/import');
  const download = page.waitForEvent('download');
  await visible(page.getByRole('button', { name: 'Modelo' }))
    .first()
    .click();
  const d = await download;
  expect(d.suggestedFilename()).toBe('paradas.csv');
  const text = readFileSync((await d.path())!, 'utf8');
  expect(text.replace(/^﻿/, '').split(/\r?\n/)[0]).toBe('codigo;nome;lat;lng;zona');
});

// ---------------------------------------------------------------------------------------------
// Manutenções (US38) e comunicados (US37)
// ---------------------------------------------------------------------------------------------

test('US38 — programar manutenção de uma linha, ver na lista e remover', async ({ page, request }) => {
  const line = await apiCreateLine(request);
  try {
    await openAdmin(page, request, '/admin/maintenance');
    await visible(page.getByRole('button', { name: 'Nova' })).click();
    await expect(visible(page.getByText('Nova manutenção'))).toBeVisible();
    // Sem linha: avisa
    await visible(page.getByRole('button', { name: 'Salvar' })).click();
    await expect(visible(page.getByText('Escolha a linha'))).toBeVisible();
    await visible(page.getByLabel('Buscar linha')).fill(line.code);
    await visible(page.getByRole('button', { name: `Escolher linha ${line.code}` })).click();
    await expect(visible(page.getByRole('button', { name: `Linha ${line.code}. Toque para trocar` }))).toBeVisible();
    const title = `Troca de asfalto ${line.code}`;
    await visible(page.getByLabel('Título')).fill(title);
    await visible(page.getByRole('button', { name: 'Salvar' })).click();
    await expect(visible(page.getByText(/^(Manutenção salva\. Quem favorita a linha será avisado\.|Salva\. Atenção: .*)$/))).toBeVisible();
    await expect(visible(page.getByText(title))).toBeVisible();
    await expect(visible(page.getByText('Programada', { exact: true })).first()).toBeVisible();

    const card = visible(page.getByText(title)).locator('xpath=ancestor::div[.//*[text()="Remover"]][1]');
    await card.getByRole('button', { name: 'Remover' }).click();
    await expect(visible(page.getByText('Remover manutenção?'))).toBeVisible();
    await visible(page.getByRole('alert').getByRole('button', { name: 'Remover' })).click();
    await expect(visible(page.getByText('Manutenção removida.'))).toBeVisible();
    await expect(visible(page.getByText(title))).toHaveCount(0);
  } finally {
    await apiDeleteLine(request, line.id);
  }
});

test('US38 — manutenção com fim antes do início ou data inválida é recusada na tela', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/maintenance');
  await visible(page.getByRole('button', { name: 'Nova' })).click();
  await visible(page.getByLabel('Buscar linha')).fill('N10');
  await visible(page.getByRole('button', { name: 'Escolher linha N10' })).click();
  await visible(page.getByLabel('Início (dd/mm/aaaa hh:mm)')).fill('10/12/2030 10:00');
  await visible(page.getByLabel('Fim (dd/mm/aaaa hh:mm)')).fill('10/12/2030 09:00');
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(visible(page.getByText('O fim precisa ser depois do início'))).toBeVisible();
  await visible(page.getByLabel('Fim (dd/mm/aaaa hh:mm)')).fill('31/02/2030 09:00');
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(visible(page.getByText('Datas no formato dd/mm/aaaa hh:mm'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Cancelar' })).click();
  await expect(visible(page.getByText('Nova manutenção'))).toHaveCount(0);
});

test('US37 — comunicado para todos: prévia do cartão, contagem, confirmação e entrega ao usuário', async ({ page, request }) => {
  const u = await createUser(request, 'Leitor de Comunicados');
  const title = `Aviso E2E ${uid()}`;
  await openAdmin(page, request, '/admin/announcements');
  await expect(visible(page.getByText('Título do comunicado'))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Enviar comunicado' }))).toBeDisabled();
  await expect(visible(page.getByText(/^\d+ destinatários?$/))).toBeVisible();
  await visible(page.getByLabel('Título')).fill(title);
  await visible(page.getByLabel('Mensagem')).fill('Operação especial no feriado: horários de domingo.');
  // A prévia acompanha o texto
  await expect(visible(page.getByText(title))).toBeVisible();
  await expect(visible(page.getByText('Operação especial no feriado: horários de domingo.')).first()).toBeVisible();
  await visible(page.getByRole('button', { name: 'Enviar comunicado' })).click();
  await expect(visible(page.getByText('Enviar comunicado?'))).toBeVisible();
  await expect(visible(page.getByText(/^Será enviado para \d+ pessoas?\. Não dá para desfazer\.$/))).toBeVisible();
  await visible(page.getByRole('alert').getByRole('button', { name: 'Enviar' })).click();
  await expect(visible(page.getByText(/^Comunicado enviado para \d+ pessoas?\.$/))).toBeVisible();
  await expect(visible(page.getByText(title))).toBeVisible(); // no histórico
  await expect(visible(page.getByText(/· Todos · \d+ destinatários/)).first()).toBeVisible();
  await expect
    .poll(async () => JSON.stringify((await (await request.get(`${API}/api/v1/me/notifications`, { headers: auth(u.token) })).json()).data))
    .toContain(title);
});

test('US37 — comunicado para quem favorita uma linha conta só esse público; cancelar não envia', async ({ page, request }) => {
  const fan = await createUser(request, 'Fã da E50');
  const e50 = (await (await request.get(`${API}/api/v1/lines?q=E50`)).json()).data.find((l: { code: string }) => l.code === 'E50').id;
  await request.put(`${API}/api/v1/me/favorites/${e50}`, { headers: auth(fan.token) });
  const t = await adminToken(request);
  const expected = (
    await (
      await request.post(`${API}/api/v1/admin/announcements/preview`, {
        headers: auth(t),
        data: { audience: 'line_favorites', lineId: e50 },
      })
    ).json()
  ).data.recipients;
  expect(expected).toBeGreaterThanOrEqual(1);
  const before = (await (await request.get(`${API}/api/v1/admin/announcements`, { headers: auth(t) })).json()).data.length;

  await openAdmin(page, request, '/admin/announcements');
  await visible(page.getByRole('tab', { name: 'Quem favorita uma linha' })).click();
  await expect(visible(page.getByText('Calculando destinatários…'))).toBeVisible();
  await visible(page.getByLabel('Buscar linha')).fill('E50');
  await visible(page.getByRole('button', { name: 'Escolher linha E50' })).click();
  await expect(visible(page.getByText(`${expected} ${expected === 1 ? 'destinatário' : 'destinatários'}`, { exact: true }))).toBeVisible();
  await visible(page.getByLabel('Título')).fill('Mudança no executivo');
  await visible(page.getByLabel('Mensagem')).fill('Novo ponto no aeroporto.');
  await visible(page.getByRole('button', { name: 'Enviar comunicado' })).click();
  await expect(visible(page.getByText(new RegExp(`^Será enviado para ${expected} pessoas?\\.`)))).toBeVisible();
  await visible(page.getByRole('alert').getByRole('button', { name: 'Cancelar' })).click();
  await expect(visible(page.getByText('Enviar comunicado?'))).toHaveCount(0);
  expect((await (await request.get(`${API}/api/v1/admin/announcements`, { headers: auth(t) })).json()).data.length).toBe(before);
});

// ---------------------------------------------------------------------------------------------
// Relatórios (US35/US36), moderação (C-06), tarifas (US41) e auditoria (RF63)
// ---------------------------------------------------------------------------------------------

test('US35/US36 — relatórios de uso e avaliações por período e exportação em CSV', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/reports');
  for (const label of ['Ativos 7 dias', 'Usuários cadastrados', 'Leituras de QR', 'Buscas por voz', 'Embarques bem-sucedidos']) {
    await expect(visible(page.getByText(label, { exact: true }))).toBeVisible();
  }
  await expect(visible(page.getByText('Usuários ativos por dia'))).toBeVisible();
  await expect(visible(page.getByText('Linhas mais vistas'))).toBeVisible();
  // Período de 7 dias muda o intervalo do subtítulo
  const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  await visible(page.getByRole('button', { name: '7 dias' })).click();
  await expect(visible(page.getByText(new RegExp(` a ${fmt(new Date()).replace(/\//g, '\\/')}$`)))).toBeVisible();

  const download = page.waitForEvent('download');
  await visible(page.getByRole('button', { name: 'CSV' })).click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^relatorio-uso-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync((await d.path())!, 'utf8');
  expect(csv.split(/\r?\n/).length).toBeGreaterThan(2);
  await expect(visible(page.getByText(/^Relatório exportado: relatorio-uso-/))).toBeVisible();

  await visible(page.getByRole('tab', { name: 'Avaliações' })).click();
  for (const label of ['Média geral', 'Distribuição das notas', 'Piores linhas', 'Denúncias por categoria']) {
    await expect(visible(page.getByText(label, { exact: true }))).toBeVisible();
  }
  const d2 = page.waitForEvent('download');
  await visible(page.getByRole('button', { name: 'CSV' })).click();
  expect((await d2).suggestedFilename()).toMatch(/^relatorio-avaliacoes-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('US35 — período personalizado no relatório', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/reports');
  await visible(page.getByRole('button', { name: 'Personalizado' })).click();
  await visible(page.getByLabel('De (AAAA-MM-DD)')).fill('2026-01-01');
  await visible(page.getByLabel('Até (AAAA-MM-DD)')).fill('2026-01-31');
  await expect(visible(page.getByText('01/01/2026 a 31/01/2026'))).toBeVisible();
  await expect(visible(page.getByText('Usuários cadastrados', { exact: true }))).toBeVisible();
});

test('C-06 — moderar denúncia: mudar o status avisa o autor', async ({ page, request }) => {
  const u = await createUser(request, 'Autor da Denúncia');
  const line = (await (await request.get(`${API}/api/v1/lines?q=232`)).json()).data.find((l: { code: string }) => l.code === '232').id;
  const text = `Ar-condicionado quebrado ${uid()}`;
  const rep = await request.post(`${API}/api/v1/reports`, {
    headers: auth(u.token),
    data: { lineId: line, category: 'other', description: text },
  });
  expect(rep.status()).toBe(201);
  await openAdmin(page, request, '/admin/moderation');
  await visible(page.getByRole('button', { name: 'Recebidas' })).click();
  const card = visible(page.getByText(text)).locator('xpath=ancestor::div[.//*[text()="Resolver"]][1]');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Em análise' }).click();
  await expect(visible(page.getByText(/^Status atualizado\. O autor foi avisado/))).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await request.get(`${API}/api/v1/me/reports`, { headers: auth(u.token) })).json()).data.find(
          (r: { description: string }) => r.description === text,
        )?.status,
    )
    .toBe('in_review');
  await visible(page.getByRole('button', { name: 'Em análise' }).first()).click();
  await expect(visible(page.getByText(text))).toBeVisible();
});

test('C-06/US57 — sugestão implementada credita pontos ao autor', async ({ page, request }) => {
  const u = await createUser(request, 'Autora da Sugestão');
  const text = `Mais horários aos domingos na linha 875 ${uid()}`;
  const s = await request.post(`${API}/api/v1/me/suggestions`, { headers: auth(u.token), data: { category: 'line', message: text } });
  expect(s.status()).toBe(201);
  await openAdmin(page, request, '/admin/moderation?tab=suggestions');
  await expect(visible(page.getByRole('tab', { name: 'Sugestões' }))).toHaveAttribute('aria-selected', 'true');
  const card = visible(page.getByText(text)).locator('xpath=ancestor::div[.//*[text()="Implementada"]][1]');
  await card.getByRole('button', { name: 'Implementada' }).click();
  await expect(visible(page.getByText(/^Status atualizado\. O autor foi avisado e ganhou \d+ pontos\.$/))).toBeVisible();
  const pts = (await (await request.get(`${API}/api/v1/me/points`, { headers: auth(u.token) })).json()).data.points;
  expect(pts).toBeGreaterThanOrEqual(20);
});

test('C-06 — moderação de fotos: filtros por situação', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/moderation?tab=photos');
  await expect(visible(page.getByRole('tab', { name: 'Fotos' }))).toHaveAttribute('aria-selected', 'true');
  await expect(visible(page.getByText(/Nenhuma foto\.|Dano|Foto/).first())).toBeVisible();
  await visible(page.getByRole('button', { name: 'Recusadas' })).click();
  await expect(visible(page.getByText(/Nenhuma foto\.|Recusada/).first())).toBeVisible();
  await visible(page.getByRole('tab', { name: 'Denúncias' })).click();
  await expect(visible(page.getByRole('button', { name: 'Todas' }))).toBeVisible();
});

test('US41 — tarifas: editar o valor da zona, validar e restaurar', async ({ page, request }) => {
  const t = await adminToken(request);
  const zoneA = (await (await request.get(`${API}/api/v1/admin/fares`, { headers: auth(t) })).json()).data.find(
    (z: { code: string }) => z.code === 'A',
  );
  const original = (zoneA.fareCents / 100).toFixed(2).replace('.', ',');
  await openAdmin(page, request, '/admin/fares');
  for (const z of ['A', 'B', 'C']) await expect(visible(page.getByText(z, { exact: true }))).toBeVisible();
  const row = visible(page.getByText(zoneA.name, { exact: true })).locator('xpath=ancestor::div[.//*[text()="Editar"]][1]');
  await row.getByRole('button', { name: 'Editar' }).click();
  const fare = visible(page.getByLabel('Tarifa (R$)'));
  await expect(fare).toHaveValue(original);
  await fare.fill('abc');
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(visible(page.getByText('Tarifa inválida (ex.: 5,90)'))).toBeVisible();
  try {
    await fare.fill('5,35');
    await visible(page.getByRole('button', { name: 'Salvar' })).click();
    await expect(visible(page.getByText('Zona salva. O custo no planejador já usa o novo valor.'))).toBeVisible();
    await expect(visible(page.getByText('R$ 5,35'))).toBeVisible();
    const pub = (await (await request.get(`${API}/api/v1/fares`)).json()).data.zones.find((z: { code: string }) => z.code === 'A');
    expect(pub.fareCents).toBe(535);
  } finally {
    await request.put(`${API}/api/v1/admin/fares/${zoneA.id}`, {
      headers: auth(t),
      data: { code: 'A', name: zoneA.name, fareCents: zoneA.fareCents },
    });
  }
});

test('RF63 — auditoria com filtros por ação, pessoa e período', async ({ page, request }) => {
  // Garante uma ação recente do admin na trilha
  await request.get(`${API}/api/v1/admin/overview`, { headers: auth(await adminToken(request)) });
  await openAdmin(page, request, '/admin/audit');
  await expect(visible(page.getByText(/^auth\.|^line\.|^stop\.|^mfa\.|^announcement\./).first())).toBeVisible();
  await visible(page.getByLabel('Ação (ex.: line., auth.)')).fill('auth.login');
  await visible(page.getByLabel('Pessoa (nome ou e-mail)')).fill(ADMIN.email);
  await visible(page.getByRole('button', { name: 'Filtrar' })).click();
  await expect(visible(page.getByText('auth.login', { exact: true })).first()).toBeVisible();
  const actions = await visible(page.getByText(/^[a-z_]+\.[a-z_.]+$/)).allInnerTexts();
  expect(actions.length).toBeGreaterThan(0);
  expect(actions.every((a) => a.startsWith('auth.login'))).toBe(true);
  await expect(visible(page.getByText(ADMIN.email)).first()).toBeVisible();
  // Período sem registros
  await visible(page.getByLabel('De (AAAA-MM-DD)')).fill('2001-01-01');
  await visible(page.getByLabel('Até (AAAA-MM-DD)')).fill('2001-01-02');
  await visible(page.getByRole('button', { name: 'Filtrar' })).click();
  await expect(visible(page.getByText('Nenhum registro com esses filtros.'))).toBeVisible();
});

test('B-02 — painel em celular: lista de linhas vira cartões; no PC, tabela com cabeçalho', async ({ page, request }) => {
  await openAdmin(page, request, '/admin/lines');
  await visible(page.getByLabel('Buscar linha')).fill('E50');
  await expect(visible(page.getByText('Executivo Terminal → Aeroporto'))).toBeVisible();
  if (isPhone(page)) {
    // Cartão: rótulos "Tipo:" e "Situação:" ao lado de cada valor
    await expect(visible(page.getByText('Tipo:'))).toBeVisible();
    await expect(visible(page.getByText('Situação:'))).toBeVisible();
  } else {
    await expect(visible(page.getByRole('heading', { name: /Linha.*Tipo.*Situação/ }))).toBeVisible();
    await expect(visible(page.getByText('Tipo:'))).toHaveCount(0);
  }
  await expect(visible(page.getByText('Executivo', { exact: true })).first()).toBeVisible();
});

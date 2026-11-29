import { expect, test, type APIRequestContext } from '@playwright/test';
import { adminToken, API, auth, collectErrors, createUser, freshTotp, login, openTab, useToken, visible } from './helpers';

/**
 * Sprint 3 — app do passageiro (US39–US57, F-02, RF25/RF42/RF68) no app web contra a API real.
 * Cada teste usa uma conta nova (e-mail com Date.now()), então a ordem não importa.
 */
let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = collectErrors(page);
  // Confirmações (window.confirm) da versão web: aceita
  page.on('dialog', (d) => void d.accept());
});
test.afterEach(() => {
  if (errors.length) console.log('ERROS:', JSON.stringify(errors).slice(0, 1500));
  expect(errors, 'erros no console/página').toEqual([]);
});

async function lineId(request: APIRequestContext, code: string): Promise<number> {
  const res = await request.get(`${API}/api/v1/lines?q=${encodeURIComponent(code)}`);
  return (await res.json()).data.find((l: { code: string }) => l.code === code).id;
}
async function stopId(request: APIRequestContext, name: string): Promise<number> {
  const res = await request.get(`${API}/api/v1/stops?q=${encodeURIComponent(name)}&sort=name`);
  return (await res.json()).data.find((s: { name: string }) => s.name === name).id;
}
const me = async (request: APIRequestContext, token: string, path: string) =>
  (await (await request.get(`${API}/api/v1${path}`, { headers: auth(token) })).json()).data;

// ---------------------------------------------------------------------------------------------
// US56 — tutorial de primeira abertura (armazenamento do navegador vazio)
// ---------------------------------------------------------------------------------------------
test.describe('primeira abertura', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('US56 — conta nova vê o tutorial de 5 passos, conclui e ele não volta', async ({ page, request }) => {
    const u = await createUser(request, 'Nova Usuária');
    await useToken(page, u.token);
    await page.goto('/home', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/onboarding$/);
    const titles = ['Encontre sua linha', 'Ônibus ao vivo', 'Planeje a viagem', 'Câmera e voz', 'Ganhe pontos ajudando'];
    for (let i = 0; i < titles.length; i++) {
      await expect(page.getByLabel(new RegExp(`^Passo ${i + 1} de 5\\. ${titles[i]}\\.`))).toBeAttached();
    }
    for (let i = 0; i < 4; i++) {
      await expect(visible(page.getByRole('button', { name: 'Próximo' }))).toBeVisible();
      await visible(page.getByRole('button', { name: 'Próximo' })).click();
      await page.waitForTimeout(400);
    }
    await visible(page.getByRole('button', { name: 'Começar' })).click();
    await expect(page).toHaveURL(/\/home$/);
    await expect.poll(async () => (await me(request, u.token, '/me')).onboarded).toBe(true);
    await page.reload();
    await expect(page).toHaveURL(/\/home$/);
    await expect(visible(page.getByText('Nova', { exact: true }))).toBeVisible();
  });

  test('US56 — "Pular" encerra o tutorial antes do login e ele não reaparece', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/onboarding$/);
    await visible(page.getByRole('button', { name: 'Pular tutorial' })).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
    await expect(visible(page.getByLabel('E-mail'))).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------
// Preferências (US39, US40, US43)
// ---------------------------------------------------------------------------------------------

test('US39/US40/US43 — tema escuro, milhas e economia de dados ficam salvos após recarregar', async ({ page, request }) => {
  const u = await createUser(request, 'Pedro Prefere');
  await login(page, u.email, u.password);
  await openTab(page, 'Perfil');
  await visible(page.getByRole('button', { name: 'Preferências' })).click();
  await expect(page).toHaveURL(/\/preferences$/);
  await expect(visible(page.getByText('Exemplo: 1.500 m = 1,5 km'))).toBeVisible();
  // Cor de fundo da tela: sobe a partir do título da seção até o primeiro fundo não transparente
  const screenBg = () =>
    visible(page.getByText('Aparência', { exact: true })).evaluate((el) => {
      for (let n: Element | null = el; n; n = n.parentElement) {
        const c = getComputedStyle(n).backgroundColor;
        if (c && c !== 'transparent' && !/rgba\(\d+, \d+, \d+, 0\)/.test(c)) return c;
      }
      return 'rgb(255, 255, 255)';
    });
  const bgBefore = await screenBg();
  await visible(page.getByRole('tab', { name: 'Escuro' })).click();
  await visible(page.getByRole('tab', { name: 'Milhas' })).click();
  await expect(visible(page.getByText(/^Exemplo: 1\.500 m = 0,9 mi$/))).toBeVisible();
  await visible(page.getByRole('switch', { name: 'Economia de dados' })).click();
  // Economia de dados: prévias dos mapas somem
  await expect(visible(page.getByText('Sem prévia')).first()).toBeVisible();
  await expect.poll(async () => me(request, u.token, '/me/preferences')).toMatchObject({ theme: 'dark', units: 'mi', dataSaver: true });

  await page.reload();
  await expect(visible(page.getByRole('tab', { name: 'Escuro' }))).toHaveAttribute('aria-selected', 'true');
  await expect(visible(page.getByRole('tab', { name: 'Milhas' }))).toHaveAttribute('aria-selected', 'true');
  await expect(visible(page.getByRole('switch', { name: 'Economia de dados' }))).toBeChecked();
  await expect(visible(page.getByText(/^Exemplo: 1\.500 m = 0,9 mi$/))).toBeVisible();
  // Fundo escuro de verdade
  const bg = await screenBg();
  const lum = (c: string) => (c.match(/\d+/g) ?? ['255', '255', '255']).slice(0, 3).reduce((a, b) => a + Number(b), 0);
  expect(lum(bg)).toBeLessThan(lum(bgBefore));
  expect(lum(bg)).toBeLessThan(200);
});

test('US41 — minha zona tarifária e resumo diário nas preferências', async ({ page, request }) => {
  const u = await createUser(request, 'Zélia Zona');
  await login(page, u.email, u.password);
  await page.goto('/preferences');
  await visible(page.getByRole('button', { name: /^Zona B — Bairros · R\$ \d+,\d\d$/ })).click();
  await visible(page.getByLabel('Horário (HH:MM)')).fill('0730');
  await expect(visible(page.getByLabel('Horário (HH:MM)'))).toHaveValue('07:30');
  await visible(page.getByRole('button', { name: 'Salvar horário' })).click();
  await expect.poll(async () => (await me(request, u.token, '/me/preferences')).dailySummaryTime).toBe('07:30');
  const zones = (await (await request.get(`${API}/api/v1/fares`)).json()).data.zones as { id: number; code: string }[];
  expect((await me(request, u.token, '/me/preferences')).fareZoneId).toBe(zones.find((z) => z.code === 'B')!.id);
});

// ---------------------------------------------------------------------------------------------
// Planejar e viagem ativa (US41, US50/F-02)
// ---------------------------------------------------------------------------------------------

test('US41/US50 — planejar mostra custo pela zona e "Iniciar viagem" abre a viagem ativa', async ({ page, request }) => {
  const u = await createUser(request, 'Tiago Tarifa');
  await login(page, u.email, u.password);
  await page.goto(`/plan?fromStopId=${await stopId(request, 'Terminal Central')}&toStopId=${await stopId(request, 'Shopping Colinas')}`);
  await expect(visible(page.getByText(/opç(ão|ões) encontrada/))).toBeVisible();
  // Custo da passagem no resumo da opção
  await expect(visible(page.getByText(/· R\$ \d+,\d\d$/)).first()).toBeVisible();
  await visible(page.getByRole('button', { name: 'Ver detalhes da opção' }))
    .first()
    .click();
  await expect(
    visible(page.getByText(/^Tarifa estimada R\$ \d+,\d\d \(maior zona da viagem; baldeação em até 2 h sem custo extra\)\.$/)),
  ).toBeVisible();
  await visible(page.getByRole('button', { name: 'Iniciar viagem' })).click();
  await expect(page).toHaveURL(/\/trip\/active$/);
  await expect(visible(page.getByText('Viagem ativa', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText('Até Shopping Colinas'))).toBeVisible();
  await expect(visible(page.getByText(/^Etapa 1 de \d+$/))).toBeVisible();
  await expect(visible(page.getByText('Próximas paradas'))).toBeVisible();
  await expect(
    visible(page.getByText('No navegador, a viagem ativa funciona no modo demonstração. Use o APK para acompanhar pelo GPS.')),
  ).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Emergência' }))).toBeVisible();

  // Encerrar: pergunta como foi o embarque
  await visible(page.getByRole('button', { name: 'Encerrar viagem' })).click();
  await expect(visible(page.getByText('Como foi o embarque?'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Deu certo' })).click();
  await expect(visible(page.getByText('Obrigado! Sua resposta ajuda a melhorar as previsões.'))).toBeVisible();
});

test('F-02 — viagem ativa sem viagem escolhida orienta a planejar', async ({ page, request }) => {
  const u = await createUser(request, 'Vera Vazia');
  await login(page, u.email, u.password);
  await page.goto('/trip/active');
  await expect(visible(page.getByText('Nenhuma viagem em andamento'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Planejar viagem' })).click();
  await expect(page).toHaveURL(/\/plan$/);
});

// ---------------------------------------------------------------------------------------------
// Cartões (US49)
// ---------------------------------------------------------------------------------------------

test('US49 — adicionar cartão pelo número do código de barras e fazer recarga simulada', async ({ page, request }) => {
  const u = await createUser(request, 'Carla Cartão');
  await login(page, u.email, u.password);
  await page.goto('/cards');
  await expect(visible(page.getByText('Demonstração — nenhum valor é cobrado. O saldo e a recarga são simulados.'))).toBeVisible();
  await expect(visible(page.getByText('Nenhum cartão'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Adicionar cartão' })).click();
  await expect(page).toHaveURL(/\/cards\/new$/);
  // No navegador não há câmera: o número do código de barras é digitado (a leitura só aceita dígitos)
  const digits = `6${String(Date.now()).slice(-11)}`;
  const number = visible(page.getByLabel('Número do cartão'));
  await number.fill('1234');
  await expect(visible(page.getByText('O número tem de 8 a 20 dígitos'))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Salvar cartão' }))).toBeDisabled();
  await number.fill(`${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`);
  await expect(number).toHaveValue(digits);
  await visible(page.getByLabel('Apelido (opcional)')).fill('Cartão do trabalho');
  await visible(page.getByRole('button', { name: 'Salvar cartão' })).click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(visible(page.getByText('Cartão do trabalho'))).toBeVisible();
  await expect(visible(page.getByText(new RegExp(`${digits.slice(-4)}$`)))).toBeVisible();
  await expect(visible(page.getByText(digits))).toHaveCount(0); // o número completo não aparece

  await visible(page.getByRole('button', { name: 'Recarregar' })).click();
  await visible(page.getByRole('button', { name: 'R$ 50,00' })).click();
  await visible(page.getByRole('button', { name: 'Recarregar R$ 50,00' })).click();
  await expect(visible(page.getByText(/^Recarga simulada de R\$ 50,00\. Novo saldo: R\$ [\d.]+,\d\d\.$/))).toBeVisible();
  const cards = await me(request, u.token, '/me/cards');
  expect(cards).toHaveLength(1);
  expect(cards[0].numberMasked).toContain(digits.slice(-4));
});

test('US49 — o mesmo cartão não entra duas vezes na conta', async ({ page, request }) => {
  const u = await createUser(request, 'Davi Duplicado');
  const digits = `7${String(Date.now()).slice(-10)}`;
  expect((await request.post(`${API}/api/v1/me/cards`, { headers: auth(u.token), data: { number: digits, label: null } })).status()).toBe(
    201,
  );
  await login(page, u.email, u.password);
  await page.goto('/cards');
  await visible(page.getByRole('button', { name: 'Adicionar cartão' })).click();
  await visible(page.getByLabel('Número do cartão')).fill(digits);
  await visible(page.getByRole('button', { name: 'Salvar cartão' })).click();
  await expect(visible(page.getByRole('alert')).first()).toBeVisible();
  await expect(page).toHaveURL(/\/cards\/new$/);
  expect(await me(request, u.token, '/me/cards')).toHaveLength(1);
});

// ---------------------------------------------------------------------------------------------
// Rotas personalizadas (US52)
// ---------------------------------------------------------------------------------------------

test('US52 — montar uma rota com paradas em ordem e ver o tempo estimado', async ({ page, request }) => {
  const u = await createUser(request, 'Rita Rota');
  await login(page, u.email, u.password);
  await page.goto('/routes');
  await expect(visible(page.getByText('Nenhuma rota ainda'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Nova rota' })).click();
  await expect(page).toHaveURL(/\/routes\/edit$/);
  await visible(page.getByLabel('Nome da rota')).fill('Casa → trabalho');
  const search = visible(page.getByLabel('Buscar parada para adicionar'));
  for (const name of ['Praça da Matriz', 'Terminal Central', 'Vila Ema (final)']) {
    await search.fill(name.slice(0, 8));
    await visible(page.getByRole('button', { name: `Adicionar ${name}` })).click();
  }
  await expect(visible(page.getByText('3/', { exact: false })).first()).toBeVisible();
  // Reordenar: sobe Terminal Central para o 1º lugar e volta
  await visible(page.getByRole('button', { name: 'Subir Terminal Central' })).click();
  await visible(page.getByRole('button', { name: 'Descer Terminal Central' })).click();
  await visible(page.getByRole('button', { name: 'Salvar rota' })).click();
  await expect(page).toHaveURL(/\/routes$/);
  await visible(page.getByRole('button', { name: 'Rota Casa → trabalho' })).click();
  await expect(visible(page.getByText('Praça da Matriz → Terminal Central → Vila Ema (final)'))).toBeVisible();
  await expect(visible(page.getByText(/^Tempo total estimado: /))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Iniciar viagem' }))).toBeEnabled();
  const routes = await me(request, u.token, '/me/routes');
  expect(routes[0].stops.map((s: { name: string }) => s.name)).toEqual(['Praça da Matriz', 'Terminal Central', 'Vila Ema (final)']);
});

test('US52 — editar rota: renomear, remover parada e excluir', async ({ page, request }) => {
  const u = await createUser(request, 'Edu Edita');
  const ids = [
    await stopId(request, 'Terminal Central'),
    await stopId(request, 'Praça da Matriz'),
    await stopId(request, 'Vila Industrial'),
  ];
  const created = await request.post(`${API}/api/v1/me/routes`, { headers: auth(u.token), data: { name: 'Ida à escola', stopIds: ids } });
  expect(created.status()).toBe(201);
  await login(page, u.email, u.password);
  await page.goto('/routes');
  await visible(page.getByRole('button', { name: 'Rota Ida à escola' })).click();
  await visible(page.getByRole('button', { name: 'Editar' })).click();
  await expect(visible(page.getByText('Editar rota'))).toBeVisible();
  await expect(visible(page.getByLabel('Nome da rota'))).toHaveValue('Ida à escola');
  await visible(page.getByLabel('Nome da rota')).fill('Ida ao colégio');
  await visible(page.getByRole('button', { name: 'Remover Vila Industrial' })).click();
  await visible(page.getByRole('button', { name: 'Salvar rota' })).click();
  await expect(page).toHaveURL(/\/routes$/);
  await expect(visible(page.getByText('Terminal Central → Praça da Matriz', { exact: true }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: 'Rota Ida ao colégio' }))).toBeVisible();

  // O cartão pode continuar aberto da visita anterior: só abre se o "Editar" não estiver à vista
  if (!(await visible(page.getByRole('button', { name: 'Editar' })).count()))
    await visible(page.getByRole('button', { name: 'Rota Ida ao colégio' })).click();
  await visible(page.getByRole('button', { name: 'Editar' })).click();
  await visible(page.getByRole('button', { name: 'Excluir rota' })).click();
  await expect(page).toHaveURL(/\/routes$/);
  await expect(visible(page.getByText('Nenhuma rota ainda'))).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// Pontos e sugestões (US57, RF42/RF43)
// ---------------------------------------------------------------------------------------------

test('RF42/RF43 — enviar sugestão: validação, protocolo de confirmação e lista com status', async ({ page, request }) => {
  const u = await createUser(request, 'Sônia Sugere');
  await login(page, u.email, u.password);
  await page.goto('/suggestions');
  await expect(visible(page.getByText('Nenhuma sugestão enviada'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Enviar sugestão' })).click();
  await expect(visible(page.getByText('Escolha o assunto'))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Linhas e horários' })).click();
  await visible(page.getByLabel('Sua sugestão')).fill('curta');
  await visible(page.getByRole('button', { name: 'Enviar sugestão' })).click();
  await expect(visible(page.getByText('Escreva pelo menos 10 caracteres'))).toBeVisible();
  await visible(page.getByLabel('Sua sugestão')).fill('Mais horários da linha 232 aos sábados de manhã, por favor.');
  await visible(page.getByRole('button', { name: 'Enviar sugestão' })).click();
  await expect(
    visible(page.getByText(/^Recebemos sua sugestão\. Protocolo SUG-\d{4}-\d{5}\. Você será avisado quando houver resposta\.$/)),
  ).toBeVisible();
  const [s] = await me(request, u.token, '/me/suggestions');
  await expect(visible(page.getByText(s.protocol, { exact: true }))).toBeVisible();
  await expect(visible(page.getByText(s.statusLabel, { exact: true })).first()).toBeVisible();
  await expect(visible(page.getByLabel('Sua sugestão'))).toHaveValue('');
});

test('US57 — meus pontos: sugestão implementada soma 20 pontos, nível e ranking', async ({ page, request }) => {
  const u = await createUser(request, 'Paulo Pontua');
  await login(page, u.email, u.password);
  await page.goto('/points');
  await expect(visible(page.getByText('0 pontos', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText('Como ganhar'))).toBeVisible();

  const s = (
    await (
      await request.post(`${API}/api/v1/me/suggestions`, {
        headers: auth(u.token),
        data: { category: 'app', message: 'Modo escuro automático à noite seria ótimo.' },
      })
    ).json()
  ).data;
  const ok = await request.patch(`${API}/api/v1/admin/moderation/suggestions/${s.id}`, {
    headers: auth(await adminToken(request)),
    data: { status: 'done' },
  });
  expect(ok.status()).toBe(200);
  await page.reload();
  await expect(visible(page.getByText('20 pontos', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText(/^(Faltam \d+ pontos para .+|Você chegou ao nível máximo!)$/))).toBeVisible();
  await expect(visible(page.getByText('Paulo P.').or(page.getByText('Paulo Pontua'))).first()).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// Contato de emergência, lugares, favorita personalizada (US51, RF25, US53)
// ---------------------------------------------------------------------------------------------

test('RF61 — salvar, rever e remover o contato de emergência', async ({ page, request }) => {
  const u = await createUser(request, 'Ester Emergência');
  await login(page, u.email, u.password);
  await page.goto('/emergency');
  await expect(visible(page.getByRole('button', { name: 'Salvar contato' }))).toBeDisabled();
  await visible(page.getByLabel('Nome')).fill('Mãe');
  await visible(page.getByLabel('Telefone (opcional)')).fill('(12) 99999-0000');
  await visible(page.getByLabel('E-mail (opcional)')).fill('mae@exemplo.com');
  await visible(page.getByRole('button', { name: 'Salvar contato' })).click();
  await expect(visible(page.getByText('Contato salvo.'))).toBeVisible();
  expect(await me(request, u.token, '/me/emergency-contact')).toMatchObject({ name: 'Mãe', email: 'mae@exemplo.com' });

  await page.reload();
  await expect(visible(page.getByLabel('Nome'))).toHaveValue('Mãe');
  await visible(page.getByRole('button', { name: 'Remover contato' })).click();
  await expect.poll(async () => me(request, u.token, '/me/emergency-contact')).toBeNull();
});

test('RF25 — lugares perto de mim por categoria e "Como chegar"', async ({ page, request }) => {
  const u = await createUser(request, 'Lia Lugares');
  await login(page, u.email, u.password);
  await page.goto('/places');
  await expect(visible(page.getByText(/^Até [\d,.]+ (m|km) de você$/))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Terminais' })).click();
  await expect(visible(page.getByText('Terminal Central', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText('Shopping Centro', { exact: true }))).toHaveCount(0);
  await visible(page.getByRole('button', { name: 'Compras' })).click();
  await expect(visible(page.getByText('Shopping Centro', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText('Terminal Central', { exact: true }))).toHaveCount(0);
  await visible(page.getByRole('button', { name: 'Como chegar' }))
    .first()
    .click();
  await expect(page).toHaveURL(/\/plan\?/);
  await expect(visible(page.getByText('Planejar viagem')).first()).toBeVisible();
});

test('RF47 — personalizar ícone e cor de uma linha favorita', async ({ page, request }) => {
  const u = await createUser(request, 'Fabi Favorita');
  const id = await lineId(request, '232');
  await request.put(`${API}/api/v1/me/favorites/${id}`, { headers: auth(u.token) });
  await login(page, u.email, u.password);
  await page.goto(`/lines/${id}`);
  await visible(page.getByRole('button', { name: 'Personalizar favorita' })).click();
  await expect(page).toHaveURL(new RegExp(`/lines/${id}/style$`));
  await expect(visible(page.getByText('Linha 232'))).toBeVisible();
  await visible(page.getByRole('radio', { name: 'Ícone heart' })).click();
  const color = visible(page.getByRole('radio', { name: /^Cor #/ })).nth(2);
  const hex = ((await color.getAttribute('aria-label')) ?? '').replace('Cor ', '');
  await color.click();
  await visible(page.getByRole('button', { name: 'Salvar' })).click();
  await expect(page).toHaveURL(new RegExp(`/lines/${id}$`));
  await expect
    .poll(async () => (await me(request, u.token, '/me/favorites')).find((f: { id: number }) => f.id === id))
    .toMatchObject({ favoriteIcon: 'heart', favoriteColor: hex });
});

// ---------------------------------------------------------------------------------------------
// Filtros por tipo de serviço, parada e QR (US42, RF68, US45)
// ---------------------------------------------------------------------------------------------

test('US42 — filtros de tipo de serviço combináveis na lista de linhas', async ({ page, request }) => {
  const u = await createUser(request, 'Fred Filtra');
  await login(page, u.email, u.password);
  await openTab(page, 'Linhas');
  await expect(visible(page.getByRole('button', { name: /^Linha 175,/ }))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Executivo', exact: true })).click();
  await expect(visible(page.getByText(/^Linhas filtradas \(\d+\) · Executivo$/))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha E50,/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha N10,/ }))).toHaveCount(0);
  await visible(page.getByRole('button', { name: 'Noturno', exact: true })).click();
  await expect(visible(page.getByText(/^Linhas filtradas \(\d+\) · Executivo, Noturno$/))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha E50,/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha N10,/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha 175,/ }))).toHaveCount(0);
  // Com a busca, os filtros continuam valendo
  await visible(page.getByLabel('Buscar linha')).fill('Vila Ema');
  await expect(visible(page.getByRole('button', { name: /^Linha N10,/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha E50,/ }))).toHaveCount(0);
  await visible(page.getByLabel('Limpar busca')).click();
  await visible(page.getByRole('button', { name: 'Todas', exact: true })).click();
  await expect(visible(page.getByText(/^Todas as linhas \(\d+\)$/))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha 175,/ }))).toBeVisible();
});

test('RF68/US42 — detalhe da parada mostra primeiro e último ônibus e filtra por tipo', async ({ page, request }) => {
  const u = await createUser(request, 'Pietra Parada');
  await login(page, u.email, u.password);
  await page.goto(`/stops/${await stopId(request, 'Terminal Central')}`);
  await expect(visible(page.getByText('Ponto P001', { exact: false })).first()).toBeVisible();
  await expect(visible(page.getByText(/^\d+ linhas passam aqui$/))).toBeVisible();
  await expect(visible(page.getByText(/Primeiro \d\d:\d\d · [úÚ]ltimo \d\d:\d\d/)).first()).toBeVisible();
  const all = await visible(page.getByRole('button', { name: /^Linha [\w-]+: próximo/ })).count();
  expect(all).toBeGreaterThan(2);
  await visible(page.getByRole('button', { name: 'Expresso', exact: true })).click();
  await expect(visible(page.getByRole('button', { name: /^Linha 175E: próximo/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha 175: próximo/ }))).toHaveCount(0);
  await visible(page.getByRole('button', { name: 'Executivo', exact: true })).click();
  await expect(visible(page.getByRole('button', { name: /^Linha E50: próximo/ }))).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^Linha 175E: próximo/ }))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Expresso', exact: true })).click();
  await visible(page.getByRole('button', { name: 'Executivo', exact: true })).click();
  await expect(visible(page.getByRole('button', { name: /^Linha [\w-]+: próximo/ }))).toHaveCount(all);
});

test('US45 — link do QR /p/<código> abre a parada (e código inexistente avisa)', async ({ page, request }) => {
  const u = await createUser(request, 'Quim QR');
  await login(page, u.email, u.password);
  await page.goto('/p/p006', { waitUntil: 'commit' });
  await expect(page).toHaveURL(new RegExp(`/stops/${await stopId(request, 'Praça da Matriz')}$`));
  await expect(visible(page.getByText('Praça da Matriz')).first()).toBeVisible();
  await expect(visible(page.getByText(/^\d+ linhas? passa/))).toBeVisible();
  await page.goto('/p/XYZ999');
  await expect(visible(page.getByText('Ponto não encontrado.'))).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// Segurança: 2FA e aparelhos conectados (US55, A-08)
// ---------------------------------------------------------------------------------------------

test('US55 — ativar a verificação em duas etapas pela tela de Segurança', async ({ page, request }) => {
  const u = await createUser(request, 'Sílvia Segura');
  await login(page, u.email, u.password);
  await openTab(page, 'Perfil');
  await visible(page.getByRole('button', { name: 'Segurança' })).click();
  await expect(page).toHaveURL(/\/security$/);
  await expect(visible(page.getByText('Desativada', { exact: true }))).toBeVisible();
  await visible(page.getByRole('button', { name: 'Ativar' })).click();
  await expect(visible(page.getByRole('img', { name: 'QR Code para o app autenticador' }))).toBeVisible();
  const secret = ((await visible(page.getByLabel(/^Chave /)).getAttribute('aria-label')) ?? '').replace(/^Chave /, '').replace(/\s+/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await visible(page.getByLabel('Código de 6 números')).fill(await freshTotp(secret));
  await visible(page.getByRole('button', { name: 'Ativar' })).click();
  await expect(visible(page.getByText('Guarde seus códigos de recuperação'))).toBeVisible();
  await expect(visible(page.getByText(/^[0-9a-f]{5}-[0-9a-f]{5}$/))).toHaveCount(10);
  await visible(page.getByRole('button', { name: 'Concluir' })).click();
  await expect(visible(page.getByText('Ativa', { exact: true }))).toBeVisible();
  await expect(visible(page.getByText('10 código(s) de recuperação disponíveis'))).toBeVisible();
  // Agora a senha sozinha não entra
  const r = await request.post(`${API}/api/v1/auth/login`, { data: { email: u.email, password: u.password } });
  expect((await r.json()).data).toMatchObject({ mfaRequired: true });
});

test('US55 — conta com 2FA entra pelo código do app autenticador', async ({ page, request }) => {
  const u = await createUser(request, 'Otávio Código');
  const setup = (await (await request.post(`${API}/api/v1/me/mfa/setup`, { headers: auth(u.token) })).json()).data;
  expect(
    (await request.post(`${API}/api/v1/me/mfa/enable`, { headers: auth(u.token), data: { code: await freshTotp(setup.secret) } })).status(),
  ).toBe(200);
  await page.goto('/login');
  await visible(page.getByLabel('E-mail')).fill(u.email);
  await visible(page.getByLabel('Senha')).fill(u.password);
  await visible(page.getByRole('button', { name: 'Entrar' })).click();
  await expect(page).toHaveURL(/\/login-mfa$/);
  await visible(page.getByLabel('Código de 6 números')).fill(await freshTotp(setup.secret));
  await visible(page.getByRole('button', { name: 'Confirmar' })).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(visible(page.getByText('Otávio', { exact: true }))).toBeVisible();
});

test('A-08 — aparelhos conectados: lista as sessões e desconecta outro aparelho', async ({ page, request }) => {
  const u = await createUser(request, 'Saulo Sessões');
  await login(page, u.email, u.password);
  await page.goto('/security');
  await expect(visible(page.getByText('Aparelhos conectados', { exact: true }))).toBeVisible();
  await expect(
    visible(page.getByRole('button', { name: /\(este aparelho\)$/ }).or(page.getByText(/\(este aparelho\)$/))).first(),
  ).toBeVisible();
  const sessions = await me(request, u.token, '/me/sessions');
  expect(sessions.length).toBe(2);
  await expect(visible(page.getByRole('button', { name: 'Sair', exact: true }))).toHaveCount(1);
  await visible(page.getByRole('button', { name: 'Sair', exact: true })).click();
  await expect(visible(page.getByRole('button', { name: 'Sair', exact: true }))).toHaveCount(0);
  // O token do outro "aparelho" (o cadastro pela API) deixou de valer
  await expect.poll(async () => (await request.get(`${API}/api/v1/me`, { headers: auth(u.token) })).status()).toBe(401);
});

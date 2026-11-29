import { defineConfig, devices } from '@playwright/test';

/**
 * Testes ponta a ponta do app (versão web) contra a API real — Sprint 1, 2 e 3 (app + painel administrativo).
 *
 * Como rodar (Linux, a partir da raiz Sprint03/):
 *   1. Banco (docker compose up -d db) com migrações e seed:   cd backend && npm run migrate && npm run seed
 *   2. API na porta 3333 (banco de desenvolvimento "dmr"):    cd backend && npx tsx src/server.ts
 *   3. Build web do app (uma vez, ou após mudar o app):        cd mobile && npx expo export -p web
 *   4. Servir o build na porta 8081 (SPA):                     cd e2e && node serve-web.mjs
 *   5. Navegadores (uma vez):                                  cd e2e && npm ci && npx playwright install --with-deps chromium webkit
 *   6. Suíte completa nos 3 projetos:                          cd e2e && npx playwright test
 *      Só um projeto:                                          npx playwright test --project=desktop
 * Os passos 2 e 4 são iniciados automaticamente pelo "webServer" abaixo quando nada estiver ouvindo nas portas.
 * A API sem "watch" não recarrega código novo: reinicie-a depois de mudar o backend (e rode "npm run certs" uma vez
 * para o teste de HTTPS da US13, porta 3443).
 * API em outra porta: API_URL=http://localhost:3334 npx playwright test, com o app exportado por
 *   EXPO_PUBLIC_API_URL=http://localhost:3334 npx expo export -p web --clear   (o --clear é obrigatório ao trocar a variável).
 *
 * Projetos: desktop (Chromium 1280x800), pixel7 (Chromium, Pixel 7) e iphone13 (WebKit, iPhone 13).
 * Se o WebKit não puder rodar na máquina, use PW_IPHONE_CHROMIUM=1 (descritor do iPhone 13 no Chromium).
 */
const APP_URL = process.env.APP_URL ?? 'http://localhost:8081';
const API_URL = process.env.API_URL ?? 'http://localhost:3333';
const { defaultBrowserType: _iphoneBrowser, ...iphone13 } = devices['iPhone 13'];

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'report' }]],
  use: {
    baseURL: APP_URL,
    viewport: { width: 390, height: 844 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // Perto do Terminal Central (rede de demonstração em São José dos Campos)
    geolocation: { latitude: -23.188, longitude: -45.886 },
    permissions: ['geolocation'],
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // US56 — o tutorial de primeira abertura já visto (o teste do tutorial começa com o armazenamento vazio)
    storageState: { cookies: [], origins: [{ origin: new URL(APP_URL).origin, localStorage: [{ name: 'dmr.onboarded', value: '1' }] }] },
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        // Usa o Chrome instalado se PW_CHANNEL=chrome; senão o Chromium do Playwright (ou CHROMIUM_PATH)
        channel: process.env.PW_CHANNEL || undefined,
        launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
      },
    },
    {
      name: 'pixel7',
      use: {
        ...devices['Pixel 7'],
        launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
      },
    },
    {
      name: 'iphone13',
      // O WebKit do Linux às vezes devolve "internal error" num goto durante o redirecionamento do app:
      // uma nova tentativa só neste projeto (as falhas reais continuam falhando, e o relatório marca "flaky").
      retries: 1,
      use: process.env.PW_IPHONE_CHROMIUM ? { ...iphone13, browserName: 'chromium' } : { ...devices['iPhone 13'] },
    },
  ],
  webServer: [
    {
      command: 'npx tsx src/server.ts',
      cwd: '../backend',
      url: `${API_URL}/api/v1/health`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'node serve-web.mjs',
      url: APP_URL,
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});

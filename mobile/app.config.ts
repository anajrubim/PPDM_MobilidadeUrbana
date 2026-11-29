import type { ExpoConfig } from 'expo/config';

const isProd = process.env.APP_ENV === 'production';

/**
 * Mobilidade Urbana — Sprint 3.
 * Roda no Android Studio (projeto nativo em `android/`, emulador ou celular), no Expo Go e no navegador.
 * React Native 0.86 exige Android 7.0 (API 24) ou mais novo.
 */
const config: ExpoConfig = {
  name: 'Mobilidade Urbana',
  slug: 'mobilidade-urbana',
  scheme: 'mobilidade',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  // US39 — segue o tema do sistema (claro/escuro); o usuário pode fixar nas Preferências
  userInterfaceStyle: 'automatic',
  android: {
    package: 'app.mobilidade.urbana',
    versionCode: 3,
    adaptiveIcon: {
      backgroundColor: '#1B4F72',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS', 'CAMERA', 'RECORD_AUDIO', 'VIBRATE'],
    // Com projeto Firebase: coloque o google-services.json em mobile/ e descomente (push remoto, US17)
    // googleServicesFile: './google-services.json',
  },
  ios: { bundleIdentifier: 'app.mobilidade.urbana', supportsTablet: false },
  // US31 — RN 0.86/Expo 57 exigem Android 7.0 (API 24); ver docs/adr/ADR-001-android-minimo.md
  // US45 — o QR do ponto abre o app: mobilidade://stops/<id>
  web: { favicon: './assets/favicon.png', bundler: 'metro', name: 'Mobilidade Urbana', themeColor: '#1B4F72' },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-secure-store',
    [
      'expo-location',
      { locationWhenInUsePermission: 'Usamos sua localização para mostrar onde você está no mapa e os pontos mais próximos.' },
    ],
    ['expo-splash-screen', { backgroundColor: '#1B4F72', image: './assets/icon.png', imageWidth: 120 }],
    // US17/US18 — notificações do sistema (atrasos, itinerário, ônibus chegando). Push remoto: ver docs/NOTIFICACOES.md
    ['expo-notifications', { color: '#1B4F72', defaultChannel: 'alertas' }],
    // ---------- Sprint 3 (ADR-007): câmera, galeria, voz ----------
    // US45/US49 — leitor de QR do ponto e código de barras do cartão
    ['expo-camera', { cameraPermission: 'Usamos a câmera para ler o QR Code do ponto e o código de barras do seu cartão.' }],
    // US48/RF41 — foto do ponto de parada
    [
      'expo-image-picker',
      {
        photosPermission: 'Usamos suas fotos para você enviar a imagem de um ponto de parada.',
        cameraPermission: 'Usamos a câmera para você fotografar um ponto de parada.',
      },
    ],
    // US46 — busca por voz (só no app instalado; no Expo Go o botão some)
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'Usamos o microfone para a busca por voz.',
        speechRecognitionPermission: 'Usamos o reconhecimento de fala para entender o que você procura.',
        androidSpeechServicePackages: ['com.google.android.googlequicksearchbox'],
      },
    ],
    'expo-sharing',
    // Em desenvolvimento a API local roda em HTTP (10.0.2.2:3333); em produção só HTTPS (US13)
    // US31 — compatibilidade: minSdk 24 (Android 7.0) declarado explicitamente, o mínimo do React Native 0.86
    ['expo-build-properties', { android: { usesCleartextTraffic: !isProd, minSdkVersion: 24 } }],
    // Assinatura de release pelas propriedades do Gradle (sem elas, usa a keystore de debug)
    './plugins/with-release-signing.js',
    // Windows: encurta o caminho do build nativo (limite de 260 caracteres)
    './plugins/with-short-native-path.js',
    // Java 17 para o Gradle (o Android Studio novo traz Java 25, que quebra o Gradle sync do React Native)
    './plugins/with-gradle-daemon-jdk.js',
  ],
  experiments: { typedRoutes: false },
  extra: {
    // Vazio = descobre sozinho (mesmo computador do Metro, porta 3333). Ver src/lib/api.ts
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
  },
};

export default config;

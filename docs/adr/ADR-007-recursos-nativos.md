# ADR-007 — Recursos nativos x Expo Go x navegador

**Status:** aceito (Sprint 3, US45–US50, RF62)

## Contexto

Câmera, leitura de código de barras, reconhecimento de voz, sensor de luz e brilho existem de formas diferentes no
APK, no Expo Go e no navegador. `expo-speech-recognition` nem existe no Expo Go.

## Decisão

- `mobile/src/lib/capabilities.ts` centraliza `isAvailable(recurso)` e o texto de alternativa (`UNAVAILABLE_REASON`).
  As telas consultam antes de mostrar o botão; nada quebra quando o recurso falta.
- | Recurso                    | APK                                         | Expo Go | Navegador                     | Alternativa                     |
  | -------------------------- | ------------------------------------------- | ------- | ----------------------------- | ------------------------------- |
  | QR do ponto                | `expo-camera`                               | sim     | não                           | digitar o código impresso       |
  | Código de barras do cartão | `expo-camera`                               | sim     | não                           | digitar o número                |
  | Foto do ponto              | câmera + galeria                            | sim     | galeria (arquivo)             | —                               |
  | Voz                        | `expo-speech-recognition` (pt-BR)           | não     | Web Speech API quando existir | botão oculto                    |
  | Leitura em voz alta        | `expo-speech`                               | sim     | `speechSynthesis`             | —                               |
  | Brilho automático          | `LightSensor` + `expo-brightness` (Android) | parcial | não                           | opção desativada com explicação |
- Fotos são reduzidas no aparelho (≤ 1600 px, JPEG 0,7) e a API re-encoda com `sharp`, removendo EXIF.
- Permissões com textos em português no `app.config.ts` (câmera, galeria, microfone, reconhecimento de fala).

## Consequências

- O teste de voz e de sensor de luz só é possível em aparelho real (checklist do celular).
- Uma mudança de módulo nativo exige `expo prebuild` e novo APK (o Expo Go não basta para tudo).

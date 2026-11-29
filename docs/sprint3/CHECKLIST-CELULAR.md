# Checklist do celular — Sprint 3 (H-13, último passo)

O que depende do aparelho real e não roda em teste automatizado. Faça com o APK 1.0.0 instalado
(`ANDROID-WINDOWS.bat` → opção de instalar no celular via USB, ou `npm run android:instalar`), a API rodando no PC e o
celular na mesma rede Wi-Fi. Conta: `marina@email.com` / `Senha@123`. Marque cada item e anote o modelo e a versão do
Android.

Aparelho: ____________________ · Android: ______ · Data: _**/**_/______

## Permissões (primeira vez)

- [ ] Localização: o app pede ao abrir o mapa; recusar mostra o aviso e o app continua funcionando.
- [ ] Notificações (Android 13+): pedido na primeira vez; aceitar e ver um aviso de teste (`/dev/simular` no PC).
- [ ] Câmera: pedida só ao tocar em "Ler QR" ou "Escanear código de barras".
- [ ] Microfone: pedido só ao tocar no microfone da busca.

## Câmera

- [ ] **QR do ponto (US45):** no painel, Paradas → QR → imprimir ou abrir a folha na tela do PC; no celular, Paradas →
      "Ler QR" → aponte: abre a parada certa em até 2 s.
- [ ] QR de outro site (qualquer QR comum): o app avisa que não é de um ponto e não abre nada.
- [ ] **Cartão (US49):** Perfil → Cartões → Novo → "Escanear código de barras" num cartão ou código impresso (Code 128/EAN):
      o número aparece preenchido; salvar mostra só os 4 últimos dígitos.
- [ ] **Foto do ponto (US48/RF41):** numa parada → "Enviar foto" → câmera → enviar: aparece "aguardando moderação";
      no painel, Moderação → aprovar → a foto aparece na parada.

## Voz e fala

- [ ] **Busca por voz (US46):** aba Linhas → microfone → diga "linha 175": a busca mostra a 175. Na aba Paradas, diga
      "terminal central".
- [ ] Sem internet: anote o que o microfone faz (o reconhecimento depende do serviço de fala do Google no aparelho).
- [ ] **Fala (RF62):** parada → "ouvir" nos próximos horários; Ao vivo → "ouvir" na contagem; com a opção de voz ligada
      nas Preferências, a viagem ativa fala "desça no próximo ponto".

## Sensores

- [ ] **Brilho automático (US47):** com a opção ligada, abra o QR/cartão ao sol ou com uma lanterna perto do sensor: o
      brilho sobe; ao sair da tela volta ao normal.
- [ ] **Viagem ativa (US50/US51/US53):** Planejar uma viagem curta real → "Iniciar viagem" → ao entrar no ônibus,
      "Embarque confirmado" em até ~1 min; perto do destino, "Desça no próximo ponto" (vibra); desviar a pé por mais de
      30 s mostra "Você saiu da rota" e oferece recalcular; no fim, "Deu certo?" (RF81).
- [ ] Sem andar de ônibus: na viagem ativa, toque em "Simular percurso (demonstração)" (aparece no APK de release, abaixo do
      cartão da etapa): o app percorre o mesmo caminho com leituras de demonstração até "Você chegou" e "Como foi o embarque?".

## Aparência e uso

- [ ] Tema escuro (Preferências): todas as telas legíveis, inclusive o mapa no modo "Automático".
- [ ] Fonte do sistema no maior tamanho: textos não cortam nos botões principais.
- [ ] TalkBack ligado: abas, botões do mapa e o painel admin anunciam nomes e estado selecionado.
- [ ] Economia de dados: com a opção ligada, a faixa aparece no Início e o Ao vivo atualiza a cada 15 s.
- [ ] Painel admin no celular: Perfil → "Painel administrativo" (conta admin + código 2FA) → abas embaixo; criar e
      arquivar uma linha de teste.
- [ ] Modo avião: Linhas e Paradas abrem com o que foi salvo; ao voltar a rede, a faixa some e os dados atualizam.

## Resultado

Itens com problema (tela, o que aconteceu, print):

1.
2.

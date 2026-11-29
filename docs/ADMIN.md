# Painel administrativo (US32–US38, RQ-ADM-MOBILE)

O painel fica **dentro do próprio app** (Expo Router, rota `/admin`): funciona no navegador do PC, no navegador do
celular e no APK. Não há um segundo projeto para manter (ADR-005).

## Acesso

| Onde                            | Endereço                                                          |
| ------------------------------- | ----------------------------------------------------------------- |
| PC (app web em desenvolvimento) | `http://localhost:8081/admin`                                     |
| Celular na mesma Wi-Fi          | `http://<IP-do-PC>:8081/admin`                                    |
| APK                             | Perfil → **Painel administrativo** (só aparece para contas admin) |

**Conta de demonstração** (criada pelo `npm run seed`): `admin@mobilidade.gov.br` / `Admin@123`.

### Verificação em duas etapas (obrigatória para admin)

1. Entre com e-mail e senha. Na primeira vez o app abre **Segurança → Ativar verificação em duas etapas**.
2. Leia o QR Code com um app autenticador (Google Authenticator, Microsoft Authenticator, Aegis…) ou digite a chave.
3. Digite o código de 6 dígitos. Guarde os **códigos de recuperação** mostrados (cada um vale uma vez).

Na conta de demonstração o 2FA já vem ligado com um segredo fixo, para a apresentação:

```
npm --prefix backend run totp          # mostra o código de 6 dígitos atual do admin de demonstração
```

Códigos de recuperação da demonstração: `demo1-00001` a `demo1-00010`.

## Navegação por tamanho de tela

| Largura              | Navegação                                                                  |
| -------------------- | -------------------------------------------------------------------------- |
| ≥ 1024 px (PC)       | barra lateral fixa                                                         |
| 600–1023 px (tablet) | botão ☰ abre a gaveta                                                     |
| < 600 px (celular)   | barra inferior: Visão geral, Linhas, Comunicados, **Mais** (demais seções) |

Tabelas viram cartões no celular; ações destrutivas sempre pedem confirmação.

## Seções

| Seção            | O que faz                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Visão geral**  | ativos 7/30 dias, linhas ativas, avaliação média, denúncias, fotos e sugestões pendentes, manutenções                                                                                                                                                                                                                                                                                  |
| **Linhas**       | busca e filtros (ativas, inativas, arquivadas); nova linha; editar dados, horários e trajeto (mapa: toque nas paradas na ordem; lista com subir/descer/remover e minutos desde o início). **Excluir** mostra o impacto: sem dados ligados apaga; com favoritas/viagens/avaliações **arquiva** (some para o usuário, o histórico fica e os alertas de chegada são desligados com aviso) |
| **Paradas**      | cadastro com posição pelo toque no mapa, zona tarifária, **QR do ponto** (celular: compartilhar PNG; PC: baixar ou imprimir) e “Imprimir vários” (folha A4)                                                                                                                                                                                                                            |
| **Importar CSV** | modelos, pré-visualização com erros por linha, confirmação tudo-ou-nada — ver [CSV.md](CSV.md)                                                                                                                                                                                                                                                                                         |
| **Manutenções**  | linha + período + mensagem. No período a linha some do planejador e do “ao vivo”, aparece “Em manutenção” e quem favorita é avisado                                                                                                                                                                                                                                                    |
| **Comunicados**  | todos os usuários ou quem favorita uma linha; prévia do cartão, número de destinatários, confirmação, histórico (máx. 10/hora)                                                                                                                                                                                                                                                         |
| **Relatórios**   | Uso (ativos, cadastros, planos, QR, voz, linhas mais vistas, taxa de embarque bem-sucedido) e Avaliações (distribuição, média semanal, piores linhas, denúncias por categoria); 7/30/90 dias ou período livre; **Exportar CSV/JSON**                                                                                                                                                   |
| **Moderação**    | denúncias, fotos e sugestões: mudar o status avisa o autor e credita pontos (US57); foto ampliável                                                                                                                                                                                                                                                                                     |
| **Tarifas**      | zonas e valores (tarifa da viagem = maior zona; baldeação em até 2 h sem custo extra)                                                                                                                                                                                                                                                                                                  |
| **Auditoria**    | quem fez o quê e quando (login, 2FA, linhas, paradas, importação, comunicados, moderação, cartões); filtros por pessoa, ação e período. Senhas, tokens, códigos 2FA e números de cartão nunca são gravados                                                                                                                                                                             |

## Segurança

- Todas as rotas `/api/v1/admin/*` exigem token de uma conta `role = 'admin'` (403 para usuário comum, 401 sem token)
  e têm limite de requisições próprio.
- Toda alteração gera registro na auditoria.
- O token do passo 2FA só vale para o 2FA (5 min) e fica em memória no app.

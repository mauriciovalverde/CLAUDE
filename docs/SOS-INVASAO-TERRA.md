# SOS – Invasão de Terra · manual de configuração

Módulo do app AMPARO. Um usuário em perigo aciona o SOS; a administração verifica e, se confirmar, emite um **alerta geolocalizado por push nativo** (FCM no Android, APNs no iPhone) para os usuários do aplicativo dentro de um raio.

> **Limite importante:** o alerta chega **somente a quem usa o app AMPARO** com notificações autorizadas e localização recente (ou região de interesse). Ele **não** alcança todos os celulares da região. Isso só é possível com **Cell Broadcast**, a tecnologia usada pela Defesa Civil no "Defesa Civil Alerta" (via Anatel e operadoras). Aqui ela fica preparada na interface `CellBroadcastGateway` e **desativada** até existir integração institucional autorizada.

## 1. Peças

| Peça | Arquivo |
|---|---|
| Banco (tabelas, RLS, funções, auditoria, LGPD) | `docs/sql/sos-invasao-terra.sql` |
| Dados de demonstração (só ambiente de teste/local) | `docs/sql/sos-dados-teste.sql` |
| Testes do banco (fluxo completo + segurança, 50 verificações) | `docs/sql/sos-testes.sql` |
| Envio de push pelo servidor (Edge Function) | `supabase/functions/sos-push/index.ts` |
| Regras compartilhadas, payloads FCM/APNs, gateways | `supabase/functions/_shared/sos-core.ts`, `gateways.ts` |
| Telas do usuário | `/sos-terra` (botão SOS e meus pedidos), `/alerta-regional/$id` (RegionalAlertScreen), `/alertas-config` (configurações e aptidão) |
| Telas da administração | `/central-sos` (ocorrências, emissão do alerta, alertas emitidos, diagnóstico, administradores, canais, auditoria) |
| Push no app (permissão, canais, token, entrega/abertura) | `src/lib/push-nativo.ts` |
| APK com push | `.github/workflows/apk.yml`, `android-app/` (som em `android-app/resources/sos_alert.wav`) |
| Testes de push (24) | `tests/sos/push.test.ts` |

## 2. Banco de dados

1. No SQL Editor do Lovable Cloud/Supabase, rode `docs/sql/sos-invasao-terra.sql` (pode rodar de novo; é idempotente).
2. Rode `docs/sql/sos-testes.sql`. Ele desfaz tudo no final e deve responder `RESULTADO SOS: 50 de 50 OK`.
3. **Não** rode `sos-dados-teste.sql` em produção (cria contas fictícias). Use só no banco de demonstração/local.

O módulo começa no **modo teste**: nenhum push real sai. O superadministrador troca para "Real" em Central SOS → Canais e modo.

### Perfis
- **Usuário:** qualquer conta logada. Aciona SOS, acompanha o status, envia descrição/foto/vídeo/áudio, informa risco à vida e recebe alertas.
- **Administrador:** linha em `sos_operadores` com nível `admin`. Analisa, confirma/rejeita/pede informações, define raio, emite, atualiza e cancela alertas. Só vê nome/telefone do denunciante se tiver `pode_ver_denunciante`.
- **Superadministrador:** papel `admin` do AMPARO (ex.: perifest@gmail.com) ou nível `superadmin`. Gerencia administradores, vê auditoria e configura canais/modo.
- Quem tem verificação em duas etapas precisa estar com a sessão verificada (aal2) para operar a Central.

### Seleção dos destinatários (no servidor)
`_sos_destinatarios()` usa **Haversine** com pré-filtro por caixa geográfica (o projeto não tem PostGIS). Recebe quem:
alertas ligados **e** (localização autorizada mais nova que `localizacao_max_horas` dentro do raio **ou** região de interesse que encosta no raio).
Para push, o aparelho precisa estar ativo, com token e permissão concedida. Quem está no raio sem push recebe só no sino do app (status `sem_push`).

> Se um dia ativarem PostGIS, dá para trocar o filtro por `ST_DWithin(geography, geography, raio)`; o resultado é o mesmo.

## 3. Envio de push (Edge Function `sos-push`)

```bash
supabase functions deploy sos-push
supabase secrets set FCM_SERVICE_ACCOUNT_JSON="$(cat conta-de-servico-firebase.json)"
supabase secrets set APNS_KEY_P8="$(cat AuthKey_XXXXXX.p8)" APNS_KEY_ID=XXXXXX APNS_TEAM_ID=YYYYYY \
  APNS_BUNDLE_ID=br.com.familiaamparo.app APNS_PRODUCTION=true
```

- **FCM (Android):** Firebase Console → Configurações do projeto → Contas de serviço → Gerar nova chave privada. Usa a API HTTP v1.
- **APNs (iPhone):** Apple Developer → Keys → nova chave com "Apple Push Notifications service (APNs)". Use `APNS_PRODUCTION=false` para builds de desenvolvimento.
- Sem um desses segredos, os aparelhos daquela plataforma ficam como **falhou** ("credenciais não configuradas"). Nada é marcado como enviado sem resposta do Google/Apple.

**Mensagem Android:** `notification` + `data`, `android.priority = high`, canal `critical_alerts` (IMPORTANCE_HIGH), som `sos_alert`, vibração, `visibility: public` (aparece na tela bloqueada). O sistema exibe com o app fechado. Se o usuário desligou som/vibração, o servidor escolhe um canal equivalente sem som/vibração (no Android 8+ o som pertence ao canal).

**Mensagem iPhone:** `apns-priority: 10`, som `sos_alert.caf`. **Critical Alert** (`sound.critical = 1`) só quando o superadministrador marca que a Apple autorizou **e** a gravidade é crítica. Sem isso: som normal + `interruption-level: time-sensitive`, respeitando o silencioso.

**Status registrados em `alert_deliveries`:** `pendente` → `enviado` (aceito pelo FCM/APNs) → `entregue` (o aparelho confirmou: recebeu com o app aberto ou a notificação estava na bandeja ao abrir o app) → `aberto` (tocou e abriu). Também `falhou`, `sem_push`, `teste_simulado` (modo teste) e `cancelado`. Token recusado pelo FCM (`UNREGISTERED`, `SENDER_ID_MISMATCH`, token inválido) ou APNs (`410`, `BadDeviceToken`…) desativa o aparelho até ele registrar um token novo.

## 4. App Android (APK)

1. Firebase Console → adicionar app Android `br.com.familiaamparo.app` → baixar `google-services.json`.
2. GitHub → Settings → Secrets and variables → Actions → **New repository secret** `GOOGLE_SERVICES_JSON` com o conteúdo do arquivo.
3. Rode o workflow "Gerar APK Android". Ele instala o plugin `@capacitor/push-notifications`, adiciona `POST_NOTIFICATIONS` (Android 13+) e `VIBRATE`, copia `sos_alert.wav` para `res/raw` e define `critical_alerts` como canal padrão do FCM.
4. Sem o segredo o APK é gerado **sem push** (aviso no log) e o app não tenta registrar.

No primeiro uso o app pede a permissão de notificação, cria os canais e registra o token. Ao tocar na notificação abre direto a **RegionalAlertScreen**. Com o app aberto, a tela de alerta abre sozinha, com som e vibração do próprio app.

**Tela cheia:** com mensagens `notification + data` (exigidas para aparecer com o app fechado) o Android exibe a notificação de alta prioridade (heads-up e tela bloqueada) e não permite intent de tela cheia. A tela cheia (RegionalAlertScreen em destaque) é usada quando o app está em primeiro plano e o alerta é crítico. Para tela cheia com o app fechado seria preciso mensagem só `data` + serviço nativo próprio + permissão `USE_FULL_SCREEN_INTENT` (restrita pelo Google Play no Android 14+ a apps de chamada/despertador), o que deixaria de garantir a bandeja com o app fechado em vários fabricantes.

## 5. App iPhone

Hoje o AMPARO no iPhone é instalado pelo Safari (PWA), que **não** recebe este push com o app fechado. Para APNs é preciso o app nativo:

1. Num Mac: `cd android-app && npm i @capacitor/ios && npx cap add ios && npx cap sync ios`.
2. Xcode → Signing & Capabilities → **Push Notifications**, **Background Modes → Remote notifications** e **Time Sensitive Notifications**.
3. Converta o som: `afconvert -f caff -d LEI16 android-app/resources/sos_alert.wav sos_alert.caf` e adicione `sos_alert.caf` ao bundle.
4. No `AppDelegate.swift`, repasse o token ao Capacitor (veja `docs/ios/AppDelegate-push.swift`).
5. **Critical Alerts:** peça o entitlement `com.apple.developer.usernotifications.critical-alerts` em https://developer.apple.com/contact/request/notifications-critical-alerts-entitlement/. Só depois de aprovado: adicione o entitlement, ative o pedido `.criticalAlert` no snippet e marque "A Apple autorizou Critical Alerts" na Central SOS.

## 6. O que a Central SOS faz

1. SOS novo aparece com som (Central aberta), no sino dos administradores e por push (aparelhos dos administradores; não no modo teste).
2. Detalhe: mapa, localização aproximada, descrição, anexos, distância do administrador, histórico, quem visualizou. Dados do denunciante só com autorização e motivo, sempre auditados.
3. Ações com **justificativa obrigatória**: confirmar, rejeitar, solicitar informações, ligar para o denunciante, alterar prioridade, encaminhar às autoridades, definir região, encerrar.
4. "Possível invasão de terra" até a confirmação; depois "Ocorrência confirmada pela administração do sistema".
5. **Emitir alerta regional:** mapa com ponto central e círculo, raio 1/3/5/10/25 km ou personalizado, estimativa de alcance, prévia da notificação e da tela, canais (app ativo; SMS/WhatsApp "não configurado"; Cell Broadcast desativado), **confirmação em duas etapas** (código de 6 dígitos válido por 10 min). Um alerta ativo por ocorrência (sem disparo duplicado).
6. Alertas emitidos: enviados, entregues, abertos, falharam, sem push, "estou seguro"; atualizar, cancelar, reenviar pendentes.
7. Diagnóstico: sem permissão de notificação, sem localização recente, tokens inválidos, falhas de envio, usuários alcançáveis.

## 7. Segurança e LGPD

RLS em todas as tabelas; escrita só por funções `security definer`; funções do servidor de push só para `service_role`. Antispam (3 SOS em 10 min e 10 por dia), **ignorado quando há risco imediato à vida**. Toque duplo/reenvio usa a mesma chave (sem duplicar). Telefone do denunciante criptografado (`pgp_sym_encrypt`, chave sem acesso pela API). O alerta público mostra só região aproximada, nunca nome, telefone ou coordenadas. `audit_logs` guarda antes/depois e IP de todas as ações. Retenção (`sos_aplicar_retencao`): rejeitadas 180 dias, ocorrências 730 dias (anonimizadas, coordenada ~1 km), localizações 30 dias, entregas 365 dias.

## 8. Ambiente de demonstração (sem disparo real)

Modo **teste** (padrão): o fluxo é completo, mas a Edge Function não chama FCM/APNs e marca as entregas como `teste_simulado`. As notificações do sino aparecem como "[TESTE]". Num banco de demonstração rode `docs/sql/sos-dados-teste.sql` (24 usuários fictícios em Feira de Santana/BA, com casos de localização antiga, sem permissão, token inválido e iPhone) e entre como `demo-admin@amparo.test` (crie a senha pelo painel de Auth).

## 9. Testes

```bash
npm run test:sos                      # 24 testes de push (payloads, erros, tokens inválidos, cenários)
PGHOST=/caminho/socket PGPORT=5432 tests/sos/run-sql.sh   # Postgres 16 local: migração 2x + dados de teste + 50 verificações
```

Cenários cobertos automaticamente: app aberto, segundo plano, fechado e tela bloqueada (quem exibe: app ou sistema), economia de bateria (prioridade high), iPhone autorizado (APNs), dentro e fora do raio, token inválido, usuário sem permissão, e o cenário completo (SOS → administrador → confirmação → 5 km → estimativa → disparo → entrega/abertura → auditoria).

**Teste em aparelho real (obrigatório antes do modo Real)** — os testes automáticos não substituem o celular, porque quem exibe o alerta é o sistema operacional:

| Cenário | Como testar | Esperado |
|---|---|---|
| App aberto | Alertas de segurança → Testar uma notificação | Tela de alerta abre com som |
| Segundo plano | Teste e aperte "início" | Notificação na bandeja com som e vibração |
| App fechado | Feche o app (deslize nos recentes) e teste | Notificação na bandeja |
| Tela bloqueada | Bloqueie e teste | Conteúdo visível na tela bloqueada |
| Economia de bateria | Ative economia de bateria/Doze | Notificação chega (alguns fabricantes atrasam: Xiaomi/Huawei exigem liberar "inicialização automática") |
| Toque | Toque na notificação | Abre RegionalAlertScreen e a Central mostra "aberto" |

**Modo silencioso:** não é garantido. No Android depende do canal, do "Não perturbe" e do fabricante. No iPhone o som só toca no silencioso com Critical Alerts aprovado pela Apple.

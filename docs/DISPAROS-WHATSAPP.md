# Central de Disparos — WhatsApp (API oficial)

Módulo **privado** em **`/disparos`**: só o **dono** e quem ele liberar enxergam (nem outros administradores). Para quem tem acesso aparece o link “Central de Disparos” na barra lateral e um atalho na aba **Disparos** do Painel administrativo; para os demais, o link não existe e o endereço volta para o Início.
Os envios usam somente a **WhatsApp Business Cloud API** da Meta. O módulo **não** automatiza o WhatsApp Web,
**não** simula cliques, **não** importa participantes de grupos do WhatsApp e **não** tem meios de contornar bloqueios.

Sem a conexão oficial, a Central funciona para cadastrar, organizar e preparar campanhas, e avisa em todas as telas
que o envio depende da conexão. Nada sai da fila enquanto o token não estiver no servidor e o teste de conexão não tiver passado.

## O que tem

| Menu | O que faz |
|---|---|
| Dashboard | KPIs de contatos, grupos e campanhas (criadas, agendadas, concluídas, canceladas); mensagens solicitadas, enviadas, entregues, lidas, respondidas, falhas e bloqueadas; descadastros; gráfico de 30 dias; histórico recente. |
| Contatos | Cadastro manual; importação de Excel (.xlsx), CSV e VCF com mapeamento de colunas; busca por nome, telefone, cidade, bairro ou etiqueta; filtros combinados; seleção múltipla (página, todo o filtro, “só os autorizados”); categorias e etiquetas; detecção e mesclagem de duplicados; origem e histórico de consentimento; exportação. |
| Grupos de Disparo | Listas **internas** de destinatários (não são grupos do WhatsApp). Criar, renomear, duplicar e excluir; adicionar e remover integrantes; criação automática por cidade, bairro ou categoria; importar lista direto num grupo; contagem de integrantes; os 5 grupos de exemplo. |
| Nova Campanha | Nome → destinatários (grupos + filtros inteligentes + contatos avulsos, sem repetição) → contagem de únicos e autorizados → mensagem (modelo aprovado ou texto livre na janela de 24 h) → variáveis ({primeiro_nome}, {nome}, {cidade}, {bairro}, {categoria}) → anexo (imagem, vídeo, documento) → prévia com contatos reais → agora ou agendado (com fuso) → confirmação. Rascunho salvo a qualquer momento; texto pode virar modelo. |
| Campanhas Agendadas | Calendário mensal + lista; reagendar, pausar/retomar, cancelar. |
| Modelos de Mensagens | Criar modelos com variáveis, rodapé e botões; enviar para aprovação da Meta; sincronizar status; nova versão; envio de teste para um contato autorizado. |
| Histórico | Situação de cada destinatário, funil, motivos de falha (códigos da Meta em português), exportação, reprocessar, reenviar só falhas temporárias, auditoria da campanha. |
| Relatórios | Por período: totais, taxa de entrega e leitura, custo estimado × apurado; Excel e CSV; descadastros e auditoria. |
| Configurações do WhatsApp | Phone Number ID, WABA, versão da API, fuso, lote, tentativas, tabela de preços, palavras de descadastro; status dos segredos; URL do webhook; teste de conexão; níveis de acesso da equipe; passo a passo da Meta. |

### Regras de segurança (aplicadas no banco, não só na tela)
- **Acesso só por convite:** ninguém tem acesso automático, nem administradores. Níveis em `wa_operadores`: **dono** (acesso total; único que concede/retira acesso, altera configurações e lê os webhooks), **disparo** (confirma, cancela, reagenda, reenvia), **editor** (contatos, grupos, modelos, rascunhos), **leitura** (consulta). O dono não pode ser criado nem removido pelo aplicativo, só pelo SQL Editor. Concessões e retiradas de acesso ficam na auditoria.
- **Consentimento (LGPD):** só recebe quem está “autorizado” com origem registrada. Pendentes, negados e descadastrados são **bloqueados automaticamente** e aparecem como “bloqueado” com o motivo. Reativar um descadastrado exige evidência escrita. Todo o histórico de consentimento fica em `wa_consentimentos`.
- **Descadastro:** resposta com palavra de saída (“sair”, “parar”…) ou o erro 131050 da Meta (pessoa parou de receber marketing) descadastra na hora, coloca o telefone (em hash) na lista de supressão e responde com a confirmação se a janela de 24 h estiver aberta. Exclusão de contato anonimiza o histórico.
- **Sem duplicidade:** cada telefone entra uma única vez por campanha (restrição única no banco).
- **Credenciais só no servidor:** o token nunca passa pelo navegador nem pelo banco.
- **Webhook autenticado:** assinatura `X-Hub-Signature-256` conferida com a chave do app.
- **Reenvio:** só para falhas temporárias (limite de taxa, instabilidade da Meta etc.), com espera crescente e limite de tentativas. Falha de rede sem resposta (estado incerto) **não** é reenviada automaticamente, para não duplicar mensagem.
- **Auditoria:** criação, confirmação, cancelamento, reagendamento, pausa, importações, ações em massa, mudanças de configuração e de permissão ficam em `wa_auditoria`.

### Limites reais da API (não são “bugs”)
- Mensagem iniciada pela empresa exige **modelo aprovado** pela Meta. Texto livre só para quem escreveu nas últimas 24 h; a Central conta e bloqueia os demais.
- Modelos com cabeçalho de mídia: crie no WhatsApp Manager (a Meta exige um arquivo de exemplo enviado por upload) e depois use **Sincronizar**.
- Limite diário de conversas e qualidade do número são definidos pela Meta; o teste de conexão mostra os valores atuais.
- O custo é **estimado** pela tabela das Configurações; o valor oficial é o da fatura da Meta.
- “Lida” depende de a pessoa não ter desligado a confirmação de leitura.

## Instalação (Lovable Cloud / Supabase)

1. **Banco:** no SQL Editor, rode `docs/sql/disparos-whatsapp.sql` (pode ser rodado de novo; é idempotente). Cria tabelas, RLS, funções, o bucket `wa-midia` e as permissões.
   Em seguida, cadastre-se como **dono** (troque pelo e-mail com que você entra no AMPARO):
   ```sql
   insert into public.wa_operadores (user_id, nivel)
   select id, 'dono' from auth.users where email = 'SEU-EMAIL-AQUI'
   on conflict (user_id) do update set nivel = 'dono';
   ```
   Sem esse passo ninguém vê a Central.
2. **Funções do servidor:** publique `supabase/functions/wa-api` e `supabase/functions/wa-webhook` (com `supabase functions deploy wa-api` e `supabase functions deploy wa-webhook`, ou pedindo ao Lovable). Ambas com `verify_jwt = false` (já em `supabase/config.toml`): a `wa-api` valida o usuário por conta própria e a `wa-webhook` é chamada pela Meta.
3. **Segredos** (Edge Functions → Secrets):
   - `WHATSAPP_TOKEN`: token permanente de usuário do sistema com `whatsapp_business_messaging` e `whatsapp_business_management`;
   - `WHATSAPP_APP_SECRET`: Configurações do app → Básico → Chave secreta;
   - `WHATSAPP_VERIFY_TOKEN`: texto qualquer, usado na verificação do webhook;
   - `WA_CRON_SECRET` (opcional): para o agendador do item 6.
4. **Meta:** no app → WhatsApp → Configuração, cadastre a URL `https://<projeto>.supabase.co/functions/v1/wa-webhook` (aparece pronta em Configurações do WhatsApp), o `WHATSAPP_VERIFY_TOKEN` e assine o campo **messages**.
5. Na Central → **Configurações do WhatsApp**, preencha Phone Number ID e WABA ID e clique em **Testar conexão**.
6. **Agendador (recomendado):** sem ele, campanhas agendadas só saem enquanto alguém com nível de disparo estiver com a Central aberta (o painel processa a fila a cada 30 s). Com `pg_cron` + `pg_net`, use o exemplo comentado no fim do SQL (chama `wa-api` com `acao: "processar"` e o cabeçalho `x-cron-secret` a cada minuto).

## Testes

- **Banco:** `docs/sql/testes/disparos-whatsapp.test.sql` (78 verificações) roda num Postgres 16 com `docs/sql/testes/supabase-stub.sql` (simula `auth`, papéis e `storage`). Resultado em 04/12/2026: **92 de 92 OK**. Cobre acesso só por convite (outro administrador sem acesso não lê nada, não se dá acesso e não abre o painel; só o dono concede e retira acesso, não cria outro dono e não se remove; concessão auditada), normalização de telefones (incluindo internacionais), RLS por nível, importação, filtros, grupos, duplicados e mesclagem, bloqueio sem consentimento, guarda de modelos, ciclo da campanha, fila, webhooks (status, respostas, descadastro, 131050), estado incerto, reenvio, cancelamento, janela de 24 h, anonimização, estatísticas, auditoria e configuração.
- **Lógica pura:** `npm test` (leitura de CSV/VCF, mapeamento de colunas, normalização, montagem do payload da API, variáveis, classificação de erros).
- **Tela:** Playwright em celular e computador com as RPCs executadas no Postgres de teste: todas as 9 seções sem erro de execução, contagem de destinatários (selecionados/únicos/autorizados/bloqueados com motivo) vinda do banco, detalhe de campanha e calendário.
- **Não testado aqui:** chamadas reais à Graph API e entrega do webhook pela Meta (dependem das credenciais do número).

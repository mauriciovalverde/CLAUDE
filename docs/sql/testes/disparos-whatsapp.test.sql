-- Testes da Central de Disparos WhatsApp (rodar num PostgreSQL local depois de supabase-stub.sql e disparos-whatsapp.sql).
-- Cada verificação grava OK/FALHOU em t_res; o resumo sai no final. Usuários: A=admin, E=equipe (editor),
-- L=equipe só leitura, D=equipe com nível disparo, F=família comum, anônimo.
\set ON_ERROR_STOP 1
create table if not exists public.t_res (n serial, ok boolean, teste text);
create or replace function public.t_ok(c boolean, t text) returns void language sql security definer as $$ insert into public.t_res(ok, teste) values (coalesce(c, false), t) $$;
grant execute on function public.t_ok(boolean, text) to anon, authenticated, service_role;
create or replace function public.t_como(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u, ''), false);
  execute 'set role ' || case when u is null then 'anon' else 'authenticated' end;
end $$;
grant execute on function public.t_como(text) to anon, authenticated, service_role;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000e','e@x'),
 ('00000000-0000-0000-0000-00000000000f','f@x'),('00000000-0000-0000-0000-00000000000b','l@x'),('00000000-0000-0000-0000-00000000000d','d@x'),('00000000-0000-0000-0000-00000000000c','c@x');
insert into public.user_roles values ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000e','equipe'),
 ('00000000-0000-0000-0000-00000000000b','equipe'),('00000000-0000-0000-0000-00000000000d','equipe'),('00000000-0000-0000-0000-00000000000f','familia'),('00000000-0000-0000-0000-00000000000c','admin');
-- Acesso só por convite: A é o dono (cadastrado pelo SQL Editor); C é outro administrador SEM acesso.
insert into public.wa_operadores(user_id, nivel) values ('00000000-0000-0000-0000-00000000000a','dono'),('00000000-0000-0000-0000-00000000000e','editor'),
 ('00000000-0000-0000-0000-00000000000b','leitura'),('00000000-0000-0000-0000-00000000000d','disparo');

-- ---------------------------------------------------------------- só quem foi convidado enxerga
select t_ok(wa_nivel('00000000-0000-0000-0000-00000000000a') = 3 and wa_e_dono('00000000-0000-0000-0000-00000000000a'), 'dono tem acesso total');
select t_ok(wa_nivel('00000000-0000-0000-0000-00000000000c') = 0, 'outro administrador sem convite não tem acesso');
select t_ok(wa_nivel('00000000-0000-0000-0000-00000000000f') = 0, 'família não tem acesso');
select t_como('00000000-0000-0000-0000-00000000000c');
do $$ begin
  perform t_ok(not exists (select 1 from public.wa_config), 'outro administrador não lê a configuração');
  perform t_ok(not exists (select 1 from public.wa_operadores), 'outro administrador não vê quem tem acesso');
  begin insert into public.wa_operadores(user_id, nivel) values ('00000000-0000-0000-0000-00000000000c', 'disparo'); perform t_ok(false, 'outro administrador não se dá acesso');
  exception when others then perform t_ok(true, 'outro administrador não se dá acesso'); end;
  begin perform public.wa_stats_central(); perform t_ok(false, 'outro administrador não abre o painel');
  exception when others then perform t_ok(true, 'outro administrador não abre o painel'); end;
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000d');
do $$ begin
  begin insert into public.wa_operadores(user_id, nivel) values ('00000000-0000-0000-0000-00000000000c', 'leitura'); perform t_ok(false, 'nível disparo não concede acesso');
  exception when others then perform t_ok(true, 'nível disparo não concede acesso'); end;
  update public.wa_config set lote_por_execucao = 7 where id = 1;
  perform t_ok((select lote_por_execucao from public.wa_config) <> 7, 'nível disparo não altera configuração');
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000a');
do $$ begin
  insert into public.wa_operadores(user_id, nivel) values ('00000000-0000-0000-0000-00000000000c', 'leitura');
  perform t_ok(public.wa_nivel('00000000-0000-0000-0000-00000000000c') = 1, 'dono concede acesso');
  perform t_ok(exists (select 1 from public.wa_auditoria where acao = 'acesso_concedido' and entidade_id = '00000000-0000-0000-0000-00000000000c'), 'concessão de acesso auditada');
  delete from public.wa_operadores where user_id = '00000000-0000-0000-0000-00000000000c';
  perform t_ok(public.wa_nivel('00000000-0000-0000-0000-00000000000c') = 0, 'dono retira acesso');
  begin insert into public.wa_operadores(user_id, nivel) values ('00000000-0000-0000-0000-00000000000c', 'dono'); perform t_ok(false, 'dono não cria outro dono pelo app');
  exception when others then perform t_ok(true, 'dono não cria outro dono pelo app'); end;
  delete from public.wa_operadores where user_id = '00000000-0000-0000-0000-00000000000a';
  perform t_ok(public.wa_e_dono('00000000-0000-0000-0000-00000000000a'), 'dono não se remove sem querer');
end $$;
reset role;

-- ---------------------------------------------------------------- normalização de telefone
select t_ok(wa_normalizar_telefone('(73) 99123-4567') = '5573991234567', 'telefone celular com DDD vira 55+DDD+número');
select t_ok(wa_normalizar_telefone('073 9 9123-4567') = '5573991234567', 'telefone com 0 do DDD');
select t_ok(wa_normalizar_telefone('+55 73 9123-4567') = '5573991234567', 'celular antigo de 8 dígitos ganha o 9');
select t_ok(wa_normalizar_telefone('73 3525-1234') = '557335251234', 'fixo não ganha o 9');
select t_ok(wa_normalizar_telefone('123') is null, 'número curto é recusado');
select t_ok(wa_normalizar_telefone('+1 415 555 2671') = '14155552671', 'número internacional');

-- ---------------------------------------------------------------- anônimo e família não veem nada
select t_como(null);
do $$ begin
  begin perform 1 from public.wa_contatos; perform t_ok(not exists (select 1 from public.wa_contatos), 'anônimo não lê contatos');
  exception when others then perform t_ok(true, 'anônimo não lê contatos'); end;
  begin perform public.wa_stats_central(); perform t_ok(false, 'anônimo não chama painel');
  exception when others then perform t_ok(true, 'anônimo não chama painel'); end;
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000f');
do $$ begin
  begin insert into public.wa_contatos(nome, telefone) values ('X', '73991110000'); perform t_ok(false, 'família não cria contato');
  exception when others then perform t_ok(true, 'família não cria contato'); end;
  begin perform public.wa_importar_contatos('[{"nome":"X","telefone":"73991110001"}]'); perform t_ok(false, 'família não importa');
  exception when others then perform t_ok(true, 'família não importa'); end;
  begin perform public.wa_proximo_lote(10); perform t_ok(false, 'família não acessa a fila de envio');
  exception when others then perform t_ok(true, 'família não acessa a fila de envio'); end;
  begin perform public.wa_webhook_mensagem('5573991234567', 'wamid.x', 'text', 'SAIR', null, null); perform t_ok(false, 'família não simula webhook');
  exception when others then perform t_ok(true, 'família não simula webhook'); end;
end $$;
reset role;

-- ---------------------------------------------------------------- equipe (editor): contatos, importação e consentimento
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ declare r jsonb; begin
  begin insert into public.wa_contatos(nome, telefone, consentimento) values ('Sem origem', '73991110002', 'autorizado'); perform t_ok(false, 'autorizado exige origem');
  exception when others then perform t_ok(true, 'autorizado exige origem'); end;
  insert into public.wa_contatos(nome, telefone, cidade, bairro, categoria, etiquetas, consentimento, consentimento_origem)
  values ('Maria Souza', '(73) 99123-4567', 'Jequié', 'Centro', 'Liderança', '{Evento 2026, LIDER}', 'autorizado', 'Formulário do evento');
  perform t_ok((select etiquetas from public.wa_contatos where telefone = '5573991234567') = '{"evento 2026",lider}', 'etiquetas normalizadas');
  perform t_ok((select count(*) from public.wa_consentimentos) = 1, 'histórico de consentimento gravado');
  begin insert into public.wa_contatos(nome, telefone) values ('Duplicada', '73 99123-4567'); perform t_ok(false, 'telefone duplicado é recusado');
  exception when unique_violation then perform t_ok(true, 'telefone duplicado é recusado'); end;

  r := public.wa_importar_contatos('[
    {"nome":"Ana","telefone":"73 98888-0001","cidade":"Jequié","bairro":"Joaquim Romão","categoria":"Evento","etiquetas":"evento, pais","consentimento":"sim"},
    {"nome":"Bia","telefone":"73 98888-0002","cidade":"jequie","consentimento":"não"},
    {"nome":"Caio","telefone":"71 98888-0003","cidade":"Salvador","consentimento":""},
    {"nome":"Ana de novo","telefone":"(73) 98888-0001"},
    {"nome":"Lixo","telefone":"12"},
    {"nome":"Maria repetida","telefone":"5573991234567"}
  ]', '{"origem":"Planilha evento","evidencia":"Lista de presença assinada"}');
  perform t_ok((r->>'inseridos')::int = 3 and (r->>'invalidos')::int = 1 and (r->>'ja_existentes_ou_repetidos')::int = 2, 'importação: 3 novos, 1 inválido, 2 repetidos ' || r::text);
  perform t_ok((select consentimento from public.wa_contatos where nome = 'Ana') = 'autorizado' and (select consentimento from public.wa_contatos where nome = 'Bia') = 'negado'
               and (select consentimento from public.wa_contatos where nome = 'Caio') = 'pendente', 'importação respeita coluna de consentimento');
  perform t_ok(cardinality(public.wa_ids_filtro('{"cidades":["JEQUIE"]}')) = 3, 'filtro por cidade ignora acento e maiúsculas');
  perform t_ok(cardinality(public.wa_ids_filtro('{"cidades":["Jequié"],"etiquetas":["evento"],"somente_elegiveis":true}')) = 1, 'filtro combinado: Jequié + evento + autorizados');
  perform t_ok(cardinality(public.wa_ids_filtro('{"busca":"98888"}')) = 3, 'busca por telefone');
  perform t_ok(cardinality(public.wa_ids_filtro('{"busca":"romao"}')) = 1, 'busca por bairro sem acento');
  r := public.wa_listar_contatos('{"cidades":["Jequié"]}', 2, 0, 'nome');
  perform t_ok((r->>'total')::int = 3 and jsonb_array_length(r->'linhas') = 2 and (r->>'elegiveis')::int = 2, 'listagem paginada com total e elegíveis');
end $$;
reset role;

-- grupos, grupos automáticos, duplicação, ações em massa
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ declare g uuid; g2 uuid; n int; r jsonb; begin
  insert into public.wa_grupos(nome) values ('Grupo 01 — Lideranças de Jequié') returning id into g;
  n := public.wa_acao_em_massa(null, '{"cidades":["Jequié"]}', jsonb_build_object('tipo', 'add_grupo', 'grupo_id', g));
  perform t_ok(n = 3, 'adiciona todos do filtro ao grupo com um clique');
  n := public.wa_acao_em_massa(null, '{"cidades":["Jequié"]}', jsonb_build_object('tipo', 'add_grupo', 'grupo_id', g));
  perform t_ok(n = 0, 'não duplica integrantes');
  n := public.wa_grupos_automaticos('cidade', null);
  perform t_ok(n = 2 and exists (select 1 from public.wa_grupos where nome = 'Contatos de Salvador'), 'grupos automáticos por cidade');
  perform t_ok((select count(*) from public.wa_grupo_membros m join public.wa_grupos x on x.id = m.grupo_id where x.nome ilike 'Contatos de Jequi%') = 3, 'grupo automático junta "Jequié" e "jequie"');
  g2 := public.wa_duplicar_grupo(g, 'Cópia lideranças');
  perform t_ok((select count(*) from public.wa_grupo_membros where grupo_id = g2) = 3, 'duplicar grupo copia integrantes');
  r := public.wa_contar_publico(jsonb_build_object('grupos', jsonb_build_array(g, g2), 'contatos', '[]'::jsonb));
  perform t_ok((r->>'selecionados')::int = 6 and (r->>'unicos')::int = 3 and (r->>'elegiveis')::int = 2, 'contagem: 6 selecionados, 3 únicos, 2 autorizados ' || r::text);
  n := public.wa_acao_em_massa(null, '{"busca":"Caio"}', '{"tipo":"add_etiqueta","valor":"Parceiro"}');
  perform t_ok((select 'parceiro' = any (etiquetas) from public.wa_contatos where nome = 'Caio'), 'etiqueta em massa');
  begin perform public.wa_acao_em_massa(null, '{"busca":"Caio"}', '{"tipo":"consentimento","valor":"autorizado"}'); perform t_ok(false, 'autorização em massa exige origem');
  exception when others then perform t_ok(true, 'autorização em massa exige origem'); end;
end $$;
reset role;

-- duplicados: mesmo número com e sem o 9 (gravado direto para simular dado antigo) e mescla
alter table public.wa_contatos disable trigger wa_contato_guarda;
insert into public.wa_contatos(nome, telefone, cidade, consentimento) values ('Maria S.', '557391234567', 'Jequié', 'revogado');
alter table public.wa_contatos enable trigger wa_contato_guarda;
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ declare r jsonb; a uuid; b uuid; begin
  r := public.wa_possiveis_duplicados();
  perform t_ok(exists (select 1 from jsonb_array_elements(r) x where x->>'motivo' like 'Mesmo número%'), 'detecta o mesmo número com e sem o 9');
  select id into a from public.wa_contatos where nome = 'Maria Souza'; select id into b from public.wa_contatos where nome = 'Maria S.';
  perform public.wa_mesclar_contatos(a, b);
  perform t_ok((select consentimento from public.wa_contatos where id = a) = 'revogado' and not exists (select 1 from public.wa_contatos where id = b), 'mescla mantém a situação mais restritiva (revogado)');
end $$;
reset role;
-- volta Maria para autorizada com nova evidência (reativação exige evidência)
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ begin
  begin update public.wa_contatos set consentimento = 'autorizado', consentimento_origem = 'x' where nome = 'Maria Souza'; perform t_ok(false, 'reativar descadastrado exige evidência');
  exception when others then perform t_ok(true, 'reativar descadastrado exige evidência'); end;
  update public.wa_contatos set consentimento = 'autorizado', consentimento_origem = 'Nova autorização', consentimento_evidencia = 'Assinou termo no evento de 03/12/2026' where nome = 'Maria Souza';
  perform t_ok((select consentimento from public.wa_contatos where nome = 'Maria Souza') = 'autorizado', 'reativação com evidência registrada');
end $$;
reset role;

-- ---------------------------------------------------------------- modelos: ninguém marca "aprovado" à mão
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ begin
  insert into public.wa_modelos(nome, nome_meta, corpo, variaveis, status_meta) values ('Convite', 'convite_evento', 'Olá {{1}}! Evento em {{2}}.', '{primeiro_nome,cidade}', 'aprovado');
  perform t_ok((select status_meta from public.wa_modelos where nome_meta = 'convite_evento') = 'rascunho', 'modelo novo sempre nasce rascunho');
  update public.wa_modelos set status_meta = 'aprovado' where nome_meta = 'convite_evento';
  perform t_ok((select status_meta from public.wa_modelos where nome_meta = 'convite_evento') = 'rascunho', 'equipe não aprova modelo manualmente');
end $$;
reset role;
-- sincronização vinda da Meta (servidor)
set role service_role;
select wa_sincronizar_modelos('[{"name":"convite_evento","language":"pt_BR","status":"APPROVED","category":"MARKETING","id":"123","components":[{"type":"BODY","text":"Olá {{1}}! Evento em {{2}}."}]},
  {"name":"aviso_geral","language":"pt_BR","status":"APPROVED","category":"UTILITY","id":"456","components":[{"type":"HEADER","format":"IMAGE"},{"type":"BODY","text":"Aviso para {{1}}"}]}]');
reset role;
select t_ok((select status_meta from wa_modelos where nome_meta = 'convite_evento') = 'aprovado', 'sincronização com a Meta aprova o modelo');
select t_ok((select cabecalho_tipo from wa_modelos where nome_meta = 'aviso_geral') = 'imagem', 'modelo aprovado na Meta é importado com cabeçalho');
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ begin
  begin update public.wa_modelos set corpo = 'Mudou' where nome_meta = 'convite_evento'; perform t_ok(false, 'texto aprovado não pode ser alterado');
  exception when others then perform t_ok(true, 'texto aprovado não pode ser alterado'); end;
end $$;
reset role;

-- ---------------------------------------------------------------- campanhas
select t_como('00000000-0000-0000-0000-00000000000e');
do $$ declare k uuid; g uuid; begin
  select id into g from public.wa_grupos where nome = 'Grupo 01 — Lideranças de Jequié';
  insert into public.wa_campanhas(nome, modelo_id, variaveis, selecao, status)
  values ('Convite Jequié', (select id from public.wa_modelos where nome_meta = 'convite_evento'), '{primeiro_nome,cidade}',
          jsonb_build_object('grupos', jsonb_build_array(g), 'contatos', jsonb_build_array((select id from public.wa_contatos where nome = 'Maria Souza')),
                             'filtros', '{"cidades":["Jequié"]}'::jsonb), 'concluida') returning id into k;
  perform t_ok((select status from public.wa_campanhas where id = k) = 'rascunho', 'campanha nova nasce rascunho');
  begin perform public.wa_confirmar_campanha(k, null); perform t_ok(false, 'editor não confirma disparo');
  exception when others then perform t_ok(true, 'editor não confirma disparo'); end;
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000b');
do $$ begin
  begin insert into public.wa_contatos(nome, telefone) values ('L', '73991119999'); perform t_ok(false, 'leitura não cria contato');
  exception when others then perform t_ok(true, 'leitura não cria contato'); end;
  perform t_ok((select count(*) from public.wa_contatos) > 0, 'leitura vê contatos');
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000d');
do $$ declare k uuid; r jsonb; begin
  select id into k from public.wa_campanhas where nome = 'Convite Jequié';
  begin perform public.wa_confirmar_campanha(k, null); perform t_ok(false, 'envio imediato exige conexão testada');
  exception when others then perform t_ok(sqlerrm like '%conexão oficial%', 'envio imediato exige conexão testada'); end;
  r := public.wa_confirmar_campanha(k, now() + interval '2 hours');
  perform t_ok(r->>'status' = 'agendada' and (r->>'destinatarios')::int = 2 and (r->>'bloqueados')::int = 1, 'agendamento: 2 autorizados únicos, 1 bloqueado ' || r::text);
  perform t_ok((select count(*) from public.wa_destinatarios where campanha_id = k) = 3, 'sem destinatário repetido (grupo + contato + filtro)');
  begin update public.wa_campanhas set nome = 'hack' where id = k; perform t_ok(false, 'campanha confirmada não é editável');
  exception when others then perform t_ok(true, 'campanha confirmada não é editável'); end;
  begin perform public.wa_reagendar_campanha(k, now() - interval '1 day'); perform t_ok(false, 'reagendar para o passado é recusado');
  exception when others then perform t_ok(true, 'reagendar para o passado é recusado'); end;
  perform public.wa_reagendar_campanha(k, now() + interval '1 day');
  perform t_ok((select agendada_para > now() + interval '20 hours' from public.wa_campanhas where id = k), 'reagendamento');
end $$;
reset role;

-- conexão testada (servidor) → fila
set role service_role; select wa_marcar_conexao(true, '{"display_phone_number":"+55 73 3300-2471","verified_name":"AMPARO","quality_rating":"GREEN"}'); reset role;
begin; select set_config('wa.interno', '1', true); update wa_campanhas set agendada_para = now() - interval '1 minute' where nome = 'Convite Jequié'; commit;  -- simula o horário chegando
-- Ana pede para sair ANTES do envio (bloqueio automático na hora do envio)
set role service_role;
select t_ok((wa_webhook_mensagem('5573988880001', 'wamid.in1', 'text', 'Sair!', null, 'Ana')->>'descadastro')::boolean, 'palavra SAIR é reconhecida (com pontuação)');
reset role;
select t_ok((select consentimento from wa_contatos where nome = 'Ana') = 'revogado', 'descadastro revoga o consentimento');
select t_ok(exists (select 1 from wa_supressao where telefone_hash = wa_hash('5573988880001')), 'descadastro entra na lista de supressão');
set role service_role;
do $$ declare l jsonb; x jsonb; begin
  l := public.wa_proximo_lote(10);
  perform t_ok(jsonb_array_length(l) = 1, 'lote só com quem continua autorizado: ' || jsonb_array_length(l));
  perform t_ok((select status from public.wa_destinatarios d join public.wa_contatos c on c.id = d.contato_id where c.nome = 'Ana') = 'bloqueado', 'quem saiu antes do envio fica bloqueado');
  x := l->0;
  perform t_ok(x->'modelo'->>'nome_meta' = 'convite_evento' and x->>'telefone' = '5573991234567', 'lote traz modelo e telefone');
  perform t_ok(jsonb_array_length(public.wa_proximo_lote(10)) = 0, 'item em processamento não é pego duas vezes');
  -- falha temporária → nova tentativa agendada
  perform public.wa_registrar_envio((x->>'id')::uuid, false, null, 503, '{}', '{"error":{"code":131016}}', 131016, 'Service unavailable');
  perform t_ok((select status = 'pendente' and proxima_tentativa_em > now() from public.wa_destinatarios where id = (x->>'id')::uuid), 'erro temporário agenda nova tentativa');
  update public.wa_destinatarios set proxima_tentativa_em = now() - interval '1 second' where id = (x->>'id')::uuid;
  l := public.wa_proximo_lote(10);
  perform public.wa_registrar_envio((l->0->>'id')::uuid, true, 'wamid.out1', 200, '{}', '{"messages":[{"id":"wamid.out1"}]}', null, null);
  perform t_ok((select status from public.wa_destinatarios where wamid = 'wamid.out1') = 'enviado', 'envio registrado com wamid');
  perform public.wa_webhook_status('wamid.out1', 'read', now(), null, null, 0.0625, 'marketing');
  perform public.wa_webhook_status('wamid.out1', 'delivered', now(), null, null, null, null);
  perform t_ok((select status = 'lido' and entregue_em is not null and custo = 0.0625 from public.wa_destinatarios where wamid = 'wamid.out1'), 'status não regride (lido > entregue) e custo é registrado');
  perform public.wa_webhook_mensagem('5573991234567', 'wamid.in2', 'text', 'Vou sim!', 'wamid.out1', 'Maria');
  perform t_ok((select status from public.wa_destinatarios where wamid = 'wamid.out1') = 'respondido', 'resposta marca respondido');
  perform t_ok((public.wa_webhook_mensagem('5573991234567', 'wamid.in2', 'text', 'Vou sim!', 'wamid.out1', 'Maria')->>'duplicada')::boolean, 'webhook repetido é ignorado');
  perform t_ok(public.wa_finalizar_campanhas() = 1, 'campanha concluída quando a fila esvazia');
  perform t_ok((select custo_efetivo from public.wa_campanhas where nome = 'Convite Jequié') = 0.0625, 'custo efetivo somado');
end $$;
reset role;

-- erro definitivo, 131050 (não quer marketing), envio interrompido, reenvio só do que é apropriado
select t_como('00000000-0000-0000-0000-00000000000e');
insert into wa_contatos(nome, telefone, cidade, consentimento, consentimento_origem) values ('Davi', '73 97777-0001', 'Jequié', 'autorizado', 'Cadastro no app'), ('Eva', '73 97777-0002', 'Jequié', 'autorizado', 'Cadastro no app'), ('Fábio', '73 97777-0003', 'Jequié', 'autorizado', 'Cadastro no app');
insert into wa_campanhas(nome, modelo_id, selecao) values ('Lote 2', (select id from wa_modelos where nome_meta = 'convite_evento'), '{"contatos":[],"grupos":[],"filtros":{"busca":"97777"}}');
reset role;
select t_como('00000000-0000-0000-0000-00000000000a');
select t_ok((wa_confirmar_campanha((select id from wa_campanhas where nome = 'Lote 2'), null)->>'status') = 'na_fila', 'admin confirma envio imediato (conectado)');
reset role;
set role service_role;
do $$ declare l jsonb; begin
  l := public.wa_proximo_lote(10);
  perform public.wa_registrar_envio((l->0->>'id')::uuid, false, null, 400, '{}', '{}', 131050, 'User opted out of marketing');
  perform public.wa_registrar_envio((l->1->>'id')::uuid, false, null, 400, '{}', '{}', 131026, 'Message undeliverable');
  update public.wa_destinatarios set atualizado_em = now() - interval '11 minutes' where id = (l->2->>'id')::uuid;
  perform public.wa_proximo_lote(10);
  perform t_ok((select erro_codigo from public.wa_destinatarios where id = (l->2->>'id')::uuid) = -1, 'envio interrompido vira falha "estado incerto"');
  perform t_ok((select c.consentimento from public.wa_destinatarios d join public.wa_contatos c on c.id = d.contato_id where d.id = (l->0->>'id')::uuid) = 'revogado', 'erro 131050 revoga o consentimento');
  perform public.wa_finalizar_campanhas();
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000d');
select t_ok(wa_reenviar_falhas((select id from wa_campanhas where nome = 'Lote 2')) = 0, 'reenvio ignora falhas definitivas, opt-out e estado incerto');
reset role;

-- cancelar com pendentes; texto livre fora da janela de 24 h
select t_como('00000000-0000-0000-0000-00000000000e');
insert into wa_campanhas(nome, tipo, texto, selecao) values ('Texto livre', 'texto', 'Oi {nome}', '{"contatos":[],"grupos":[],"filtros":{"busca":"97777"}}');
insert into wa_campanhas(nome, modelo_id, selecao) values ('Para cancelar', (select id from wa_modelos where nome_meta = 'convite_evento'), '{"contatos":[],"grupos":[],"filtros":{"cidades":["Jequié"]}}');
reset role;
select t_como('00000000-0000-0000-0000-00000000000d');
select wa_confirmar_campanha((select id from wa_campanhas where nome = 'Texto livre'), null);
select wa_confirmar_campanha((select id from wa_campanhas where nome = 'Para cancelar'), now() + interval '3 hours');
select wa_cancelar_campanha((select id from wa_campanhas where nome = 'Para cancelar'));
select t_ok((select status from wa_campanhas where nome = 'Para cancelar') = 'cancelada' and not exists (select 1 from wa_destinatarios d join wa_campanhas k on k.id = d.campanha_id where k.nome = 'Para cancelar' and d.status = 'pendente'), 'cancelar campanha agendada');
reset role;
set role service_role;
select t_ok(jsonb_array_length(wa_proximo_lote(10)) = 0, 'texto livre não vai para quem não escreveu nas últimas 24 h');
reset role;
select t_ok((select count(*) from wa_destinatarios d join wa_campanhas k on k.id = d.campanha_id where k.nome = 'Texto livre' and d.motivo like 'Fora da janela%') = 2, 'motivo da janela de 24 h registrado');

-- exclusão de contato (LGPD) anonimiza o histórico; painel e relatório
select t_como('00000000-0000-0000-0000-00000000000e');
select wa_acao_em_massa(array[(select id from wa_contatos where nome = 'Davi')], null, '{"tipo":"excluir"}');
select t_ok(exists (select 1 from wa_destinatarios where nome = '(contato excluído)' and telefone is null), 'exclusão do contato anonimiza o histórico');
select t_ok((wa_stats_central()->>'contatos')::int > 0 and (wa_stats_central()->'mensagens'->>'lidas')::int = 1, 'painel central');
select t_ok(jsonb_array_length(wa_relatorio_campanhas(null, null)) = 4, 'relatório por campanha');
select t_ok((select count(*) from wa_auditoria) >= 8, 'auditoria registrada');
do $$ begin
  begin insert into public.wa_auditoria(acao) values ('falso'); perform t_ok(false, 'ninguém escreve direto na auditoria');
  exception when others then perform t_ok(true, 'ninguém escreve direto na auditoria'); end;
  begin update public.wa_config set phone_number_id = '123456'; perform t_ok(not exists (select 1 from public.wa_config where phone_number_id = '123456'), 'só admin altera a configuração');
  exception when others then perform t_ok(true, 'só admin altera a configuração'); end;
end $$;
reset role;
select t_como('00000000-0000-0000-0000-00000000000a');
update wa_config set phone_number_id = '1234567';
select t_ok((select conectado_em is null from wa_config), 'trocar o número exige novo teste de conexão');
reset role;

select format('%s de %s OK', count(*) filter (where ok), count(*)) as resultado from t_res;
select n, teste from t_res where not ok;

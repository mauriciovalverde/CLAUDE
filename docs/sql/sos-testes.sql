-- Testes do módulo SOS – Invasão de Terra (fluxo completo + segurança).
-- Cria usuários fictícios, troca de papel/JWT simulado e termina com raise exception 'RESULTADO ...': isso DESFAZ TUDO
-- e devolve o relatório na mensagem. Pode rodar no banco real (nada fica gravado) ou no Postgres local (tests/sos/run-sql.sh).
do $$
declare
  ok int := 0; falhas text := ''; rel text := '';
  sup uuid := gen_random_uuid(); adm uuid := gen_random_uuid(); adm2 uuid := gen_random_uuid();
  a uuid := gen_random_uuid();      -- Usuário A (aciona o SOS)
  u_in uuid := gen_random_uuid();   -- dentro do raio, Android com permissão
  u_ios uuid := gen_random_uuid();  -- dentro do raio, iPhone com permissão
  u_out uuid := gen_random_uuid();  -- fora do raio (~12 km)
  u_old uuid := gen_random_uuid();  -- dentro do raio, mas localização de 3 dias atrás
  u_np uuid := gen_random_uuid();   -- dentro do raio, notificação NEGADA
  u_reg uuid := gen_random_uuid();  -- longe, mas escolheu a região como interesse
  u_inv uuid := gen_random_uuid();  -- dentro do raio, token que o FCM vai recusar
  u_off uuid := gen_random_uuid();  -- dentro do raio, desligou os alertas
  lat0 double precision := -12.9714; lng0 double precision := -38.5014;  -- ponto da ocorrência
  r jsonb; inc uuid; inc2 uuid; alerta uuid; cod text; x int; t text; d record; dev_inv uuid; v boolean;

begin
  -- ---------- preparação (como superusuário)
  insert into auth.users(id, email) values (sup,'super@t.br'),(adm,'adm@t.br'),(adm2,'adm2@t.br'),(a,'a@t.br'),(u_in,'in@t.br'),(u_ios,'ios@t.br'),
    (u_out,'out@t.br'),(u_old,'old@t.br'),(u_np,'np@t.br'),(u_reg,'reg@t.br'),(u_inv,'inv@t.br'),(u_off,'off@t.br');
  insert into public.perfis(id, nome_chamada, email, telefone) values (sup,'Super','super@t.br',null),(adm,'Ana Adm','adm@t.br',null),(adm2,'Beto Adm','adm2@t.br',null),
    (a,'Maria Denunciante','a@t.br','71999998888'),(u_in,'In','in@t.br',null),(u_out,'Out','out@t.br',null);
  insert into public.user_roles(user_id, role) values (sup, 'admin');
  insert into public.sos_operadores(user_id, nivel, pode_ver_denunciante) values (adm, 'admin', true), (adm2, 'admin', false);
  insert into public.user_locations(user_id, latitude, longitude, accuracy, captured_at) values
    (a, lat0, lng0, 8, now()), (u_in, lat0 + 0.02, lng0, 10, now()), (u_ios, lat0, lng0 + 0.03, 15, now() - interval '2 hours'),
    (u_out, lat0 + 0.11, lng0, 10, now()), (u_old, lat0 + 0.01, lng0, 10, now() - interval '3 days'), (u_np, lat0 + 0.005, lng0, 10, now()),
    (u_reg, lat0 + 0.5, lng0, 10, now()), (u_inv, lat0 - 0.01, lng0, 10, now()), (u_off, lat0, lng0 + 0.01, 10, now());
  insert into public.user_devices(user_id, platform, push_token, notification_permission, active) values
    (u_in, 'android', 'fcm-token-in-0000000000000000000000', 'granted', true), (u_ios, 'ios', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'granted', true),
    (u_out, 'android', 'fcm-token-out-000000000000000000000', 'granted', true), (u_old, 'android', 'fcm-token-old-000000000000000000000', 'granted', true),
    (u_np, 'android', null, 'denied', false), (u_reg, 'android', 'fcm-token-reg-000000000000000000000', 'granted', true),
    (u_inv, 'android', 'fcm-token-INVALIDO-0000000000000000', 'granted', true), (u_off, 'android', 'fcm-token-off-000000000000000000000', 'granted', true),
    (adm, 'android', 'fcm-token-adm-000000000000000000000', 'granted', true);
  select id into dev_inv from public.user_devices where user_id = u_inv;
  insert into public.user_alert_regions(user_id, label, latitude, longitude, radius_m) values (u_reg, 'Comunidade do Rio', lat0 + 0.01, lng0, 2000);
  insert into public.user_alert_prefs(user_id, push_enabled) values (u_off, false);

  -- ================================================================ 1. Usuário A aciona o SOS
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claims', '{"aal":"aal1"}', true); execute 'set local role authenticated';
  r := public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0001', 'description', 'Grupo cercando o terreno vizinho', 'latitude', lat0, 'longitude', lng0,
        'location_accuracy', 8, 'approximate_address', 'Perto da escola municipal', 'people_count', 15, 'weapons_reported', 'nao_sei', 'injured_people', 'nao',
        'immediate_life_risk', false, 'connection_status', '4g'));
  inc := (r ->> 'id')::uuid;
  if r ->> 'status' = 'PENDENTE_DE_VERIFICACAO' then ok := ok + 1; else falhas := falhas || ' [1 status inicial]'; end if;
  r := public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0001', 'description', 'repetido'));
  if (r ->> 'id')::uuid = inc and (r ->> 'ja_existia')::boolean then ok := ok + 1; else falhas := falhas || ' [2 toque duplo duplicou]'; end if;
  begin perform 1 from public.sos_incidents; select count(*) into x from public.sos_incidents; if x = 0 then ok := ok + 1; else falhas := falhas || ' [3 denunciante lê a tabela]'; end if;
  exception when others then ok := ok + 1; end;
  select count(*) into x from public.sos_minhas_ocorrencias(); if x = 1 then ok := ok + 1; else falhas := falhas || ' [4 minhas ocorrências]'; end if;
  begin perform public.sos_admin_listar('abertas'); falhas := falhas || ' [5 usuário abriu a Central]'; exception when others then ok := ok + 1; end;
  -- antispam: 2 envios a mais sem risco passam (limite 3 em 10 min), o 4º é barrado; com risco à vida nunca é barrado
  perform public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0002'));
  perform public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0003'));
  begin perform public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0004')); falhas := falhas || ' [6 antispam não barrou]'; exception when others then ok := ok + 1; end;
  begin r := public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-sos-0005', 'immediate_life_risk', true)); inc2 := (r ->> 'id')::uuid;
        if (select count(*) from public.sos_minhas_ocorrencias() m where m.id = inc2 and m.immediate_life_risk) = 1 then ok := ok + 1; else falhas := falhas || ' [7 risco à vida]'; end if;
  exception when others then falhas := falhas || ' [7 risco à vida foi bloqueado: ' || sqlerrm || ']'; end;
  -- aparelho e localização do próprio usuário
  perform public.sos_registrar_dispositivo('android', 'fcm-token-A-00000000000000000000000', 'granted', '1.0', '14');
  perform public.sos_atualizar_localizacao(lat0, lng0, 8, 'granted');
  r := public.sos_minha_aptidao(); if jsonb_array_length(r -> 'aparelhos') = 1 and (r -> 'localizacao' ->> 'recente')::boolean then ok := ok + 1; else falhas := falhas || ' [8 aptidão]'; end if;
  execute 'reset role';

  -- ================================================================ 2. Administrador recebe o alerta
  if (select count(*) from public.notificacoes where user_id in (adm, adm2, sup) and categoria = 'sos') >= 3 then ok := ok + 1; else falhas := falhas || ' [9 aviso aos administradores]'; end if;
  select count(*) into x from public.sos_srv_admins_para_avisar(inc, a);
  if x = 1 then ok := ok + 1; else falhas := falhas || ' [10 push aos administradores: ' || x || ']'; end if;
  select count(*) into x from public.sos_srv_admins_para_avisar(inc, a);
  if x = 0 then ok := ok + 1; else falhas := falhas || ' [11 admins avisados 2x]'; end if;
  select count(*) into x from public.sos_srv_admins_para_avisar(inc, u_in);   -- outro usuário não dispara push em nome do denunciante
  if x = 0 then ok := ok + 1; else falhas := falhas || ' [12 terceiro disparou aviso]'; end if;

  -- ================================================================ 3. Administrador visualiza a localização
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  select count(*) into x from public.sos_admin_listar('abertas') l where l.id = inc and l.latitude = lat0 and l.rotulo = 'Possível invasão de terra' and l.codigo like 'SOS-%';
  if x = 1 then ok := ok + 1; else falhas := falhas || ' [13 central lista com localização]'; end if;
  r := public.sos_admin_detalhe(inc);
  if (select count(*) from public.sos_incident_views where incident_id = inc and viewer_id = adm) = 1 then ok := ok + 1; else falhas := falhas || ' [14 registro de visualização]'; end if;
  r := public.sos_admin_denunciante(inc, 'Ligar para confirmar os fatos');
  if r ->> 'telefone' = '71999998888' then ok := ok + 1; else falhas := falhas || ' [15 telefone decifrado p/ autorizado]'; end if;
  if (select reporter_contact_enc is not null and position('71999998888' in encode(reporter_contact_enc, 'escape')) = 0 from public.sos_incidents where id = inc) then ok := ok + 1; else falhas := falhas || ' [16 telefone sem criptografia]'; end if;
  begin perform public.sos_admin_acao(inc, 'confirmar', ''); falhas := falhas || ' [17 ação sem justificativa]'; exception when others then ok := ok + 1; end;
  begin perform public.sos_preparar_alerta(inc, 5000, 'Bairro Alto', null, 'Mensagem de alerta teste', null, 'critical', array['app'], 'alerta-chave-000'); falhas := falhas || ' [18 alerta antes de confirmar]'; exception when others then ok := ok + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm2::text, true); execute 'set local role authenticated';
  begin perform public.sos_admin_denunciante(inc, 'curiosidade'); falhas := falhas || ' [19 admin sem autorização viu denunciante]'; exception when others then ok := ok + 1; end;
  execute 'reset role';

  -- ================================================================ 4. Confirma a ocorrência · 5. raio de 5 km · 6/7. calcula e mostra a estimativa
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  t := public.sos_admin_acao(inc, 'confirmar', 'Confirmado por foto e ligação', '{"region_label":"Bairro Alto"}');
  if t = 'CONFIRMADA' then ok := ok + 1; else falhas := falhas || ' [20 confirmar]'; end if;
  select count(*) into x from public.sos_admin_listar('abertas') l where l.id = inc and l.rotulo = 'Ocorrência confirmada pela administração do sistema';
  if x = 1 then ok := ok + 1; else falhas := falhas || ' [21 rótulo após confirmação]'; end if;
  r := public.sos_estimar_alcance(lat0, lng0, 5000);
  -- dentro: A, u_in, u_ios, u_np, u_inv  + região: u_reg  (fora: u_out; antiga: u_old; desligou: u_off)
  if (r ->> 'usuarios')::int = 6 and (r ->> 'com_push')::int = 5 and (r ->> 'sem_push')::int = 1 and (r ->> 'por_regiao_interesse')::int = 1 then ok := ok + 1;
  else falhas := falhas || ' [22 estimativa ' || r::text || ']'; end if;
  r := public.sos_preparar_alerta(inc, 5000, 'Bairro Alto', 'ALERTA DE SEGURANÇA', 'Foi confirmada uma ocorrência de possível invasão de terra na região de Bairro Alto.',
        array['Não se aproxime do local.'], 'critical', array['app','cell_broadcast','sms'], 'alerta-chave-001');
  alerta := (r ->> 'id')::uuid; cod := r ->> 'codigo';
  if length(cod) = 6 and (r -> 'estimativa' ->> 'usuarios')::int = 6 then ok := ok + 1; else falhas := falhas || ' [23 preparar]'; end if;
  if r -> 'canais_notas' ->> 'cell_broadcast' = 'Cell Broadcast não configurado. O alerta será enviado somente aos usuários cadastrados no aplicativo.' then ok := ok + 1; else falhas := falhas || ' [24 cell broadcast honesto]'; end if;
  begin perform public.sos_preparar_alerta(inc, 5000, 'Bairro Alto', null, 'Mensagem de alerta duplicada', null, 'critical', array['app'], 'alerta-chave-002'); falhas := falhas || ' [25 segundo alerta]'; exception when others then ok := ok + 1; end;
  begin perform public.sos_confirmar_alerta(alerta, '000000'); if cod = '000000' then ok := ok + 1; else falhas := falhas || ' [26 código errado aceito]'; end if; exception when others then ok := ok + 1; end;
  if (select count(*) from public.alert_deliveries where alert_id = alerta) = 0 then ok := ok + 1; else falhas := falhas || ' [27 entregas antes da confirmação]'; end if;

  -- ================================================================ 8. Confirma o disparo
  r := public.sos_confirmar_alerta(alerta, cod);
  if r ->> 'status' = 'ENVIANDO' and (r ->> 'entregas_push')::int = 5 and (r ->> 'sem_push')::int = 1 then ok := ok + 1; else falhas := falhas || ' [28 confirmar disparo ' || r::text || ']'; end if;
  r := public.sos_confirmar_alerta(alerta, cod);
  if (r ->> 'ja_confirmado')::boolean and (select count(*) from public.alert_deliveries where alert_id = alerta) = 6 then ok := ok + 1; else falhas := falhas || ' [29 disparo duplicado]'; end if;
  execute 'reset role';

  -- ================================================================ 9/10. Dentro do raio recebe, fora não
  if exists (select 1 from public.alert_deliveries where alert_id = alerta and user_id = u_in and delivery_status = 'pendente')
     and exists (select 1 from public.alert_deliveries where alert_id = alerta and user_id = u_ios)
     and exists (select 1 from public.alert_deliveries where alert_id = alerta and user_id = u_reg) then ok := ok + 1; else falhas := falhas || ' [30 dentro do raio sem entrega]'; end if;
  if not exists (select 1 from public.alert_deliveries where alert_id = alerta and user_id in (u_out, u_old, u_off)) then ok := ok + 1; else falhas := falhas || ' [31 fora do raio recebeu]'; end if;
  if exists (select 1 from public.alert_deliveries where alert_id = alerta and user_id = u_np and delivery_status = 'sem_push' and device_id is null) then ok := ok + 1; else falhas := falhas || ' [32 sem permissão]'; end if;
  if (select count(*) from public.notificacoes where categoria = 'alerta_regional' and link = '/alerta-regional/' || alerta) = 6
     and not exists (select 1 from public.notificacoes where categoria = 'alerta_regional' and user_id = u_out) then ok := ok + 1; else falhas := falhas || ' [33 sino]'; end if;
  if not exists (select 1 from public.notificacoes where categoria = 'alerta_regional' and (mensagem ilike '%Maria%' or mensagem ilike '%7199999%')) then ok := ok + 1; else falhas := falhas || ' [34 vazou denunciante]'; end if;

  -- Simulação do servidor de push (o que a Edge Function faz), como service_role
  execute 'set local role service_role';
  for d in select * from public.sos_srv_pendentes(alerta) loop
    if d.token like '%INVALIDO%' then perform public.sos_srv_resultado(d.delivery_id, 'falhou', '404 UNREGISTERED', null, true);
    else perform public.sos_srv_resultado(d.delivery_id, 'enviado', null, 'projects/x/messages/1', false); end if;
  end loop;
  perform public.sos_srv_finalizar(alerta);
  execute 'reset role';
  if (select status from public.regional_alerts where id = alerta) = 'ENVIADO' then ok := ok + 1; else falhas := falhas || ' [35 alerta finalizado]'; end if;
  if (select active = false and invalidated_at is not null from public.user_devices where id = dev_inv) then ok := ok + 1; else falhas := falhas || ' [36 token inválido removido]'; end if;
  begin execute 'set local role authenticated'; perform public.sos_srv_pendentes(alerta); execute 'reset role'; falhas := falhas || ' [37 usuário chamou função do servidor]';
  exception when others then execute 'reset role'; ok := ok + 1; end;

  -- ================================================================ 11. Entrega, abertura e auditoria
  perform set_config('request.jwt.claim.sub', u_in::text, true); execute 'set local role authenticated';
  r := public.sos_alerta_publico(alerta);
  if r ->> 'region_label' = 'Bairro Alto' and r::text not ilike '%Maria%' and r::text not like '%-12.9714%' then ok := ok + 1; else falhas := falhas || ' [38 tela do alerta]'; end if;
  perform public.sos_marcar_entrega(alerta, 'entregue');
  perform public.sos_marcar_entrega(alerta, 'aberto');
  perform public.sos_marcar_entrega(alerta, 'seguro');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', u_out::text, true); execute 'set local role authenticated';
  if public.sos_alerta_publico(alerta) is null then ok := ok + 1; else falhas := falhas || ' [39 fora do raio abriu o alerta]'; end if;
  perform public.sos_marcar_entrega(alerta, 'aberto');   -- não tem entrega: não muda nada
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  r := public.sos_alerta_resumo(alerta);
  if (r ->> 'usuarios')::int = 6 and (r ->> 'enviado')::int = 4 and (r ->> 'entregue')::int = 1 and (r ->> 'aberto')::int = 1 and (r ->> 'falhou')::int = 1 and (r ->> 'sem_push')::int = 1 and (r ->> 'seguros')::int = 1
  then ok := ok + 1; else falhas := falhas || ' [40 resumo ' || r::text || ']'; end if;
  r := public.sos_admin_diagnostico();
  if (r ->> 'tokens_invalidos')::int >= 1 and (r -> 'lista_tokens_invalidos')::text like '%404 UNREGISTERED%' and (r ->> 'sem_permissao')::int >= 1 and (r ->> 'sem_localizacao_recente')::int >= 1 then ok := ok + 1; else falhas := falhas || ' [41 diagnóstico ' || r::text || ']'; end if;
  perform public.sos_cancelar_alerta(alerta, 'Situação controlada pela polícia');
  if (select status from public.regional_alerts where id = alerta) = 'CANCELADO' then ok := ok + 1; else falhas := falhas || ' [42 cancelar]'; end if;
  begin perform 1 from public.audit_logs; select count(*) into x from public.audit_logs; if x = 0 then ok := ok + 1; else falhas := falhas || ' [43 admin comum lê auditoria]'; end if; exception when others then ok := ok + 1; end;
  begin perform public.sos_super_config('modo', '"real"'); falhas := falhas || ' [44 admin comum mudou o modo]'; exception when others then ok := ok + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', sup::text, true); execute 'set local role authenticated';
  select count(*) into x from public.audit_logs where entity_id in (inc::text, alerta::text);
  if x >= 8 then ok := ok + 1; else falhas := falhas || ' [45 auditoria só ' || x || ']'; end if;
  if exists (select 1 from public.audit_logs where action = 'dados_denunciante_acessados' and actor_id = adm) then ok := ok + 1; else falhas := falhas || ' [46 acesso ao denunciante auditado]'; end if;
  begin perform public.sos_super_config('cell_broadcast', '{"habilitado": true}'); falhas := falhas || ' [47 cell broadcast sem autorização]'; exception when others then ok := ok + 1; end;
  perform public.sos_super_definir_operador('adm2@t.br', 'admin', false, false);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm2::text, true); execute 'set local role authenticated';
  begin perform public.sos_admin_listar('abertas'); falhas := falhas || ' [48 admin desativado entrou]'; exception when others then ok := ok + 1; end;
  execute 'reset role';
  -- Visitante sem login
  perform set_config('request.jwt.claim.sub', '', true); execute 'set local role anon';
  begin perform public.sos_criar_incidente(jsonb_build_object('idempotency_key', 'chave-anon-01')); falhas := falhas || ' [49 visitante acionou]'; exception when others then ok := ok + 1; end;
  execute 'reset role';
  -- Modo de teste separado do real
  if (select mode from public.regional_alerts where id = alerta) = 'teste' then ok := ok + 1; else falhas := falhas || ' [50 modo teste]'; end if;

  raise exception 'RESULTADO SOS: % de 50 OK%', ok, case when falhas = '' then '' else ' · FALHAS:' || falhas end;
end $$;

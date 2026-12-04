-- Dados de demonstração do SOS – Invasão de Terra (ambiente de DEMONSTRAÇÃO / Postgres local).
-- NÃO rode no banco de produção: cria contas fictícias diretamente em auth.users.
-- Tokens de push começam com "demo-" e o modo fica "teste": nada é enviado ao FCM/APNs (a Edge Function marca "teste_simulado").
do $$
declare
  c_lat double precision := -12.2664; c_lng double precision := -38.9663;   -- Feira de Santana (BA), longe dos testes automáticos
  i int; uid uuid; sup uuid := '00000000-0000-4000-a000-000000000001'; adm uuid := '00000000-0000-4000-a000-000000000002'; rep uuid := '00000000-0000-4000-a000-000000000003';
begin
  if exists (select 1 from public.sos_config where chave = 'modo' and valor #>> '{}' = 'real') then
    raise exception 'O modo SOS está como REAL. Dados de demonstração só no modo teste.';
  end if;
  insert into auth.users(id, email) values (sup, 'demo-super@amparo.test'), (adm, 'demo-admin@amparo.test'), (rep, 'demo-denunciante@amparo.test') on conflict do nothing;
  insert into public.perfis(id, nome_chamada, email, telefone) values (sup, 'Demo Super', 'demo-super@amparo.test', null),
    (adm, 'Demo Administradora', 'demo-admin@amparo.test', null), (rep, 'Demo Denunciante', 'demo-denunciante@amparo.test', '75900000000') on conflict do nothing;
  insert into public.user_roles(user_id, role) select sup, 'admin' where not exists (select 1 from public.user_roles where user_id = sup);
  insert into public.sos_operadores(user_id, nivel, pode_ver_denunciante) values (adm, 'admin', true) on conflict do nothing;
  -- 24 usuários: 0–11 a até ~4 km, 12–17 entre 6 e 9 km, 18–19 com localização antiga, 20–21 sem permissão, 22 com token inválido, 23 iPhone
  for i in 0..23 loop
    uid := ('00000000-0000-4000-b000-' || lpad(i::text, 12, '0'))::uuid;
    insert into auth.users(id, email) values (uid, 'demo-' || i || '@amparo.test') on conflict do nothing;
    insert into public.user_locations(user_id, latitude, longitude, accuracy, captured_at)
    values (uid, c_lat + case when i < 12 then (i - 6) * 0.006 when i < 18 then 0.055 + (i - 12) * 0.005 else 0.01 end, c_lng + (i % 3) * 0.004, 12,
            case when i in (18, 19) then now() - interval '4 days' else now() - (i || ' minutes')::interval end)
    on conflict (user_id) do nothing;
    if not exists (select 1 from public.user_devices where user_id = uid) then
      insert into public.user_devices(user_id, platform, push_token, notification_permission, active, invalidated_at, invalid_reason)
      values (uid, case when i = 23 then 'ios' else 'android' end,
              case when i in (20, 21) then null else 'demo-token-' || i || '-' || md5(uid::text) end,
              case when i in (20, 21) then 'denied' else 'granted' end,
              i not in (20, 21, 22), case when i = 22 then now() - interval '1 day' end, case when i = 22 then '404 UNREGISTERED (demonstração)' end);
    end if;
  end loop;
  if not exists (select 1 from public.sos_incidents where reporter_id = rep) then
    insert into public.sos_incidents(reporter_id, description, latitude, longitude, location_accuracy, approximate_address, people_count, immediate_life_risk,
        weapons_reported, injured_people, priority, mode, idempotency_key, reporter_contact_enc)
    values (rep, 'DEMONSTRAÇÃO: cerca derrubada e barracas montadas no terreno ao lado da estrada.', c_lat, c_lng, 9, 'Zona rural, próximo à BA-052', 20, false,
        'nao_sei', 'nao', 'alta', 'teste', 'demo-incidente-0001', public._sos_cifrar('75900000000'));
  end if;
end $$;

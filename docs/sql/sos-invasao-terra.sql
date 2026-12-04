-- AMPARO · Módulo "SOS – INVASÃO DE TERRA"
-- Usuário aciona SOS → administração verifica → confirma → alerta geolocalizado por push nativo (FCM/APNs) aos usuários
-- dentro do raio. A seleção dos destinatários é feita AQUI, no servidor (Haversine com pré-filtro por caixa; o projeto não usa PostGIS).
-- Reaproveita: auth.users, perfis, user_roles/has_role, notificacoes (sino), configuracoes e admin_seguro().
-- Idempotente: pode rodar de novo sem perder dados.
set check_function_bodies = off;

-- ===================================================================== 0. Perfis do módulo
-- Superadministrador = papel 'admin' do AMPARO ou nível 'superadmin' aqui. Administrador SOS = nível 'admin' aqui.
create table if not exists public.sos_operadores (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nivel text not null check (nivel in ('admin','superadmin')),
  pode_ver_denunciante boolean not null default false,   -- dados do denunciante só para quem tem esta autorização
  ativo boolean not null default true,
  criado_por uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.sos_operadores enable row level security;

create or replace function public._sos_nivel(_uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when _uid is null then null
    when public.has_role(_uid, 'admin') or exists (select 1 from public.sos_operadores o where o.user_id = _uid and o.ativo and o.nivel = 'superadmin') then 'superadmin'
    when exists (select 1 from public.sos_operadores o where o.user_id = _uid and o.ativo and o.nivel = 'admin') then 'admin'
    else 'usuario' end
$$;
-- Quem cadastrou verificação em duas etapas precisa estar com a sessão aal2 para operar a Central SOS.
create or replace function public._sos_aal_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
create or replace function public.sos_is_admin() returns boolean
language sql stable security definer set search_path = public as $$ select public._sos_nivel(auth.uid()) in ('admin','superadmin') and public._sos_aal_ok() $$;
create or replace function public.sos_is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$ select public._sos_nivel(auth.uid()) = 'superadmin' and public._sos_aal_ok() $$;
create or replace function public._sos_ve_denunciante() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sos_is_superadmin() or exists (select 1 from public.sos_operadores o where o.user_id = auth.uid() and o.ativo and o.pode_ver_denunciante)
$$;
create or replace function public.sos_meu_nivel() returns text
language sql stable security definer set search_path = public as $$ select public._sos_nivel(auth.uid()) $$;

drop policy if exists "sos operadores: super vê" on public.sos_operadores;
create policy "sos operadores: super vê" on public.sos_operadores for select using (public.sos_is_superadmin() or user_id = auth.uid());

-- ===================================================================== 1. Configuração, segredo e auditoria
create table if not exists public.sos_config (
  chave text primary key,
  valor jsonb not null,
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz not null default now()
);
alter table public.sos_config enable row level security;
drop policy if exists "sos config: operadores leem" on public.sos_config;
create policy "sos config: operadores leem" on public.sos_config for select using (public.sos_is_admin());
insert into public.sos_config(chave, valor) values
  ('modo', '"teste"'),                                  -- 'teste' = nada sai para FCM/APNs (ambiente de demonstração) · 'real'
  ('localizacao_max_horas', '24'),                      -- localização mais antiga que isso não conta para o raio
  ('limite_sos_10min', '3'), ('limite_sos_dia', '10'),  -- antispam (ignorado quando há risco imediato à vida)
  ('push_android', '{"habilitado": true}'),
  ('push_ios', '{"habilitado": true, "critical_alerts_autorizado": false}'),
  ('sms', '{"habilitado": false, "provedor": null}'),
  ('whatsapp', '{"habilitado": false, "provedor": null}'),
  ('cell_broadcast', '{"habilitado": false, "autorizacao_institucional": null, "credenciais_cadastradas": false}'),
  ('retencao_dias', '{"rejeitadas": 180, "ocorrencias": 730, "localizacoes": 30, "entregas": 365}')
on conflict (chave) do nothing;
create or replace function public._sos_cfg(_k text) returns jsonb
language sql stable security definer set search_path = public as $$ select valor from public.sos_config where chave = _k $$;
create or replace function public._sos_modo() returns text
language sql stable security definer set search_path = public as $$ select coalesce(public._sos_cfg('modo') #>> '{}', 'teste') $$;

-- Chave de criptografia dos dados sensíveis (telefone do denunciante). Sem política: ninguém lê pela API.
create table if not exists public.sos_segredos (chave text primary key, valor text not null);
alter table public.sos_segredos enable row level security;
insert into public.sos_segredos(chave, valor) values ('cripto', encode(extensions.gen_random_bytes(32), 'hex')) on conflict (chave) do nothing;
create or replace function public._sos_cifrar(_t text) returns bytea
language sql volatile security definer set search_path = public, extensions as $$
  select case when _t is null or _t = '' then null else extensions.pgp_sym_encrypt(_t, (select valor from public.sos_segredos where chave = 'cripto')) end
$$;
create or replace function public._sos_decifrar(_b bytea) returns text
language sql stable security definer set search_path = public, extensions as $$
  select case when _b is null then null else extensions.pgp_sym_decrypt(_b, (select valor from public.sos_segredos where chave = 'cripto')) end
$$;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (length(action) <= 60),
  entity_type text not null check (length(entity_type) <= 40),
  entity_id text,
  previous_value jsonb,
  new_value jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_entidade on public.audit_logs (entity_type, entity_id, created_at desc);
create index if not exists audit_logs_data on public.audit_logs (created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists "auditoria: superadmin" on public.audit_logs;
create policy "auditoria: superadmin" on public.audit_logs for select using (public.sos_is_superadmin());

create or replace function public._sos_ip() returns text
language plpgsql stable as $$
declare h json;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  return left(split_part(coalesce(h ->> 'x-forwarded-for', h ->> 'x-real-ip', h ->> 'cf-connecting-ip', ''), ',', 1), 60);
end $$;
create or replace function public._sos_auditar(_acao text, _tipo text, _id text, _antes jsonb, _depois jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, previous_value, new_value, ip_address)
  values (auth.uid(), _acao, _tipo, _id, _antes, _depois, public._sos_ip())
$$;

-- ===================================================================== 2. Ocorrências (SOS_INCIDENTS)
create table if not exists public.sos_incidents (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  type text not null default 'possivel_invasao_de_terra' check (type in ('possivel_invasao_de_terra')),
  description text check (length(description) <= 4000),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  location_accuracy double precision check (location_accuracy >= 0),
  location_source text not null default 'gps' check (location_source in ('gps','manual','sem_localizacao')),
  approximate_address text check (length(approximate_address) <= 300),
  region_label text check (length(region_label) <= 120),          -- município/comunidade que pode aparecer no alerta público
  people_count int check (people_count between 0 and 100000),
  immediate_life_risk boolean not null default false,
  weapons_reported text not null default 'nao_sei' check (weapons_reported in ('sim','nao','nao_sei')),
  injured_people text not null default 'nao_sei' check (injured_people in ('sim','nao','nao_sei')),
  notes text check (length(notes) <= 2000),
  connection_status text check (length(connection_status) <= 40),
  reporter_contact_enc bytea,                                      -- telefone do denunciante, criptografado
  status text not null default 'PENDENTE_DE_VERIFICACAO'
    check (status in ('PENDENTE_DE_VERIFICACAO','AGUARDANDO_INFORMACOES','CONFIRMADA','REJEITADA','ENCERRADA')),
  priority text not null default 'media' check (priority in ('baixa','media','alta','critica')),
  info_request text check (length(info_request) <= 1000),
  forwarded_to text check (length(forwarded_to) <= 200),
  forwarded_at timestamptz,
  mode text not null default 'teste' check (mode in ('teste','real')),
  idempotency_key text not null check (length(idempotency_key) between 8 and 80),
  admins_notified_at timestamptz,
  created_at timestamptz not null default now(),
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  rejected_by uuid references auth.users(id),
  rejection_reason text check (length(rejection_reason) <= 1000),
  updated_at timestamptz not null default now(),
  anonymized_at timestamptz,
  unique (reporter_id, idempotency_key)
);
create index if not exists sos_inc_status on public.sos_incidents (status, priority, created_at desc);
create index if not exists sos_inc_reporter on public.sos_incidents (reporter_id, created_at desc);
alter table public.sos_incidents enable row level security;
-- Denunciante lê os próprios pela função sos_minhas_ocorrencias(); a tabela só abre para a administração.
drop policy if exists "sos inc: administração lê" on public.sos_incidents;
create policy "sos inc: administração lê" on public.sos_incidents for select using (public.sos_is_admin());

create table if not exists public.sos_incident_attachments (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.sos_incidents(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  path text not null unique, kind text not null check (kind in ('foto','video','audio')),
  mime text not null, size_bytes int not null check (size_bytes between 1 and 104857600),
  created_at timestamptz not null default now()
);
alter table public.sos_incident_attachments enable row level security;
drop policy if exists "sos anexos: dono e administração" on public.sos_incident_attachments;
create policy "sos anexos: dono e administração" on public.sos_incident_attachments for select using (reporter_id = auth.uid() or public.sos_is_admin());

create table if not exists public.sos_incident_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.sos_incidents(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (length(kind) <= 40),
  text text check (length(text) <= 2000),
  visible_to_reporter boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists sos_ev_inc on public.sos_incident_events (incident_id, created_at);
alter table public.sos_incident_events enable row level security;
drop policy if exists "sos eventos: administração" on public.sos_incident_events;
create policy "sos eventos: administração" on public.sos_incident_events for select using (public.sos_is_admin());

create table if not exists public.sos_incident_views (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.sos_incidents(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now()
);
create index if not exists sos_views_inc on public.sos_incident_views (incident_id, viewed_at desc);
alter table public.sos_incident_views enable row level security;
drop policy if exists "sos views: administração" on public.sos_incident_views;
create policy "sos views: administração" on public.sos_incident_views for select using (public.sos_is_admin());

-- Arquivos (foto, vídeo, áudio) em armazenamento privado, pasta = id do usuário.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sos-anexos', 'sos-anexos', false, 104857600, array['image/jpeg','image/png','image/webp','image/heic','image/heif',
  'video/mp4','video/quicktime','video/webm','video/3gpp','audio/mpeg','audio/mp4','audio/aac','audio/ogg','audio/webm','audio/wav','audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "sos-anexos: enviar na própria pasta" on storage.objects;
create policy "sos-anexos: enviar na própria pasta" on storage.objects for insert to authenticated
  with check (bucket_id = 'sos-anexos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "sos-anexos: ler" on storage.objects;
create policy "sos-anexos: ler" on storage.objects for select to authenticated
  using (bucket_id = 'sos-anexos' and ((storage.foldername(name))[1] = auth.uid()::text or public.sos_is_admin()));

-- ===================================================================== 3. Localização, aparelhos e preferências
create table if not exists public.user_locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision,
  permission_status text not null default 'granted' check (permission_status in ('granted','denied','prompt','unknown')),
  captured_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_loc_lat on public.user_locations (latitude, longitude);
alter table public.user_locations enable row level security;
drop policy if exists "loc: própria" on public.user_locations;
create policy "loc: própria" on public.user_locations for select using (user_id = auth.uid());

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android','ios','web')),
  push_token text unique check (length(push_token) <= 4096),
  notification_permission text not null default 'prompt' check (notification_permission in ('granted','denied','prompt','unknown')),
  critical_alerts_permission boolean not null default false,
  app_version text check (length(app_version) <= 40),
  os_version text check (length(os_version) <= 40),
  active boolean not null default true,
  invalid_reason text check (length(invalid_reason) <= 300),
  invalidated_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists user_dev_user on public.user_devices (user_id, active);
alter table public.user_devices enable row level security;
drop policy if exists "dev: próprios" on public.user_devices;
create policy "dev: próprios" on public.user_devices for select using (user_id = auth.uid());

create table if not exists public.user_alert_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default true,
  sound_enabled boolean not null default true,
  vibration_enabled boolean not null default true,
  receive_by_location boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.user_alert_prefs enable row level security;
drop policy if exists "prefs: próprias" on public.user_alert_prefs;
create policy "prefs: próprias" on public.user_alert_prefs for select using (user_id = auth.uid());

create table if not exists public.user_alert_regions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (length(label) between 2 and 80),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_m int not null default 5000 check (radius_m between 500 and 50000),
  created_at timestamptz not null default now()
);
alter table public.user_alert_regions enable row level security;
drop policy if exists "regiões: próprias" on public.user_alert_regions;
create policy "regiões: próprias" on public.user_alert_regions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function public._sos_regiao_guarda() returns trigger language plpgsql as $$
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  if (select count(*) from public.user_alert_regions where user_id = new.user_id) >= 5 and tg_op = 'INSERT' then raise exception 'Escolha no máximo 5 regiões de interesse.'; end if;
  -- Guarda só ~100 m de precisão: é região de interesse, não endereço.
  new.latitude := round(new.latitude::numeric, 3); new.longitude := round(new.longitude::numeric, 3);
  return new;
end $$;
drop trigger if exists sos_regiao_guarda on public.user_alert_regions;
create trigger sos_regiao_guarda before insert or update on public.user_alert_regions for each row execute function public._sos_regiao_guarda();

-- ===================================================================== 4. Alertas regionais e entregas
create table if not exists public.regional_alerts (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.sos_incidents(id) on delete restrict,
  created_by uuid not null references auth.users(id),
  center_latitude double precision not null check (center_latitude between -90 and 90),
  center_longitude double precision not null check (center_longitude between -180 and 180),
  radius_meters int not null check (radius_meters between 200 and 100000),
  region_label text not null check (length(region_label) between 2 and 120),
  title text not null check (length(title) between 3 and 80),
  message text not null check (length(message) between 10 and 1200),
  safety_instructions text[] not null default '{}',
  severity text not null default 'critical' check (severity in ('critical','high','moderate')),
  channel text[] not null default array['app'] check (channel <@ array['app','sms','whatsapp','cell_broadcast']),
  channel_notes jsonb not null default '{}',
  status text not null default 'AGUARDANDO_CONFIRMACAO' check (status in ('AGUARDANDO_CONFIRMACAO','ENVIANDO','ENVIADO','CANCELADO','EXPIRADO')),
  mode text not null default 'teste' check (mode in ('teste','real')),
  idempotency_key text not null unique check (length(idempotency_key) between 8 and 80),
  confirm_code_hash text,
  confirm_expires_at timestamptz,
  recipients_count int not null default 0,
  estimated_count int,
  created_at timestamptz not null default now(),
  confirmed_by uuid references auth.users(id),
  sent_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id),
  cancellation_reason text check (length(cancellation_reason) <= 500)
);
-- Proteção contra disparo duplicado: só um alerta não cancelado por ocorrência.
create unique index if not exists regional_alerts_um_ativo on public.regional_alerts (incident_id) where status <> 'CANCELADO' and status <> 'EXPIRADO';
alter table public.regional_alerts enable row level security;
drop policy if exists "alertas: administração" on public.regional_alerts;
create policy "alertas: administração" on public.regional_alerts for select using (public.sos_is_admin());

create table if not exists public.alert_deliveries (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.regional_alerts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.user_devices(id) on delete set null,
  channel text not null default 'push' check (channel in ('push','app','sms','whatsapp')),
  delivery_status text not null default 'pendente'
    check (delivery_status in ('pendente','enviado','entregue','aberto','falhou','sem_push','teste_simulado','cancelado')),
  attempts int not null default 0,
  provider_message_id text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  marked_safe_at timestamptz,
  error_message text check (length(error_message) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists alert_deliv_unico on public.alert_deliveries (alert_id, user_id, coalesce(device_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists alert_deliv_status on public.alert_deliveries (alert_id, delivery_status);
create index if not exists alert_deliv_user on public.alert_deliveries (user_id, created_at desc);
alter table public.alert_deliveries enable row level security;
drop policy if exists "entregas: próprio ou administração" on public.alert_deliveries;
create policy "entregas: próprio ou administração" on public.alert_deliveries for select using (user_id = auth.uid() or public.sos_is_admin());

-- Ninguém escreve direto nas tabelas: tudo passa pelas funções abaixo.
revoke insert, update, delete on public.sos_operadores, public.sos_config, public.sos_segredos, public.audit_logs, public.sos_incidents,
  public.sos_incident_attachments, public.sos_incident_events, public.sos_incident_views, public.user_locations, public.user_devices,
  public.user_alert_prefs, public.regional_alerts, public.alert_deliveries from authenticated, anon;
revoke all on public.sos_segredos from authenticated, anon;
revoke select on public.sos_incidents, public.regional_alerts, public.alert_deliveries, public.audit_logs, public.user_devices,
  public.user_locations, public.user_alert_prefs, public.sos_operadores, public.sos_config from anon;

-- Histórico de alterações (antes/depois) das ocorrências e dos alertas.
create or replace function public._sos_trg_auditoria() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'updated_at' - 'reporter_contact_enc' - 'confirm_code_hash') is distinct from (to_jsonb(new) - 'updated_at' - 'reporter_contact_enc' - 'confirm_code_hash') then
    perform public._sos_auditar('alteracao', tg_table_name, new.id::text,
      to_jsonb(old) - 'reporter_contact_enc' - 'confirm_code_hash' - 'description' - 'notes',
      to_jsonb(new) - 'reporter_contact_enc' - 'confirm_code_hash' - 'description' - 'notes');
  end if;
  return new;
end $$;
drop trigger if exists sos_inc_auditoria on public.sos_incidents;
create trigger sos_inc_auditoria before update on public.sos_incidents for each row execute function public._sos_trg_auditoria();
drop trigger if exists sos_alert_auditoria on public.regional_alerts;
create trigger sos_alert_auditoria before update on public.regional_alerts for each row execute function public._sos_trg_auditoria();

-- ===================================================================== 5. Geografia (servidor)
create or replace function public._sos_dist_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable parallel safe as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
       + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))
$$;

-- Destinatários de um alerta: preferência de push ligada E (localização recente e autorizada dentro do raio OU região de interesse que encosta no raio).
create or replace function public._sos_destinatarios(_lat double precision, _lng double precision, _raio int)
returns table (user_id uuid, por_local boolean, por_regiao boolean)
language sql stable security definer set search_path = public as $$
  with lim as (
    select now() - make_interval(hours => coalesce((public._sos_cfg('localizacao_max_horas') #>> '{}')::int, 24)) as desde,
           _raio / 111320.0 as dlat,
           _raio / (111320.0 * greatest(cos(radians(_lat)), 0.01)) as dlng
  ),
  por_local as (
    select l.user_id from public.user_locations l, lim
     where l.permission_status = 'granted' and l.captured_at >= lim.desde
       and l.latitude between _lat - lim.dlat and _lat + lim.dlat
       and l.longitude between _lng - lim.dlng and _lng + lim.dlng
       and public._sos_dist_m(l.latitude, l.longitude, _lat, _lng) <= _raio
       and coalesce((select p.receive_by_location from public.user_alert_prefs p where p.user_id = l.user_id), true)
  ),
  por_regiao as (
    select distinct r.user_id from public.user_alert_regions r
     where public._sos_dist_m(r.latitude, r.longitude, _lat, _lng) <= r.radius_m + _raio
  ),
  todos as (select user_id from por_local union select user_id from por_regiao)
  select t.user_id, t.user_id in (select user_id from por_local), t.user_id in (select user_id from por_regiao)
    from todos t
   where coalesce((select p.push_enabled from public.user_alert_prefs p where p.user_id = t.user_id), true)
$$;

-- Estimativa mostrada ao administrador antes do disparo.
create or replace function public.sos_estimar_alcance(_lat double precision, _lng double precision, _raio int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  if _raio is null or _raio < 200 or _raio > 100000 then raise exception 'Raio deve ficar entre 200 m e 100 km.'; end if;
  with d as (select * from public._sos_destinatarios(_lat, _lng, _raio)),
  dev as (select d.user_id, exists (select 1 from public.user_devices v where v.user_id = d.user_id and v.active and v.push_token is not null
                                       and v.notification_permission = 'granted' and v.platform in ('android','ios')) as tem_push from d)
  select jsonb_build_object(
    'usuarios', (select count(*) from d),
    'com_push', (select count(*) from dev where tem_push),
    'sem_push', (select count(*) from dev where not tem_push),
    'aparelhos', (select count(*) from public.user_devices v join d using (user_id) where v.active and v.push_token is not null and v.notification_permission = 'granted' and v.platform in ('android','ios')),
    'por_regiao_interesse', (select count(*) from d where por_regiao and not por_local),
    'localizacao_antiga_no_raio', (select count(*) from public.user_locations l where l.captured_at < now() - make_interval(hours => coalesce((public._sos_cfg('localizacao_max_horas') #>> '{}')::int, 24))
                                     and public._sos_dist_m(l.latitude, l.longitude, _lat, _lng) <= _raio),
    'modo', public._sos_modo()) into r;
  return r;
end $$;

-- ===================================================================== 6. Usuário: acionar SOS
create or replace function public.sos_criar_incidente(_d jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); risco boolean := coalesce((_d ->> 'immediate_life_risk')::boolean, false);
  chave text := _d ->> 'idempotency_key'; ex record; novo uuid; tel text;
  lat double precision := (_d ->> 'latitude')::double precision; lng double precision := (_d ->> 'longitude')::double precision;
begin
  if uid is null then raise exception 'Entre na sua conta para acionar o SOS.'; end if;
  if chave is null or length(chave) < 8 then raise exception 'Identificador do envio ausente.'; end if;
  -- Toque duplo ou reenvio pela internet instável: devolve a mesma ocorrência.
  select id, status into ex from public.sos_incidents where reporter_id = uid and idempotency_key = chave;
  if found then return jsonb_build_object('id', ex.id, 'status', ex.status, 'ja_existia', true); end if;
  -- Antispam. Com risco imediato à vida o envio NUNCA é bloqueado.
  if not risco then
    if (select count(*) from public.sos_incidents where reporter_id = uid and created_at > now() - interval '10 minutes') >= coalesce((public._sos_cfg('limite_sos_10min') #>> '{}')::int, 3)
       or (select count(*) from public.sos_incidents where reporter_id = uid and created_at > now() - interval '1 day') >= coalesce((public._sos_cfg('limite_sos_dia') #>> '{}')::int, 10) then
      perform public._sos_auditar('sos_bloqueado_antispam', 'sos_incidents', null, null, jsonb_build_object('user', uid));
      raise exception 'Você já enviou vários pedidos agora há pouco. Se houver risco imediato à vida, marque "Sim" em risco imediato ou ligue 190.';
    end if;
  end if;
  select telefone into tel from public.perfis where id = uid;
  insert into public.sos_incidents(reporter_id, description, latitude, longitude, location_accuracy, location_source, approximate_address,
      people_count, immediate_life_risk, weapons_reported, injured_people, notes, connection_status, reporter_contact_enc,
      priority, mode, idempotency_key)
  values (uid, nullif(left(_d ->> 'description', 4000), ''), lat, lng, (_d ->> 'location_accuracy')::double precision,
      case when lat is null then 'sem_localizacao' when coalesce(_d ->> 'location_source', 'gps') = 'manual' then 'manual' else 'gps' end,
      nullif(left(_d ->> 'approximate_address', 300), ''), (_d ->> 'people_count')::int, risco,
      coalesce(nullif(_d ->> 'weapons_reported', ''), 'nao_sei'), coalesce(nullif(_d ->> 'injured_people', ''), 'nao_sei'),
      nullif(left(_d ->> 'notes', 2000), ''), left(_d ->> 'connection_status', 40), public._sos_cifrar(tel),
      case when risco or _d ->> 'weapons_reported' = 'sim' or _d ->> 'injured_people' = 'sim' then 'critica' else 'alta' end,
      public._sos_modo(), chave)
  returning id into novo;
  insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (novo, uid, 'criada', 'Pedido de ajuda recebido. ' || 'Possível invasão de terra.', true);
  -- Aviso no sino de todos os administradores SOS (o push sonoro sai pela Edge Function sos-push, ação novo_sos).
  insert into public.notificacoes(user_id, titulo, mensagem, link, categoria)
  select a.uid, case when risco then 'SOS com RISCO À VIDA' else 'Novo SOS para verificar' end,
         'Possível invasão de terra aguardando verificação na Central SOS.', '/central-sos', 'sos'
    from (select user_id as uid from public.sos_operadores where ativo union select user_id from public.user_roles where role::text = 'admin') a;
  perform public._sos_auditar('sos_criado', 'sos_incidents', novo::text, null, jsonb_build_object('risco_vida', risco, 'modo', public._sos_modo()));
  return jsonb_build_object('id', novo, 'status', 'PENDENTE_DE_VERIFICACAO', 'ja_existia', false);
end $$;

create or replace function public.sos_anexar(_incidente uuid, _path text, _mime text, _tamanho int) returns uuid
language plpgsql security definer set search_path = public as $$
declare novo uuid; k text;
begin
  if not exists (select 1 from public.sos_incidents where id = _incidente and reporter_id = auth.uid()) then raise exception 'Ocorrência não encontrada.'; end if;
  if split_part(_path, '/', 1) <> auth.uid()::text then raise exception 'Arquivo fora da sua pasta.'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'sos-anexos' and o.name = _path) then raise exception 'O arquivo não terminou de enviar. Tente de novo.'; end if;
  k := case when _mime like 'image/%' then 'foto' when _mime like 'video/%' then 'video' when _mime like 'audio/%' then 'audio' end;
  if k is null then raise exception 'Envie foto, vídeo ou áudio.'; end if;
  insert into public.sos_incident_attachments(incident_id, reporter_id, path, kind, mime, size_bytes) values (_incidente, auth.uid(), _path, k, _mime, _tamanho)
  on conflict (path) do nothing returning id into novo;
  if novo is not null then insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'anexo', 'Arquivo anexado (' || k || ')', true); end if;
  return novo;
end $$;

-- O denunciante vê só a situação e as mensagens destinadas a ele.
create or replace function public.sos_minhas_ocorrencias() returns table (
  id uuid, created_at timestamptz, status text, rotulo text, description text, immediate_life_risk boolean,
  info_request text, anexos int, eventos jsonb)
language sql stable security definer set search_path = public as $$
  select i.id, i.created_at, i.status,
         case when i.status = 'CONFIRMADA' then 'Ocorrência confirmada pela administração do sistema' else 'Possível invasão de terra' end,
         i.description, i.immediate_life_risk, case when i.status = 'AGUARDANDO_INFORMACOES' then i.info_request end,
         (select count(*)::int from public.sos_incident_attachments a where a.incident_id = i.id),
         coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'text', e.text, 'em', e.created_at) order by e.created_at)
                     from public.sos_incident_events e where e.incident_id = i.id and e.visible_to_reporter), '[]')
    from public.sos_incidents i where i.reporter_id = auth.uid() order by i.created_at desc limit 50
$$;

create or replace function public.sos_responder_informacoes(_incidente uuid, _texto text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(coalesce(trim(_texto), '')) < 3 then raise exception 'Escreva a informação.'; end if;
  update public.sos_incidents set status = 'PENDENTE_DE_VERIFICACAO', notes = left(coalesce(notes || E'\n', '') || trim(_texto), 2000)
   where id = _incidente and reporter_id = auth.uid() and status = 'AGUARDANDO_INFORMACOES';
  if not found then raise exception 'Esta ocorrência não está aguardando informações.'; end if;
  insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'informacao_enviada', left(trim(_texto), 2000), true);
end $$;

-- ===================================================================== 7. Usuário: aparelho, localização, preferências
create or replace function public.sos_registrar_dispositivo(_plataforma text, _token text, _permissao text, _app_versao text default null, _os_versao text default null, _critical boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare novo uuid;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if _plataforma not in ('android','ios','web') then raise exception 'Plataforma inválida.'; end if;
  if _token is not null and (length(_token) < 20 or length(_token) > 4096) then raise exception 'Token de push inválido.'; end if;
  if _token is null then
    -- Sem token (permissão negada ou navegador): registra o aparelho só para o diagnóstico.
    insert into public.user_devices(user_id, platform, push_token, notification_permission, app_version, os_version, active)
    values (auth.uid(), _plataforma, null, coalesce(_permissao, 'unknown'), _app_versao, _os_versao, false) returning id into novo;
    return novo;
  end if;
  -- Mesmo token em outra conta (troca de usuário no aparelho): passa para a conta atual.
  insert into public.user_devices(user_id, platform, push_token, notification_permission, critical_alerts_permission, app_version, os_version, active, last_seen_at)
  values (auth.uid(), _plataforma, _token, coalesce(_permissao, 'granted'), coalesce(_critical, false), _app_versao, _os_versao, true, now())
  on conflict (push_token) do update set user_id = auth.uid(), platform = excluded.platform, notification_permission = excluded.notification_permission,
     critical_alerts_permission = excluded.critical_alerts_permission, app_version = excluded.app_version, os_version = excluded.os_version,
     active = true, invalid_reason = null, invalidated_at = null, last_seen_at = now()
  returning id into novo;
  -- Aparelhos antigos do mesmo usuário e plataforma sem token deixam de contar.
  delete from public.user_devices where user_id = auth.uid() and platform = _plataforma and push_token is null;
  return novo;
end $$;

create or replace function public.sos_atualizar_permissao(_dispositivo uuid, _permissao text) returns void
language sql security definer set search_path = public as $$
  update public.user_devices set notification_permission = _permissao, active = (_permissao = 'granted' and push_token is not null and invalidated_at is null), last_seen_at = now()
   where id = _dispositivo and user_id = auth.uid() and _permissao in ('granted','denied','prompt','unknown')
$$;

create or replace function public.sos_atualizar_localizacao(_lat double precision, _lng double precision, _precisao double precision, _permissao text default 'granted')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if _permissao <> 'granted' then
    update public.user_locations set permission_status = _permissao, updated_at = now() where user_id = auth.uid();
    return;
  end if;
  if _lat is null or _lng is null or _lat not between -90 and 90 or _lng not between -180 and 180 then raise exception 'Localização inválida.'; end if;
  insert into public.user_locations(user_id, latitude, longitude, accuracy, permission_status, captured_at, updated_at)
  values (auth.uid(), _lat, _lng, _precisao, 'granted', now(), now())
  on conflict (user_id) do update set latitude = excluded.latitude, longitude = excluded.longitude, accuracy = excluded.accuracy,
     permission_status = 'granted', captured_at = now(), updated_at = now();
end $$;

create or replace function public.sos_salvar_preferencias(_push boolean, _som boolean, _vibracao boolean, _por_local boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.user_alert_prefs(user_id, push_enabled, sound_enabled, vibration_enabled, receive_by_location, updated_at)
  values (auth.uid(), _push, _som, _vibracao, _por_local, now())
  on conflict (user_id) do update set push_enabled = excluded.push_enabled, sound_enabled = excluded.sound_enabled,
     vibration_enabled = excluded.vibration_enabled, receive_by_location = excluded.receive_by_location, updated_at = now()
$$;

-- "Este aparelho está apto a receber alertas?"
create or replace function public.sos_minha_aptidao() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'prefs', coalesce((select to_jsonb(p) - 'user_id' from public.user_alert_prefs p where p.user_id = auth.uid()),
                      '{"push_enabled":true,"sound_enabled":true,"vibration_enabled":true,"receive_by_location":true}'::jsonb),
    'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'platform', d.platform, 'permissao', d.notification_permission, 'ativo', d.active,
                    'tem_token', d.push_token is not null, 'critical', d.critical_alerts_permission, 'invalido', d.invalid_reason, 'visto', d.last_seen_at) order by d.last_seen_at desc)
                  from public.user_devices d where d.user_id = auth.uid()), '[]'),
    'localizacao', (select jsonb_build_object('em', l.captured_at, 'permissao', l.permission_status, 'precisao', l.accuracy,
                    'recente', l.captured_at >= now() - make_interval(hours => coalesce((public._sos_cfg('localizacao_max_horas') #>> '{}')::int, 24)))
                  from public.user_locations l where l.user_id = auth.uid()),
    'regioes', (select count(*) from public.user_alert_regions r where r.user_id = auth.uid()),
    'modo', public._sos_modo())
$$;

-- ===================================================================== 8. Administração: análise da ocorrência
create or replace function public.sos_admin_listar(_filtro text default 'abertas') returns table (
  id uuid, codigo text, created_at timestamptz, status text, rotulo text, priority text, immediate_life_risk boolean, weapons_reported text,
  injured_people text, people_count int, latitude double precision, longitude double precision, location_accuracy double precision,
  location_source text, approximate_address text, region_label text, description text, mode text, anexos int, visualizacoes int, alerta_status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sos_is_admin() then perform public.registrar_tentativa_negada('central_sos'); raise exception 'Acesso restrito à administração SOS.'; end if;
  return query
  select i.id, 'SOS-' || upper(left(md5(i.id::text), 6)), i.created_at, i.status,
         case when i.status = 'CONFIRMADA' then 'Ocorrência confirmada pela administração do sistema' else 'Possível invasão de terra' end,
         i.priority, i.immediate_life_risk, i.weapons_reported, i.injured_people, i.people_count, i.latitude, i.longitude, i.location_accuracy,
         i.location_source, i.approximate_address, i.region_label, i.description, i.mode,
         (select count(*)::int from public.sos_incident_attachments a where a.incident_id = i.id),
         (select count(*)::int from public.sos_incident_views v where v.incident_id = i.id),
         (select r.status from public.regional_alerts r where r.incident_id = i.id order by r.created_at desc limit 1)
    from public.sos_incidents i
   where case _filtro when 'abertas' then i.status in ('PENDENTE_DE_VERIFICACAO','AGUARDANDO_INFORMACOES','CONFIRMADA')
                      when 'pendentes' then i.status = 'PENDENTE_DE_VERIFICACAO' else true end
   order by (i.status = 'PENDENTE_DE_VERIFICACAO') desc, array_position(array['critica','alta','media','baixa'], i.priority), i.created_at desc
   limit 300;
end $$;

-- Abrir o detalhe registra quem visualizou.
create or replace function public.sos_admin_detalhe(_incidente uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.sos_is_admin() then perform public.registrar_tentativa_negada('central_sos_detalhe'); raise exception 'Acesso restrito à administração SOS.'; end if;
  if not exists (select 1 from public.sos_incidents where id = _incidente) then raise exception 'Ocorrência não encontrada.'; end if;
  if not exists (select 1 from public.sos_incident_views where incident_id = _incidente and viewer_id = auth.uid() and viewed_at > now() - interval '10 minutes') then
    insert into public.sos_incident_views(incident_id, viewer_id) values (_incidente, auth.uid());
    perform public._sos_auditar('sos_visualizado', 'sos_incidents', _incidente::text, null, null);
  end if;
  select jsonb_build_object(
    'anexos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'path', a.path, 'kind', a.kind, 'mime', a.mime, 'size', a.size_bytes) order by a.created_at) from public.sos_incident_attachments a where a.incident_id = _incidente), '[]'),
    'historico', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'text', e.text, 'em', e.created_at, 'por', case when e.actor_id = i.reporter_id then 'Denunciante' else coalesce(p.nome_chamada, 'Sistema') end, 'publico', e.visible_to_reporter) order by e.created_at)
                  from public.sos_incident_events e left join public.perfis p on p.id = e.actor_id and e.actor_id <> i.reporter_id where e.incident_id = _incidente), '[]'),
    'visualizacoes', coalesce((select jsonb_agg(jsonb_build_object('por', coalesce(p.nome_chamada, p.email, 'Administrador'), 'em', v.viewed_at) order by v.viewed_at desc)
                  from public.sos_incident_views v left join public.perfis p on p.id = v.viewer_id where v.incident_id = _incidente), '[]'),
    'alertas', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'raio', r.radius_meters, 'enviados', r.recipients_count, 'em', r.created_at) order by r.created_at desc)
                  from public.regional_alerts r where r.incident_id = _incidente), '[]'),
    'pode_ver_denunciante', public._sos_ve_denunciante(),
    'notes', i.notes, 'info_request', i.info_request, 'forwarded_to', i.forwarded_to, 'rejection_reason', i.rejection_reason)
  into r from public.sos_incidents i where i.id = _incidente;
  return r;
end $$;

-- Dados do denunciante: só para administradores autorizados; cada acesso fica na auditoria.
create or replace function public.sos_admin_denunciante(_incidente uuid, _motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.sos_is_admin() or not public._sos_ve_denunciante() then
    perform public.registrar_tentativa_negada('sos_denunciante'); raise exception 'Você não tem autorização para ver os dados do denunciante.';
  end if;
  if length(coalesce(trim(_motivo), '')) < 5 then raise exception 'Informe o motivo do acesso (mínimo 5 caracteres).'; end if;
  select jsonb_build_object('nome', coalesce(p.nome_chamada, split_part(p.email, '@', 1)), 'telefone', public._sos_decifrar(i.reporter_contact_enc))
    into r from public.sos_incidents i left join public.perfis p on p.id = i.reporter_id where i.id = _incidente;
  if r is null then raise exception 'Ocorrência não encontrada.'; end if;
  perform public._sos_auditar('dados_denunciante_acessados', 'sos_incidents', _incidente::text, null, jsonb_build_object('motivo', left(_motivo, 300)));
  return r;
end $$;

-- Ações da administração. Toda ação exige justificativa.
create or replace function public.sos_admin_acao(_incidente uuid, _acao text, _justificativa text, _extra jsonb default '{}') returns text
language plpgsql security definer set search_path = public as $$
declare i public.sos_incidents; novo_status text; txt text := trim(coalesce(_justificativa, ''));
begin
  if not public.sos_is_admin() then perform public.registrar_tentativa_negada('sos_admin_acao'); raise exception 'Acesso restrito à administração SOS.'; end if;
  if length(txt) < 5 then raise exception 'A justificativa é obrigatória (mínimo 5 caracteres).'; end if;
  select * into i from public.sos_incidents where id = _incidente for update;
  if not found then raise exception 'Ocorrência não encontrada.'; end if;
  if i.status in ('REJEITADA','ENCERRADA') and _acao not in ('reabrir') then raise exception 'Ocorrência já finalizada.'; end if;
  case _acao
    when 'confirmar' then
      if i.status not in ('PENDENTE_DE_VERIFICACAO','AGUARDANDO_INFORMACOES') then raise exception 'Só ocorrências em verificação podem ser confirmadas.'; end if;
      update public.sos_incidents set status = 'CONFIRMADA', confirmed_by = auth.uid(), confirmed_at = now(),
             region_label = coalesce(nullif(left(_extra ->> 'region_label', 120), ''), region_label) where id = _incidente;
      novo_status := 'CONFIRMADA';
      insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'confirmada', 'Ocorrência confirmada pela administração do sistema', true);
    when 'rejeitar' then
      update public.sos_incidents set status = 'REJEITADA', rejected_by = auth.uid(), rejection_reason = left(txt, 1000) where id = _incidente;
      novo_status := 'REJEITADA';
      insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'rejeitada', 'A administração analisou e não confirmou a ocorrência.', true);
    when 'solicitar_info' then
      update public.sos_incidents set status = 'AGUARDANDO_INFORMACOES', info_request = left(txt, 1000) where id = _incidente;
      novo_status := 'AGUARDANDO_INFORMACOES';
      insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'informacao_solicitada', left(txt, 1000), true);
      insert into public.notificacoes(user_id, titulo, mensagem, link, categoria) values (i.reporter_id, 'Precisamos de mais informações', left(txt, 300), '/sos-terra', 'sos');
    when 'prioridade' then
      if coalesce(_extra ->> 'priority', '') not in ('baixa','media','alta','critica') then raise exception 'Prioridade inválida.'; end if;
      update public.sos_incidents set priority = _extra ->> 'priority' where id = _incidente;
      novo_status := i.status;
    when 'encaminhar' then
      if length(coalesce(_extra ->> 'orgao', '')) < 2 then raise exception 'Informe a autoridade/órgão.'; end if;
      update public.sos_incidents set forwarded_to = left(_extra ->> 'orgao', 200), forwarded_at = now() where id = _incidente;
      novo_status := i.status;
      insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'encaminhada', 'Encaminhada às autoridades: ' || left(_extra ->> 'orgao', 200), true);
    when 'ligacao' then
      novo_status := i.status;   -- registro de que alguém ligou para o denunciante
    when 'regiao' then
      update public.sos_incidents set region_label = nullif(left(_extra ->> 'region_label', 120), '') where id = _incidente;
      novo_status := i.status;
    when 'encerrar' then
      update public.sos_incidents set status = 'ENCERRADA' where id = _incidente;
      novo_status := 'ENCERRADA';
      insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'encerrada', 'Atendimento encerrado.', true);
    else raise exception 'Ação inválida.';
  end case;
  insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter) values (_incidente, auth.uid(), 'acao_' || _acao, left(txt, 2000), false);
  perform public._sos_auditar('sos_' || _acao, 'sos_incidents', _incidente::text, jsonb_build_object('status', i.status, 'priority', i.priority), jsonb_build_object('status', novo_status, 'justificativa', left(txt, 500), 'extra', _extra));
  return novo_status;
end $$;

-- ===================================================================== 9. Administração: alerta regional (confirmação em duas etapas)
-- Etapa 1: prepara o alerta e devolve um código de 6 dígitos (válido por 10 min) que o administrador redigita na etapa 2.
create or replace function public.sos_preparar_alerta(_incidente uuid, _raio int, _regiao text, _titulo text, _mensagem text, _instrucoes text[],
  _severidade text, _canais text[], _chave text, _lat double precision default null, _lng double precision default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i public.sos_incidents; cod text; novo uuid; est jsonb; ex public.regional_alerts; notas jsonb := '{}'; clat double precision; clng double precision;
begin
  if not public.sos_is_admin() then perform public.registrar_tentativa_negada('sos_preparar_alerta'); raise exception 'Acesso restrito à administração SOS.'; end if;
  select * into ex from public.regional_alerts where idempotency_key = _chave;
  if found then raise exception 'Este alerta já foi preparado. Recarregue a tela.'; end if;
  select * into i from public.sos_incidents where id = _incidente;
  if not found then raise exception 'Ocorrência não encontrada.'; end if;
  if i.status <> 'CONFIRMADA' then raise exception 'Confirme a ocorrência antes de emitir o alerta regional.'; end if;
  clat := coalesce(_lat, i.latitude); clng := coalesce(_lng, i.longitude);
  if clat is null or clng is null then raise exception 'A ocorrência não tem localização. Marque o ponto central no mapa.'; end if;
  if _raio is null or _raio < 200 or _raio > 100000 then raise exception 'Raio deve ficar entre 200 m e 100 km.'; end if;
  if length(coalesce(trim(_regiao), '')) < 2 then raise exception 'Informe a região aproximada (município ou comunidade).'; end if;
  if coalesce(_severidade, '') not in ('critical','high','moderate') then raise exception 'Gravidade inválida.'; end if;
  if not ('app' = any(coalesce(_canais, '{}'))) then _canais := array_prepend('app', coalesce(_canais, '{}')); end if;
  -- Canais sem integração ficam registrados como não configurados (não há simulação).
  if 'sms' = any(_canais) and not coalesce((public._sos_cfg('sms') ->> 'habilitado')::boolean, false) then notas := notas || '{"sms":"SMS não configurado: nenhum provedor contratado."}'; end if;
  if 'whatsapp' = any(_canais) and not coalesce((public._sos_cfg('whatsapp') ->> 'habilitado')::boolean, false) then notas := notas || '{"whatsapp":"WhatsApp não configurado: falta a integração oficial."}'; end if;
  if 'cell_broadcast' = any(_canais) then notas := notas || '{"cell_broadcast":"Cell Broadcast não configurado. O alerta será enviado somente aos usuários cadastrados no aplicativo."}'; end if;
  -- Alerta preparado e não confirmado há mais de 10 min expira e libera a ocorrência.
  update public.regional_alerts set status = 'EXPIRADO' where incident_id = _incidente and status = 'AGUARDANDO_CONFIRMACAO' and confirm_expires_at < now();
  if exists (select 1 from public.regional_alerts where incident_id = _incidente and status not in ('CANCELADO','EXPIRADO')) then
    raise exception 'Já existe um alerta para esta ocorrência. Cancele-o antes de emitir outro.';
  end if;
  cod := lpad((get_byte(extensions.gen_random_bytes(3), 0) * 65536 + get_byte(extensions.gen_random_bytes(3), 1) * 256 + get_byte(extensions.gen_random_bytes(3), 2)) % 1000000 || '', 6, '0');
  est := public.sos_estimar_alcance(clat, clng, _raio);
  insert into public.regional_alerts(incident_id, created_by, center_latitude, center_longitude, radius_meters, region_label, title, message, safety_instructions,
      severity, channel, channel_notes, status, mode, idempotency_key, confirm_code_hash, confirm_expires_at, estimated_count)
  values (_incidente, auth.uid(), clat, clng, _raio, left(trim(_regiao), 120), left(coalesce(nullif(trim(_titulo), ''), 'ALERTA DE SEGURANÇA'), 80), left(trim(_mensagem), 1200),
      coalesce(_instrucoes, '{}'), _severidade, _canais, notas, 'AGUARDANDO_CONFIRMACAO', public._sos_modo(), _chave,
      encode(extensions.digest(cod || _chave, 'sha256'), 'hex'), now() + interval '10 minutes', (est ->> 'usuarios')::int)
  returning id into novo;
  perform public._sos_auditar('alerta_preparado', 'regional_alerts', novo::text, null, jsonb_build_object('raio', _raio, 'regiao', _regiao, 'estimativa', est, 'canais', _canais));
  return jsonb_build_object('id', novo, 'codigo', cod, 'estimativa', est, 'canais_notas', notas, 'modo', public._sos_modo(), 'expira_em', now() + interval '10 minutes');
end $$;

-- Etapa 2: com o código, calcula os destinatários NO SERVIDOR, cria uma entrega por aparelho e avisa no sino. O push sai pela Edge Function sos-push.
create or replace function public.sos_confirmar_alerta(_alerta uuid, _codigo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.regional_alerts; n_push int; n_sem int; teste boolean;
begin
  if not public.sos_is_admin() then perform public.registrar_tentativa_negada('sos_confirmar_alerta'); raise exception 'Acesso restrito à administração SOS.'; end if;
  select * into a from public.regional_alerts where id = _alerta for update;
  if not found then raise exception 'Alerta não encontrado.'; end if;
  if a.status = 'ENVIANDO' or a.status = 'ENVIADO' then
    return jsonb_build_object('id', a.id, 'status', a.status, 'destinatarios', a.recipients_count, 'ja_confirmado', true);   -- toque duplo
  end if;
  if a.status <> 'AGUARDANDO_CONFIRMACAO' then raise exception 'Este alerta não pode mais ser confirmado.'; end if;
  if a.confirm_expires_at < now() then update public.regional_alerts set status = 'EXPIRADO' where id = a.id; raise exception 'O código expirou. Prepare o alerta de novo.'; end if;
  if encode(extensions.digest(coalesce(_codigo, '') || a.idempotency_key, 'sha256'), 'hex') <> a.confirm_code_hash then
    perform public._sos_auditar('alerta_codigo_errado', 'regional_alerts', a.id::text, null, null);
    raise exception 'Código de confirmação incorreto.';
  end if;
  if (select status from public.sos_incidents where id = a.incident_id) <> 'CONFIRMADA' then raise exception 'A ocorrência não está mais confirmada.'; end if;
  teste := a.mode = 'teste';

  -- Uma entrega por aparelho apto (push nativo com permissão)…
  insert into public.alert_deliveries(alert_id, user_id, device_id, channel, delivery_status)
  select a.id, d.user_id, v.id, 'push', 'pendente'
    from public._sos_destinatarios(a.center_latitude, a.center_longitude, a.radius_meters) d
    join public.user_devices v on v.user_id = d.user_id and v.active and v.push_token is not null and v.notification_permission = 'granted' and v.platform in ('android','ios')
  on conflict do nothing;
  get diagnostics n_push = row_count;
  -- …e, para quem está no raio sem push, um registro "sem_push" (recebe só no sino ao abrir o app).
  insert into public.alert_deliveries(alert_id, user_id, device_id, channel, delivery_status, error_message)
  select a.id, d.user_id, null, 'app', 'sem_push', 'Sem aparelho com push autorizado'
    from public._sos_destinatarios(a.center_latitude, a.center_longitude, a.radius_meters) d
   where not exists (select 1 from public.alert_deliveries x where x.alert_id = a.id and x.user_id = d.user_id)
  on conflict do nothing;
  get diagnostics n_sem = row_count;

  insert into public.notificacoes(user_id, titulo, mensagem, link, categoria)
  select distinct x.user_id, case when teste then '[TESTE] ' else '' end || a.title, left(a.message, 500), '/alerta-regional/' || a.id, 'alerta_regional'
    from public.alert_deliveries x where x.alert_id = a.id;

  update public.regional_alerts set status = 'ENVIANDO', confirmed_by = auth.uid(), sent_at = now(),
         recipients_count = (select count(distinct user_id) from public.alert_deliveries where alert_id = a.id), confirm_code_hash = null
   where id = a.id;
  insert into public.sos_incident_events(incident_id, actor_id, kind, text, visible_to_reporter)
  values (a.incident_id, auth.uid(), 'alerta_emitido', 'Alerta regional emitido (raio ' || round(a.radius_meters / 1000.0, 1) || ' km)', false);
  perform public._sos_auditar('alerta_confirmado', 'regional_alerts', a.id::text, null, jsonb_build_object('entregas_push', n_push, 'sem_push', n_sem, 'modo', a.mode));
  return jsonb_build_object('id', a.id, 'status', 'ENVIANDO', 'entregas_push', n_push, 'sem_push', n_sem, 'destinatarios', (select recipients_count from public.regional_alerts where id = a.id), 'modo', a.mode);
end $$;

create or replace function public.sos_cancelar_alerta(_alerta uuid, _motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.regional_alerts;
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  if length(coalesce(trim(_motivo), '')) < 5 then raise exception 'Informe o motivo do cancelamento.'; end if;
  select * into a from public.regional_alerts where id = _alerta for update;
  if not found or a.status in ('CANCELADO','EXPIRADO') then raise exception 'Alerta não encontrado ou já cancelado.'; end if;
  update public.regional_alerts set status = 'CANCELADO', cancelled_at = now(), cancelled_by = auth.uid(), cancellation_reason = left(trim(_motivo), 500), confirm_code_hash = null where id = _alerta;
  update public.alert_deliveries set delivery_status = 'cancelado' where alert_id = _alerta and delivery_status = 'pendente';
  insert into public.notificacoes(user_id, titulo, mensagem, link, categoria)
  select distinct user_id, 'Alerta de segurança cancelado', 'O alerta para a região de ' || a.region_label || ' foi cancelado pela administração.', '/alerta-regional/' || a.id, 'alerta_regional'
    from public.alert_deliveries where alert_id = _alerta and delivery_status <> 'cancelado';
  insert into public.sos_incident_events(incident_id, actor_id, kind, text) values (a.incident_id, auth.uid(), 'alerta_cancelado', left(trim(_motivo), 500));
  perform public._sos_auditar('alerta_cancelado', 'regional_alerts', _alerta::text, jsonb_build_object('status', a.status), jsonb_build_object('motivo', left(_motivo, 300)));
end $$;

create or replace function public.sos_atualizar_alerta(_alerta uuid, _mensagem text, _motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.regional_alerts;
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  if length(coalesce(trim(_motivo), '')) < 5 then raise exception 'Informe o motivo da atualização.'; end if;
  select * into a from public.regional_alerts where id = _alerta for update;
  if not found or a.status not in ('ENVIANDO','ENVIADO') then raise exception 'Só alertas emitidos podem ser atualizados.'; end if;
  update public.regional_alerts set message = left(trim(_mensagem), 1200) where id = _alerta;
  insert into public.notificacoes(user_id, titulo, mensagem, link, categoria)
  select distinct user_id, 'Atualização: ' || a.title, left(trim(_mensagem), 500), '/alerta-regional/' || a.id, 'alerta_regional' from public.alert_deliveries where alert_id = _alerta;
  perform public._sos_auditar('alerta_atualizado', 'regional_alerts', _alerta::text, jsonb_build_object('message', a.message), jsonb_build_object('message', left(_mensagem, 1200), 'motivo', left(_motivo, 300)));
end $$;

create or replace function public.sos_alerta_resumo(_alerta uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  select jsonb_build_object(
    'total', count(*), 'usuarios', count(distinct user_id),
    'pendente', count(*) filter (where delivery_status = 'pendente'),
    'enviado', count(*) filter (where delivery_status in ('enviado','entregue','aberto')),
    'entregue', count(*) filter (where delivery_status in ('entregue','aberto')),
    'aberto', count(*) filter (where delivery_status = 'aberto'),
    'falhou', count(*) filter (where delivery_status = 'falhou'),
    'sem_push', count(*) filter (where delivery_status = 'sem_push'),
    'teste_simulado', count(*) filter (where delivery_status = 'teste_simulado'),
    'cancelado', count(*) filter (where delivery_status = 'cancelado'),
    'seguros', count(distinct user_id) filter (where marked_safe_at is not null),
    'erros', coalesce((select jsonb_agg(e) from (select error_message as e from public.alert_deliveries where alert_id = _alerta and delivery_status = 'falhou' and error_message is not null group by error_message limit 5) z), '[]'))
  into r from public.alert_deliveries where alert_id = _alerta;
  return r;
end $$;

create or replace function public.sos_admin_alertas() returns table (
  id uuid, incident_id uuid, created_at timestamptz, sent_at timestamptz, status text, mode text, region_label text, radius_meters int,
  severity text, title text, message text, channel text[], channel_notes jsonb, recipients_count int, estimated_count int, resumo jsonb, cancellation_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  return query select r.id, r.incident_id, r.created_at, r.sent_at, r.status, r.mode, r.region_label, r.radius_meters, r.severity, r.title, r.message,
    r.channel, r.channel_notes, r.recipients_count, r.estimated_count, public.sos_alerta_resumo(r.id), r.cancellation_reason
    from public.regional_alerts r order by r.created_at desc limit 100;
end $$;

-- Diagnóstico para a administração.
create or replace function public.sos_admin_diagnostico() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare horas int := coalesce((public._sos_cfg('localizacao_max_horas') #>> '{}')::int, 24); r jsonb;
begin
  if not public.sos_is_admin() then raise exception 'Acesso restrito à administração SOS.'; end if;
  select jsonb_build_object(
    'usuarios_com_aparelho', (select count(distinct user_id) from public.user_devices),
    'sem_permissao', (select count(distinct d.user_id) from public.user_devices d where d.notification_permission in ('denied','prompt','unknown')
                       and not exists (select 1 from public.user_devices x where x.user_id = d.user_id and x.notification_permission = 'granted' and x.active)),
    'sem_localizacao_recente', (select count(distinct d.user_id) from public.user_devices d left join public.user_locations l on l.user_id = d.user_id
                                 where l.user_id is null or l.captured_at < now() - make_interval(hours => horas) or l.permission_status <> 'granted'),
    'tokens_invalidos', (select count(*) from public.user_devices where invalidated_at is not null),
    'falhas_7_dias', (select count(*) from public.alert_deliveries where delivery_status = 'falhou' and created_at > now() - interval '7 days'),
    'alcancaveis', (select count(distinct d.user_id) from public.user_devices d join public.user_locations l on l.user_id = d.user_id
                     where d.active and d.push_token is not null and d.notification_permission = 'granted' and d.platform in ('android','ios')
                       and l.permission_status = 'granted' and l.captured_at >= now() - make_interval(hours => horas)
                       and coalesce((select p.push_enabled from public.user_alert_prefs p where p.user_id = d.user_id), true)),
    'por_plataforma', coalesce((select jsonb_object_agg(platform, n) from (select platform, count(*) n from public.user_devices where active group by platform) z), '{}'),
    'lista_sem_permissao', coalesce((select jsonb_agg(jsonb_build_object('codigo', 'U-' || upper(left(md5(d.user_id::text), 6)), 'plataforma', d.platform, 'permissao', d.notification_permission, 'visto', d.last_seen_at))
                             from (select distinct on (user_id) * from public.user_devices where notification_permission <> 'granted' order by user_id, last_seen_at desc limit 50) d), '[]'),
    'lista_tokens_invalidos', coalesce((select jsonb_agg(jsonb_build_object('codigo', 'U-' || upper(left(md5(user_id::text), 6)), 'plataforma', platform, 'motivo', invalid_reason, 'em', invalidated_at) order by invalidated_at desc)
                             from (select * from public.user_devices where invalidated_at is not null order by invalidated_at desc limit 50) z), '[]'),
    'lista_falhas', coalesce((select jsonb_agg(jsonb_build_object('alerta', alert_id, 'erro', error_message, 'em', created_at) order by created_at desc)
                             from (select * from public.alert_deliveries where delivery_status = 'falhou' order by created_at desc limit 50) z), '[]'),
    'modo', public._sos_modo(),
    'canais', (select jsonb_object_agg(chave, valor) from public.sos_config where chave in ('push_android','push_ios','sms','whatsapp','cell_broadcast')))
  into r;
  return r;
end $$;

-- ===================================================================== 10. Quem recebeu: tela do alerta e confirmações do aparelho
create or replace function public.sos_alerta_publico(_alerta uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'title', r.title, 'message', r.message, 'safety_instructions', r.safety_instructions, 'region_label', r.region_label,
         'severity', r.severity, 'status', r.status, 'sent_at', r.sent_at, 'mode', r.mode, 'cancellation_reason', r.cancellation_reason,
         'seguro', exists (select 1 from public.alert_deliveries x where x.alert_id = r.id and x.user_id = auth.uid() and x.marked_safe_at is not null))
    from public.regional_alerts r
   where r.id = _alerta and r.status in ('ENVIANDO','ENVIADO','CANCELADO')
     and (exists (select 1 from public.alert_deliveries x where x.alert_id = r.id and x.user_id = auth.uid()) or public.sos_is_admin())
$$;

-- O aparelho informa que recebeu (app aberto ou bandeja lida ao abrir) ou que a pessoa abriu o alerta.
create or replace function public.sos_marcar_entrega(_alerta uuid, _evento text, _entrega uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _evento not in ('entregue','aberto','seguro') then raise exception 'Evento inválido.'; end if;
  update public.alert_deliveries set
     delivery_status = case when _evento = 'seguro' then delivery_status
                            when _evento = 'aberto' and delivery_status in ('enviado','entregue','pendente','sem_push','teste_simulado') then 'aberto'
                            when _evento = 'entregue' and delivery_status in ('enviado','pendente','teste_simulado') then 'entregue' else delivery_status end,
     delivered_at = case when _evento in ('entregue','aberto') then coalesce(delivered_at, now()) else delivered_at end,
     opened_at = case when _evento = 'aberto' then coalesce(opened_at, now()) else opened_at end,
     marked_safe_at = case when _evento = 'seguro' then coalesce(marked_safe_at, now()) else marked_safe_at end
   where alert_id = _alerta and user_id = auth.uid() and (_entrega is null or id = _entrega);
end $$;

-- ===================================================================== 11. Funções do servidor de push (só service_role, usadas pela Edge Function)
create or replace function public.sos_srv_nivel(_uid uuid) returns text language sql stable security definer set search_path = public as $$ select public._sos_nivel(_uid) $$;

create or replace function public.sos_srv_pendentes(_alerta uuid, _limite int default 500) returns table (
  delivery_id uuid, platform text, token text, sound_enabled boolean, vibration_enabled boolean)
language sql security definer set search_path = public as $$
  update public.alert_deliveries x set attempts = x.attempts + 1
    from public.user_devices v
   where x.id in (select id from public.alert_deliveries where alert_id = _alerta and delivery_status = 'pendente' and attempts < 3 order by created_at limit _limite for update skip locked)
     and v.id = x.device_id
  returning x.id, v.platform, v.push_token,
    coalesce((select p.sound_enabled from public.user_alert_prefs p where p.user_id = x.user_id), true),
    coalesce((select p.vibration_enabled from public.user_alert_prefs p where p.user_id = x.user_id), true)
$$;

create or replace function public.sos_srv_resultado(_entrega uuid, _status text, _erro text, _provider_id text, _token_invalido boolean) returns void
language plpgsql security definer set search_path = public as $$
declare dev uuid;
begin
  if _status not in ('enviado','falhou','teste_simulado') then raise exception 'status inválido'; end if;
  update public.alert_deliveries set delivery_status = case when delivery_status in ('entregue','aberto') then delivery_status else _status end,
         sent_at = case when _status in ('enviado','teste_simulado') then now() else sent_at end,
         error_message = left(_erro, 300), provider_message_id = left(_provider_id, 200)
   where id = _entrega returning device_id into dev;
  -- Token inválido: o aparelho deixa de receber até registrar um token novo.
  if _token_invalido and dev is not null then
    update public.user_devices set active = false, invalidated_at = now(), invalid_reason = left(_erro, 300) where id = dev;
  end if;
end $$;

create or replace function public.sos_srv_finalizar(_alerta uuid) returns void
language sql security definer set search_path = public as $$
  update public.regional_alerts set status = 'ENVIADO', finished_at = now()
   where id = _alerta and status = 'ENVIANDO' and not exists (select 1 from public.alert_deliveries where alert_id = _alerta and delivery_status = 'pendente' and attempts < 3);
  update public.alert_deliveries set delivery_status = 'falhou', error_message = coalesce(error_message, 'Sem resposta após 3 tentativas')
   where alert_id = _alerta and delivery_status = 'pendente' and attempts >= 3;
$$;

-- Novo SOS: aparelhos dos administradores (uma vez por ocorrência).
create or replace function public.sos_srv_admins_para_avisar(_incidente uuid, _reporter uuid) returns table (device_id uuid, platform text, token text, risco boolean, modo text)
language plpgsql security definer set search_path = public as $$
begin
  update public.sos_incidents set admins_notified_at = now() where id = _incidente and reporter_id = _reporter and admins_notified_at is null;
  if not found then return; end if;
  return query select v.id, v.platform, v.push_token, i.immediate_life_risk, i.mode
    from public.user_devices v, public.sos_incidents i
   where i.id = _incidente and v.active and v.push_token is not null and v.platform in ('android','ios') and v.notification_permission = 'granted'
     and public._sos_nivel(v.user_id) in ('admin','superadmin');
end $$;

create or replace function public.sos_srv_meus_aparelhos(_uid uuid) returns table (device_id uuid, platform text, token text, sound_enabled boolean, vibration_enabled boolean)
language sql security definer set search_path = public as $$
  select v.id, v.platform, v.push_token,
    coalesce((select p.sound_enabled from public.user_alert_prefs p where p.user_id = _uid), true),
    coalesce((select p.vibration_enabled from public.user_alert_prefs p where p.user_id = _uid), true)
    from public.user_devices v where v.user_id = _uid and v.active and v.push_token is not null and v.platform in ('android','ios')
$$;
create or replace function public.sos_srv_invalidar(_dispositivo uuid, _erro text) returns void
language sql security definer set search_path = public as $$
  update public.user_devices set active = false, invalidated_at = now(), invalid_reason = left(_erro, 300) where id = _dispositivo
$$;
create or replace function public.sos_srv_teste_permitido(_uid uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.audit_logs where actor_id = _uid and action = 'teste_notificacao' and created_at > now() - interval '1 minute') then return false; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id) values (_uid, 'teste_notificacao', 'user_devices', _uid::text);
  return true;
end $$;

revoke execute on function public.sos_srv_nivel(uuid), public.sos_srv_pendentes(uuid, int), public.sos_srv_resultado(uuid, text, text, text, boolean),
  public.sos_srv_finalizar(uuid), public.sos_srv_admins_para_avisar(uuid, uuid), public.sos_srv_meus_aparelhos(uuid), public.sos_srv_invalidar(uuid, text),
  public.sos_srv_teste_permitido(uuid), public._sos_destinatarios(double precision, double precision, int), public._sos_cifrar(text), public._sos_decifrar(bytea),
  public._sos_auditar(text, text, text, jsonb, jsonb), public._sos_nivel(uuid) from public, anon, authenticated;

-- ===================================================================== 12. Superadministrador
create or replace function public.sos_super_operadores() returns table (user_id uuid, nome text, email text, nivel text, pode_ver_denunciante boolean, ativo boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sos_is_superadmin() then raise exception 'Somente o superadministrador.'; end if;
  return query select o.user_id, p.nome_chamada, p.email, o.nivel, o.pode_ver_denunciante, o.ativo, o.created_at
    from public.sos_operadores o left join public.perfis p on p.id = o.user_id order by o.created_at;
end $$;

create or replace function public.sos_super_definir_operador(_email text, _nivel text, _ver_denunciante boolean, _ativo boolean) returns void
language plpgsql security definer set search_path = public as $$
declare alvo uuid; antes jsonb;
begin
  if not public.sos_is_superadmin() then perform public.registrar_tentativa_negada('sos_super'); raise exception 'Somente o superadministrador.'; end if;
  select id into alvo from auth.users where lower(email) = lower(trim(_email));
  if alvo is null then raise exception 'Nenhuma conta com este e-mail.'; end if;
  if _nivel not in ('admin','superadmin') then raise exception 'Nível inválido.'; end if;
  select to_jsonb(o) into antes from public.sos_operadores o where o.user_id = alvo;
  insert into public.sos_operadores(user_id, nivel, pode_ver_denunciante, ativo, criado_por) values (alvo, _nivel, _ver_denunciante, _ativo, auth.uid())
  on conflict (user_id) do update set nivel = excluded.nivel, pode_ver_denunciante = excluded.pode_ver_denunciante, ativo = excluded.ativo;
  perform public._sos_auditar('operador_definido', 'sos_operadores', alvo::text, antes, jsonb_build_object('nivel', _nivel, 'ver_denunciante', _ver_denunciante, 'ativo', _ativo));
end $$;

create or replace function public.sos_super_config(_chave text, _valor jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare antes jsonb;
begin
  if not public.sos_is_superadmin() then perform public.registrar_tentativa_negada('sos_config'); raise exception 'Somente o superadministrador.'; end if;
  if _chave not in ('modo','localizacao_max_horas','limite_sos_10min','limite_sos_dia','push_android','push_ios','sms','whatsapp','cell_broadcast','retencao_dias') then raise exception 'Configuração desconhecida.'; end if;
  if _chave = 'modo' and _valor #>> '{}' not in ('teste','real') then raise exception 'Modo deve ser teste ou real.'; end if;
  -- Cell Broadcast continua desativado até existir a implementação oficial do gateway.
  if _chave = 'cell_broadcast' and coalesce((_valor ->> 'habilitado')::boolean, false) and coalesce(_valor ->> 'autorizacao_institucional', '') = '' then
    raise exception 'Cell Broadcast exige autorização institucional cadastrada.';
  end if;
  select valor into antes from public.sos_config where chave = _chave;
  insert into public.sos_config(chave, valor, atualizado_por, atualizado_em) values (_chave, _valor, auth.uid(), now())
  on conflict (chave) do update set valor = excluded.valor, atualizado_por = auth.uid(), atualizado_em = now();
  perform public._sos_auditar('config_alterada', 'sos_config', _chave, antes, _valor);
end $$;

-- ===================================================================== 13. LGPD: retenção
create or replace function public.sos_aplicar_retencao() returns jsonb
language plpgsql security definer set search_path = public as $$
declare cfg jsonb := coalesce(public._sos_cfg('retencao_dias'), '{}'); n1 int; n2 int; n3 int; n4 int;
begin
  if auth.uid() is not null and not public.sos_is_superadmin() then raise exception 'Somente o superadministrador.'; end if;
  -- Ocorrências antigas: some o vínculo com o denunciante, o telefone, os textos livres e a coordenada exata (fica ~1 km).
  update public.sos_incidents set reporter_contact_enc = null, description = null, notes = null, approximate_address = null,
         latitude = round(latitude::numeric, 2), longitude = round(longitude::numeric, 2), anonymized_at = now()
   where anonymized_at is null and ((status = 'REJEITADA' and created_at < now() - make_interval(days => coalesce((cfg ->> 'rejeitadas')::int, 180)))
      or created_at < now() - make_interval(days => coalesce((cfg ->> 'ocorrencias')::int, 730)));
  get diagnostics n1 = row_count;
  delete from public.sos_incident_attachments a using public.sos_incidents i where a.incident_id = i.id and i.anonymized_at is not null;
  delete from public.user_locations where captured_at < now() - make_interval(days => coalesce((cfg ->> 'localizacoes')::int, 30));
  get diagnostics n2 = row_count;
  delete from public.alert_deliveries where created_at < now() - make_interval(days => coalesce((cfg ->> 'entregas')::int, 365));
  get diagnostics n3 = row_count;
  delete from public.user_devices where active = false and last_seen_at < now() - interval '90 days';
  get diagnostics n4 = row_count;
  perform public._sos_auditar('retencao_aplicada', 'sos', null, null, jsonb_build_object('anonimizadas', n1, 'localizacoes', n2, 'entregas', n3, 'aparelhos', n4));
  return jsonb_build_object('anonimizadas', n1, 'localizacoes', n2, 'entregas', n3, 'aparelhos', n4);
end $$;
-- Sugestão (se o pg_cron estiver ativo): select cron.schedule('sos-retencao', '17 3 * * *', 'select public.sos_aplicar_retencao()');

-- Atualização em tempo real da Central SOS e do status para o denunciante.
do $$ begin
  begin execute 'alter publication supabase_realtime add table public.sos_incidents'; exception when others then null; end;
  begin execute 'alter publication supabase_realtime add table public.alert_deliveries'; exception when others then null; end;
end $$;

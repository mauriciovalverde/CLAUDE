-- CENTRAL DE DISPAROS WHATSAPP (WhatsApp Business Platform – Cloud API oficial)
-- Contatos com consentimento (LGPD), grupos internos de disparo (listas de destinatários, NÃO grupos do WhatsApp),
-- campanhas com modelos aprovados pela Meta, agendamento, fila de envio, webhooks de status, descadastro e auditoria.
--
-- Segurança:
--  * Tudo protegido por RLS. Só quem está em wa_operadores enxerga (acesso por convite do dono); o nível fica em wa_operadores:
--      leitura (1) = só vê · editor (2) = contatos, grupos, modelos e rascunhos · disparo (3) = confirma, cancela e reenvia.
--    dono (3) = você: único que concede acesso, altera configurações e lê os webhooks. Administradores NÃO têm acesso automático.
--  * O token da Meta NUNCA fica no banco nem no navegador: fica nos segredos das Edge Functions (WHATSAPP_TOKEN).
--  * Envio só para contato com consentimento "autorizado"; checado ao confirmar a campanha E de novo na hora do envio.
--  * Quem pede para sair (SAIR/PARAR/STOP...) vira "revogado" e entra na lista de supressão (hash do telefone),
--    que continua valendo mesmo se o contato for apagado e importado de novo.
--  * Um contato aparece no máximo uma vez por campanha (chave única campanha+contato e campanha+telefone).
--  * Envio sem confirmação da API (queda no meio) nunca é repetido automaticamente: vira falha "estado incerto".
set check_function_bodies = off;

-- ===================================================================== Utilidades
create or replace function public.wa_sem_acento(t text) returns text language sql immutable as $$
  select lower(trim(translate(coalesce(t, ''), 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')))
$$;

-- Telefone no formato internacional sem "+" (ex.: 5573991234567). Números brasileiros com 10/11 dígitos ganham o 55;
-- celular antigo com 8 dígitos (começando com 6–9) ganha o 9. Devolve null quando não dá para entender.
create or replace function public.wa_normalizar_telefone(t text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(t, ''), '\D', '', 'g');
begin
  if d like '00%' then d := substr(d, 3);
  elsif ltrim(coalesce(t, '')) like '+%' then   -- "+" = já vem com o código do país
    if d like '55%' and length(d) = 12 and substr(d, 5, 1) in ('6','7','8','9') then d := left(d, 4) || '9' || substr(d, 5); end if;
    if length(d) between 8 and 15 and left(d, 1) <> '0' and (d not like '55%' or length(d) in (12, 13)) then return d; end if;
    return null;
  end if;
  if length(d) in (10, 11) then d := ltrim(d, '0'); end if;
  if length(d) in (11, 12) and left(d, 1) = '0' then d := ltrim(d, '0'); end if;   -- 073 99123-4567 / 0 73 ...
  if length(d) in (10, 11) then d := '55' || d; end if;
  if d like '55%' and length(d) = 12 and substr(d, 5, 1) in ('6','7','8','9') then
    d := left(d, 4) || '9' || substr(d, 5);
  end if;
  if d like '55%' then
    if length(d) not in (12, 13) or substr(d, 3, 1) = '0' then return null; end if;
    return d;
  end if;
  if length(d) between 8 and 15 and left(d, 1) <> '0' then return d; end if;
  return null;
end $$;

create or replace function public.wa_hash(t text) returns text language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(coalesce(t, ''), 'sha256'), 'hex')
$$;

create or replace function public.wa_arr(j jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(trim(x)) filter (where trim(x) <> ''), '{}')
  from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end) x
$$;

create or replace function public.wa_etiquetas(e text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct t order by t), '{}')
  from (select left(lower(trim(x)), 40) t from unnest(coalesce(e, '{}')) x) s where t <> ''
$$;

-- ===================================================================== Permissões
create table if not exists public.wa_operadores (
  user_id uuid primary key,
  nivel text not null default 'editor',
  atualizado_por uuid,
  atualizado_em timestamptz not null default now()
);
alter table public.wa_operadores drop constraint if exists wa_operadores_user_id_fkey;
alter table public.wa_operadores drop constraint if exists wa_operadores_atualizado_por_fkey;
alter table public.wa_operadores drop constraint if exists wa_operadores_nivel_check;
alter table public.wa_operadores add constraint wa_operadores_nivel_check check (nivel in ('leitura','editor','disparo','dono'));
revoke all on public.wa_operadores from anon, authenticated;
grant select, insert, update, delete on public.wa_operadores to authenticated;
grant all on public.wa_operadores to service_role;
alter table public.wa_operadores enable row level security;

-- Acesso só por convite: quem não está em wa_operadores não vê nada (nem administradores).
-- O dono é cadastrado uma única vez pelo SQL Editor (veja docs/DISPAROS-WHATSAPP.md) e é o único que concede acesso.
create or replace function public.wa_e_dono(_uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select _uid is not null and exists (select 1 from public.wa_operadores o where o.user_id = _uid and o.nivel = 'dono')
$$;

create or replace function public.wa_nivel(_uid uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select case o.nivel when 'leitura' then 1 when 'editor' then 2 else 3 end from public.wa_operadores o where o.user_id = _uid), 0)
$$;

drop policy if exists "wa_op: equipe vê" on public.wa_operadores;
create policy "wa_op: equipe vê" on public.wa_operadores for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_op: admin gerencia" on public.wa_operadores;
drop policy if exists "wa_op: dono gerencia" on public.wa_operadores;
-- O dono concede e retira acessos, mas não cria outro dono nem mexe em quem é dono.
create policy "wa_op: dono gerencia" on public.wa_operadores for all
  using (public.wa_e_dono(auth.uid()) and nivel <> 'dono')
  with check (public.wa_e_dono(auth.uid()) and nivel <> 'dono');

-- ===================================================================== Auditoria
create table if not exists public.wa_auditoria (
  id bigint generated always as identity primary key,
  usuario_id uuid,
  acao text not null,
  entidade text,
  entidade_id text,
  detalhes jsonb,
  created_at timestamptz not null default now()
);
create index if not exists wa_auditoria_data on public.wa_auditoria (created_at desc);
revoke all on public.wa_auditoria from anon, authenticated;
grant select on public.wa_auditoria to authenticated;
grant all on public.wa_auditoria to service_role;
alter table public.wa_auditoria enable row level security;
drop policy if exists "wa_aud: equipe lê" on public.wa_auditoria;
create policy "wa_aud: equipe lê" on public.wa_auditoria for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_auditoria from authenticated, anon;

create or replace function public.wa_auditar(_acao text, _entidade text, _id text, _detalhes jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into public.wa_auditoria(usuario_id, acao, entidade, entidade_id, detalhes) values (auth.uid(), _acao, _entidade, _id, _detalhes)
$$;
revoke execute on function public.wa_auditar(text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.wa_exigir(_nivel int, _recurso text) returns void language plpgsql security definer set search_path = public as $$
begin
  if public.wa_nivel(auth.uid()) < _nivel then
    raise exception 'Sem permissão para esta ação na Central de Disparos.' using errcode = '42501';
  end if;
end $$;

-- Quem ganhou ou perdeu acesso fica na auditoria.
create or replace function public._wa_op_auditar() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.wa_auditar('acesso_removido', 'operador', old.user_id::text, jsonb_build_object('nivel', old.nivel));
    return old;
  end if;
  perform public.wa_auditar(case when tg_op = 'INSERT' then 'acesso_concedido' else 'acesso_alterado' end, 'operador', new.user_id::text,
    jsonb_build_object('nivel', new.nivel, 'antes', case when tg_op = 'UPDATE' then old.nivel end));
  return new;
end $$;
drop trigger if exists wa_op_auditar on public.wa_operadores;
create trigger wa_op_auditar after insert or update or delete on public.wa_operadores for each row execute function public._wa_op_auditar();

-- ===================================================================== Configuração (sem segredos)
create table if not exists public.wa_config (
  id int primary key default 1 check (id = 1),
  phone_number_id text check (phone_number_id ~ '^[0-9]{5,30}$'),
  waba_id text check (waba_id ~ '^[0-9]{5,30}$'),
  numero_exibicao text,
  nome_verificado text,
  qualidade text,
  limite_mensagens text,
  api_versao text not null default 'v21.0' check (api_versao ~ '^v[0-9]{2}\.[0-9]$'),
  fuso text not null default 'America/Bahia',
  idioma_padrao text not null default 'pt_BR',
  lote_por_execucao int not null default 40 check (lote_por_execucao between 1 and 200),
  max_tentativas int not null default 3 check (max_tentativas between 1 and 5),
  custo_marketing numeric(10,4) not null default 0.0625,
  custo_utilidade numeric(10,4) not null default 0.0068,
  custo_autenticacao numeric(10,4) not null default 0.0315,
  moeda text not null default 'USD',
  palavras_saida text[] not null default '{sair,parar,stop,cancelar,descadastrar,remover}',
  mensagem_saida text not null default 'Pronto! Você não vai mais receber mensagens do AMPARO por aqui. Se mudar de ideia, fale com a nossa equipe.',
  conectado_em timestamptz,
  ultimo_teste jsonb,
  atualizado_por uuid,
  atualizado_em timestamptz not null default now()
);
insert into public.wa_config (id) values (1) on conflict do nothing;
revoke all on public.wa_config from anon, authenticated;
grant select, update on public.wa_config to authenticated;
grant all on public.wa_config to service_role;
alter table public.wa_config enable row level security;
drop policy if exists "wa_cfg: equipe lê" on public.wa_config;
create policy "wa_cfg: equipe lê" on public.wa_config for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_cfg: admin altera" on public.wa_config;
drop policy if exists "wa_cfg: dono altera" on public.wa_config;
create policy "wa_cfg: dono altera" on public.wa_config for update using (public.wa_e_dono(auth.uid())) with check (public.wa_e_dono(auth.uid()));

create or replace function public._wa_cfg_guarda() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.atualizado_em := now();
  if current_setting('wa.interno', true) = '1' then return new; end if;
  new.atualizado_por := auth.uid();
  -- trocar número/conta exige novo teste de conexão
  if new.phone_number_id is distinct from old.phone_number_id or new.waba_id is distinct from old.waba_id or new.api_versao is distinct from old.api_versao then
    new.conectado_em := null; new.ultimo_teste := null; new.qualidade := null; new.nome_verificado := null; new.numero_exibicao := null; new.limite_mensagens := null;
  else
    new.conectado_em := old.conectado_em; new.ultimo_teste := old.ultimo_teste;
  end if;
  new.palavras_saida := public.wa_etiquetas(array(select public.wa_sem_acento(x) from unnest(new.palavras_saida) x));
  perform public.wa_auditar('config_alterada', 'config', '1', jsonb_build_object('phone_number_id', new.phone_number_id, 'waba_id', new.waba_id, 'api_versao', new.api_versao));
  return new;
end $$;
drop trigger if exists wa_cfg_guarda on public.wa_config;
create trigger wa_cfg_guarda before update on public.wa_config for each row execute function public._wa_cfg_guarda();

-- ===================================================================== Contatos
create table if not exists public.wa_contatos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 120),
  telefone text not null unique check (telefone ~ '^[1-9][0-9]{7,14}$'),
  cidade text check (length(cidade) <= 80),
  bairro text check (length(bairro) <= 80),
  uf text check (uf ~ '^[A-Z]{2}$'),
  categoria text check (length(categoria) <= 60),
  etiquetas text[] not null default '{}',
  origem text check (length(origem) <= 120),
  observacoes text check (length(observacoes) <= 1000),
  consentimento text not null default 'pendente' check (consentimento in ('pendente','autorizado','negado','revogado')),
  consentimento_em timestamptz,
  consentimento_origem text check (length(consentimento_origem) <= 200),
  consentimento_evidencia text check (length(consentimento_evidencia) <= 1000),
  descadastrado_em timestamptz,
  ultima_msg_recebida_em timestamptz,
  nome_perfil_whatsapp text,
  familia_id uuid references public.familias(id) on delete set null,
  criado_por uuid,
  created_at timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists wa_contatos_cidade on public.wa_contatos (public.wa_sem_acento(cidade));
create index if not exists wa_contatos_categoria on public.wa_contatos (categoria);
create index if not exists wa_contatos_consent on public.wa_contatos (consentimento);
create index if not exists wa_contatos_etiquetas on public.wa_contatos using gin (etiquetas);
create index if not exists wa_contatos_nome on public.wa_contatos (public.wa_sem_acento(nome));
revoke all on public.wa_contatos from anon, authenticated;
grant select, insert, update, delete on public.wa_contatos to authenticated;
grant all on public.wa_contatos to service_role;
alter table public.wa_contatos enable row level security;
drop policy if exists "wa_ct: equipe lê" on public.wa_contatos;
create policy "wa_ct: equipe lê" on public.wa_contatos for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_ct: editor cria" on public.wa_contatos;
create policy "wa_ct: editor cria" on public.wa_contatos for insert with check (public.wa_nivel(auth.uid()) >= 2);
drop policy if exists "wa_ct: editor altera" on public.wa_contatos;
create policy "wa_ct: editor altera" on public.wa_contatos for update using (public.wa_nivel(auth.uid()) >= 2) with check (public.wa_nivel(auth.uid()) >= 2);
drop policy if exists "wa_ct: editor apaga" on public.wa_contatos;
create policy "wa_ct: editor apaga" on public.wa_contatos for delete using (public.wa_nivel(auth.uid()) >= 2);

-- Histórico de consentimento (prova para a LGPD)
create table if not exists public.wa_consentimentos (
  id bigint generated always as identity primary key,
  contato_id uuid not null references public.wa_contatos(id) on delete cascade,
  situacao text not null check (situacao in ('pendente','autorizado','negado','revogado')),
  origem text,
  evidencia text,
  canal text not null default 'painel' check (canal in ('painel','importacao','whatsapp','api','mescla')),
  registrado_por uuid,
  created_at timestamptz not null default now()
);
create index if not exists wa_consent_contato on public.wa_consentimentos (contato_id, created_at desc);
revoke all on public.wa_consentimentos from anon, authenticated;
grant select on public.wa_consentimentos to authenticated;
grant all on public.wa_consentimentos to service_role;
alter table public.wa_consentimentos enable row level security;
drop policy if exists "wa_cs: equipe lê" on public.wa_consentimentos;
create policy "wa_cs: equipe lê" on public.wa_consentimentos for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_consentimentos from authenticated, anon;

-- Lista de supressão: quem pediu para sair. Guarda só o hash do telefone (sobrevive à exclusão do contato).
create table if not exists public.wa_supressao (
  telefone_hash text primary key,
  motivo text not null default 'descadastro',
  created_at timestamptz not null default now()
);
revoke all on public.wa_supressao from anon, authenticated;
grant select on public.wa_supressao to authenticated;
grant all on public.wa_supressao to service_role;
alter table public.wa_supressao enable row level security;
drop policy if exists "wa_sup: equipe lê" on public.wa_supressao;
create policy "wa_sup: equipe lê" on public.wa_supressao for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_supressao from authenticated, anon;

create or replace function public._wa_contato_guarda() returns trigger language plpgsql security definer set search_path = public as $$
declare tel text; canal text := coalesce(nullif(current_setting('wa.canal', true), ''), 'painel');
begin
  tel := public.wa_normalizar_telefone(new.telefone);
  if tel is null then raise exception 'Telefone inválido: %. Use DDD + número (ex.: 73 99123-4567).', new.telefone using errcode = '22023'; end if;
  new.telefone := tel;
  new.nome := left(regexp_replace(trim(new.nome), '\s+', ' ', 'g'), 120);
  if new.nome = '' then raise exception 'Informe o nome do contato.' using errcode = '22023'; end if;
  new.cidade := nullif(left(trim(new.cidade), 80), ''); new.bairro := nullif(left(trim(new.bairro), 80), '');
  new.uf := nullif(upper(trim(new.uf)), ''); new.categoria := nullif(left(trim(new.categoria), 60), '');
  new.etiquetas := public.wa_etiquetas(new.etiquetas);
  new.atualizado_em := now();
  if tg_op = 'INSERT' then
    new.criado_por := coalesce(new.criado_por, auth.uid()); new.created_at := now();
    -- quem já pediu para sair continua bloqueado, mesmo reimportado
    if exists (select 1 from public.wa_supressao s where s.telefone_hash = public.wa_hash(tel)) then
      new.consentimento := 'revogado'; new.descadastrado_em := coalesce(new.descadastrado_em, now());
      new.consentimento_origem := 'Lista de descadastro (pediu para sair anteriormente)';
    end if;
  else
    new.created_at := old.created_at; new.criado_por := old.criado_por;
    if coalesce(current_setting('wa.interno', true), '') <> '1' then
      new.ultima_msg_recebida_em := old.ultima_msg_recebida_em; new.nome_perfil_whatsapp := old.nome_perfil_whatsapp;
    end if;
  end if;
  if new.consentimento = 'autorizado' and (tg_op = 'INSERT' or old.consentimento <> 'autorizado') then
    if coalesce(trim(new.consentimento_origem), '') = '' then
      raise exception 'Para marcar como autorizado, informe a origem do consentimento (ex.: formulário de cadastro, evento, WhatsApp).' using errcode = '22023';
    end if;
    if tg_op = 'UPDATE' and old.consentimento = 'revogado' and length(coalesce(trim(new.consentimento_evidencia), '')) < 10 then
      raise exception 'Este contato pediu para sair. Só reative com uma nova autorização registrada (descreva a evidência).' using errcode = '22023';
    end if;
    new.consentimento_em := now(); new.descadastrado_em := null;
    if tg_op = 'UPDATE' and old.consentimento = 'revogado' then
      delete from public.wa_supressao where telefone_hash = public.wa_hash(new.telefone);
    end if;
  elsif new.consentimento = 'revogado' and (tg_op = 'INSERT' or old.consentimento <> 'revogado') then
    new.descadastrado_em := coalesce(new.descadastrado_em, now());
    insert into public.wa_supressao(telefone_hash, motivo) values (public.wa_hash(new.telefone), 'descadastro') on conflict do nothing;
  elsif tg_op = 'UPDATE' and new.consentimento = old.consentimento then
    new.consentimento_em := old.consentimento_em; new.descadastrado_em := old.descadastrado_em;
  end if;
  return new;
end $$;
drop trigger if exists wa_contato_guarda on public.wa_contatos;
create trigger wa_contato_guarda before insert or update on public.wa_contatos for each row execute function public._wa_contato_guarda();

create or replace function public._wa_contato_hist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.consentimento <> old.consentimento then
    insert into public.wa_consentimentos(contato_id, situacao, origem, evidencia, canal, registrado_por)
    values (new.id, new.consentimento, new.consentimento_origem, new.consentimento_evidencia,
            coalesce(nullif(current_setting('wa.canal', true), ''), 'painel'), auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists wa_contato_hist on public.wa_contatos;
create trigger wa_contato_hist after insert or update on public.wa_contatos for each row execute function public._wa_contato_hist();

-- ===================================================================== Grupos de disparo (listas internas)
create table if not exists public.wa_grupos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 2 and 100),
  descricao text check (length(descricao) <= 500),
  cor text not null default '#0868D0' check (cor ~ '^#[0-9A-Fa-f]{6}$'),
  origem text not null default 'manual' check (origem in ('manual','automatico','importado','duplicado')),
  criterio jsonb,
  criado_por uuid,
  created_at timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists wa_grupos_nome on public.wa_grupos (public.wa_sem_acento(nome));
revoke all on public.wa_grupos from anon, authenticated;
grant select, insert, update, delete on public.wa_grupos to authenticated;
grant all on public.wa_grupos to service_role;
alter table public.wa_grupos enable row level security;
drop policy if exists "wa_gr: equipe lê" on public.wa_grupos;
create policy "wa_gr: equipe lê" on public.wa_grupos for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_gr: editor gerencia" on public.wa_grupos;
create policy "wa_gr: editor gerencia" on public.wa_grupos for all using (public.wa_nivel(auth.uid()) >= 2) with check (public.wa_nivel(auth.uid()) >= 2);

create table if not exists public.wa_grupo_membros (
  grupo_id uuid not null references public.wa_grupos(id) on delete cascade,
  contato_id uuid not null references public.wa_contatos(id) on delete cascade,
  adicionado_por uuid,
  adicionado_em timestamptz not null default now(),
  primary key (grupo_id, contato_id)
);
create index if not exists wa_membros_contato on public.wa_grupo_membros (contato_id);
revoke all on public.wa_grupo_membros from anon, authenticated;
grant select, insert, update, delete on public.wa_grupo_membros to authenticated;
grant all on public.wa_grupo_membros to service_role;
alter table public.wa_grupo_membros enable row level security;
drop policy if exists "wa_gm: equipe lê" on public.wa_grupo_membros;
create policy "wa_gm: equipe lê" on public.wa_grupo_membros for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_gm: editor gerencia" on public.wa_grupo_membros;
create policy "wa_gm: editor gerencia" on public.wa_grupo_membros for all using (public.wa_nivel(auth.uid()) >= 2) with check (public.wa_nivel(auth.uid()) >= 2);

-- ===================================================================== Modelos de mensagem (templates)
create table if not exists public.wa_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 2 and 100),
  nome_meta text check (nome_meta ~ '^[a-z0-9_]+$' and length(nome_meta) <= 512),
  idioma text not null default 'pt_BR',
  categoria text not null default 'MARKETING' check (categoria in ('MARKETING','UTILITY','AUTHENTICATION')),
  cabecalho_tipo text not null default 'nenhum' check (cabecalho_tipo in ('nenhum','texto','imagem','video','documento')),
  cabecalho_texto text check (length(cabecalho_texto) <= 60),
  corpo text not null check (length(corpo) between 1 and 1024),
  rodape text check (length(rodape) <= 60),
  botoes jsonb not null default '[]',
  variaveis text[] not null default '{}',           -- {{1}} = variaveis[1], {{2}} = variaveis[2] ... (nome, primeiro_nome, cidade, bairro, categoria ou "fixo:texto")
  exemplos text[] not null default '{}',
  status_meta text not null default 'rascunho' check (status_meta in ('rascunho','pendente','aprovado','rejeitado','pausado','desativado')),
  meta_id text,
  motivo_meta text,
  sincronizado_em timestamptz,
  criado_por uuid,
  created_at timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists wa_modelos_meta on public.wa_modelos (nome_meta, idioma) where nome_meta is not null;
revoke all on public.wa_modelos from anon, authenticated;
grant select, insert, update, delete on public.wa_modelos to authenticated;
grant all on public.wa_modelos to service_role;
alter table public.wa_modelos enable row level security;
drop policy if exists "wa_md: equipe lê" on public.wa_modelos;
create policy "wa_md: equipe lê" on public.wa_modelos for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_md: editor gerencia" on public.wa_modelos;
create policy "wa_md: editor gerencia" on public.wa_modelos for all using (public.wa_nivel(auth.uid()) >= 2) with check (public.wa_nivel(auth.uid()) >= 2);

create or replace function public._wa_modelo_guarda() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.atualizado_em := now();
  if current_setting('wa.interno', true) = '1' then return new; end if;
  -- a situação na Meta só muda pela sincronização com a API (ninguém marca "aprovado" à mão)
  if tg_op = 'INSERT' then
    new.status_meta := 'rascunho'; new.meta_id := null; new.motivo_meta := null; new.sincronizado_em := null; new.criado_por := auth.uid();
  else
    new.status_meta := old.status_meta; new.meta_id := old.meta_id; new.motivo_meta := old.motivo_meta; new.sincronizado_em := old.sincronizado_em;
    new.criado_por := old.criado_por;
    if old.status_meta in ('aprovado','pendente') and (new.corpo <> old.corpo or new.nome_meta is distinct from old.nome_meta or new.idioma <> old.idioma
       or new.categoria <> old.categoria or new.cabecalho_tipo <> old.cabecalho_tipo) then
      raise exception 'Modelo já enviado à Meta: o texto aprovado não pode ser alterado aqui. Duplique o modelo e envie a nova versão para aprovação.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists wa_modelo_guarda on public.wa_modelos;
create trigger wa_modelo_guarda before insert or update on public.wa_modelos for each row execute function public._wa_modelo_guarda();

-- ===================================================================== Campanhas
create table if not exists public.wa_campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 3 and 120),
  tipo text not null default 'modelo' check (tipo in ('modelo','texto')),
  modelo_id uuid references public.wa_modelos(id) on delete restrict,
  texto text check (length(texto) <= 4096),
  variaveis text[] not null default '{}',
  midia_tipo text not null default 'nenhuma' check (midia_tipo in ('nenhuma','imagem','video','documento')),
  midia_url text check (midia_url ~ '^https://'),
  midia_nome text,
  selecao jsonb not null default '{"contatos":[],"grupos":[],"filtros":null,"excluir":[]}',
  status text not null default 'rascunho' check (status in ('rascunho','agendada','na_fila','enviando','pausada','concluida','cancelada')),
  agendada_para timestamptz,
  fuso text not null default 'America/Bahia',
  total_destinatarios int not null default 0,
  total_bloqueados int not null default 0,
  custo_estimado numeric(12,4),
  custo_efetivo numeric(12,4),
  moeda text not null default 'USD',
  observacao_sistema text,
  criado_por uuid,
  confirmada_por uuid,
  confirmada_em timestamptz,
  iniciada_em timestamptz,
  concluida_em timestamptz,
  cancelada_por uuid,
  cancelada_em timestamptz,
  created_at timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists wa_campanhas_status on public.wa_campanhas (status, agendada_para);
revoke all on public.wa_campanhas from anon, authenticated;
grant select, insert, update, delete on public.wa_campanhas to authenticated;
grant all on public.wa_campanhas to service_role;
alter table public.wa_campanhas enable row level security;
drop policy if exists "wa_cp: equipe lê" on public.wa_campanhas;
create policy "wa_cp: equipe lê" on public.wa_campanhas for select using (public.wa_nivel(auth.uid()) >= 1);
drop policy if exists "wa_cp: editor cria rascunho" on public.wa_campanhas;
create policy "wa_cp: editor cria rascunho" on public.wa_campanhas for insert with check (public.wa_nivel(auth.uid()) >= 2);
drop policy if exists "wa_cp: editor altera rascunho" on public.wa_campanhas;
create policy "wa_cp: editor altera rascunho" on public.wa_campanhas for update using (public.wa_nivel(auth.uid()) >= 2) with check (public.wa_nivel(auth.uid()) >= 2);
drop policy if exists "wa_cp: editor apaga rascunho" on public.wa_campanhas;
create policy "wa_cp: editor apaga rascunho" on public.wa_campanhas for delete using (public.wa_nivel(auth.uid()) >= 2 and status = 'rascunho');

create or replace function public._wa_campanha_guarda() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.atualizado_em := now();
  if current_setting('wa.interno', true) = '1' then return new; end if;
  -- pela API direta só se cria/edita RASCUNHO; confirmar, cancelar, reagendar etc. passam pelas funções (com permissão e auditoria)
  if tg_op = 'INSERT' then
    new.status := 'rascunho'; new.criado_por := auth.uid(); new.confirmada_por := null; new.confirmada_em := null;
    new.iniciada_em := null; new.concluida_em := null; new.cancelada_em := null; new.cancelada_por := null;
    new.total_destinatarios := 0; new.total_bloqueados := 0; new.custo_efetivo := null; new.observacao_sistema := null;
  else
    if old.status <> 'rascunho' then raise exception 'Só rascunhos podem ser editados. Use cancelar ou reagendar.' using errcode = '22023'; end if;
    new.status := 'rascunho'; new.criado_por := old.criado_por; new.created_at := old.created_at;
    new.confirmada_por := null; new.confirmada_em := null; new.total_destinatarios := 0; new.total_bloqueados := 0;
  end if;
  return new;
end $$;
drop trigger if exists wa_campanha_guarda on public.wa_campanhas;
create trigger wa_campanha_guarda before insert or update on public.wa_campanhas for each row execute function public._wa_campanha_guarda();

create table if not exists public.wa_destinatarios (
  id uuid primary key default gen_random_uuid(),
  campanha_id uuid not null references public.wa_campanhas(id) on delete cascade,
  contato_id uuid references public.wa_contatos(id) on delete set null,
  nome text,
  telefone text,
  status text not null default 'pendente' check (status in ('pendente','bloqueado','processando','enviado','entregue','lido','respondido','falhou','cancelado')),
  motivo text,
  wamid text unique,
  tentativas int not null default 0,
  proxima_tentativa_em timestamptz,
  erro_codigo int,
  erro_titulo text,
  enviado_em timestamptz,
  entregue_em timestamptz,
  lido_em timestamptz,
  respondido_em timestamptz,
  falhou_em timestamptz,
  custo numeric(10,4),
  categoria_cobranca text,
  created_at timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (campanha_id, contato_id),
  unique (campanha_id, telefone)
);
create index if not exists wa_dest_fila on public.wa_destinatarios (campanha_id, status, proxima_tentativa_em);
create index if not exists wa_dest_contato on public.wa_destinatarios (contato_id, enviado_em desc);
revoke all on public.wa_destinatarios from anon, authenticated;
grant select on public.wa_destinatarios to authenticated;
grant all on public.wa_destinatarios to service_role;
alter table public.wa_destinatarios enable row level security;
drop policy if exists "wa_ds: equipe lê" on public.wa_destinatarios;
create policy "wa_ds: equipe lê" on public.wa_destinatarios for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_destinatarios from authenticated, anon;

-- Ao excluir um contato (direito de eliminação), o histórico das campanhas perde nome e telefone
create or replace function public._wa_contato_excluido() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.wa_destinatarios set nome = '(contato excluído)', telefone = null,
    status = case when status = 'pendente' then 'cancelado' else status end
  where contato_id = old.id;
  return old;
end $$;
drop trigger if exists wa_contato_excluido on public.wa_contatos;
create trigger wa_contato_excluido before delete on public.wa_contatos for each row execute function public._wa_contato_excluido();

-- Registro de cada chamada à API (sem token)
create table if not exists public.wa_envios (
  id bigint generated always as identity primary key,
  destinatario_id uuid references public.wa_destinatarios(id) on delete set null,
  campanha_id uuid references public.wa_campanhas(id) on delete cascade,
  tentativa int,
  http_status int,
  sucesso boolean not null,
  wamid text,
  requisicao jsonb,
  resposta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists wa_envios_camp on public.wa_envios (campanha_id, created_at desc);
revoke all on public.wa_envios from anon, authenticated;
grant select on public.wa_envios to authenticated;
grant all on public.wa_envios to service_role;
alter table public.wa_envios enable row level security;
drop policy if exists "wa_ev: equipe lê" on public.wa_envios;
create policy "wa_ev: equipe lê" on public.wa_envios for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_envios from authenticated, anon;

-- Mensagens recebidas (respostas) e enviadas fora de campanha (confirmação de descadastro)
create table if not exists public.wa_mensagens (
  id bigint generated always as identity primary key,
  direcao text not null check (direcao in ('entrada','saida')),
  contato_id uuid references public.wa_contatos(id) on delete cascade,
  telefone_hash text,
  wamid text unique,
  contexto_wamid text,
  tipo text,
  texto text,
  campanha_id uuid references public.wa_campanhas(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists wa_msg_contato on public.wa_mensagens (contato_id, created_at desc);
revoke all on public.wa_mensagens from anon, authenticated;
grant select on public.wa_mensagens to authenticated;
grant all on public.wa_mensagens to service_role;
alter table public.wa_mensagens enable row level security;
drop policy if exists "wa_mg: equipe lê" on public.wa_mensagens;
create policy "wa_mg: equipe lê" on public.wa_mensagens for select using (public.wa_nivel(auth.uid()) >= 1);
revoke insert, update, delete on public.wa_mensagens from authenticated, anon;

-- Eventos brutos do webhook (apagados após 90 dias por wa_limpeza)
create table if not exists public.wa_webhook_eventos (
  id bigint generated always as identity primary key,
  recebido_em timestamptz not null default now(),
  payload jsonb not null,
  processado boolean not null default false,
  erro text
);
revoke all on public.wa_webhook_eventos from anon, authenticated;
grant select on public.wa_webhook_eventos to authenticated;
grant all on public.wa_webhook_eventos to service_role;
alter table public.wa_webhook_eventos enable row level security;
drop policy if exists "wa_wh: admin lê" on public.wa_webhook_eventos;
drop policy if exists "wa_wh: dono lê" on public.wa_webhook_eventos;
create policy "wa_wh: dono lê" on public.wa_webhook_eventos for select using (public.wa_e_dono(auth.uid()));
revoke insert, update, delete on public.wa_webhook_eventos from authenticated, anon;

-- Arquivos de mídia das campanhas: leitura pública (a Meta precisa baixar pelo link), gravação só da equipe.
insert into storage.buckets (id, name, public, file_size_limit)
values ('wa-midia', 'wa-midia', true, 16777216) on conflict (id) do nothing;
drop policy if exists "wa-midia: equipe envia" on storage.objects;
create policy "wa-midia: equipe envia" on storage.objects for insert with check (bucket_id = 'wa-midia' and public.wa_nivel(auth.uid()) >= 2);
drop policy if exists "wa-midia: equipe apaga" on storage.objects;
create policy "wa-midia: equipe apaga" on storage.objects for delete using (bucket_id = 'wa-midia' and public.wa_nivel(auth.uid()) >= 2);

-- ===================================================================== Filtros e seleção inteligente
-- _f: {busca, cidades[], bairros[], categorias[], etiquetas[], etiquetas_modo: 'qualquer'|'todas', grupos[], sem_grupo,
--      origens[], consentimento[], somente_elegiveis, criado_de, criado_ate}
create or replace function public.wa_filtrar(_f jsonb) returns setof uuid language plpgsql stable security definer set search_path = public as $$
declare
  b text := public.wa_sem_acento(_f->>'busca');
  bd text := nullif(regexp_replace(coalesce(_f->>'busca', ''), '\D', '', 'g'), '');
  cid text[] := array(select public.wa_sem_acento(x) from unnest(public.wa_arr(_f->'cidades')) x);
  bai text[] := array(select public.wa_sem_acento(x) from unnest(public.wa_arr(_f->'bairros')) x);
  cat text[] := public.wa_arr(_f->'categorias');
  eti text[] := public.wa_etiquetas(public.wa_arr(_f->'etiquetas'));
  gru uuid[] := public.wa_arr(_f->'grupos')::uuid[];
  ori text[] := public.wa_arr(_f->'origens');
  con text[] := public.wa_arr(_f->'consentimento');
begin
  if public.wa_nivel(auth.uid()) < 1 then return; end if;
  if _f is null or jsonb_typeof(_f) <> 'object' then _f := '{}'; end if;
  return query
  select c.id from public.wa_contatos c
  where (b = '' or public.wa_sem_acento(c.nome) like '%' || b || '%' or (bd is not null and length(bd) >= 3 and c.telefone like '%' || bd || '%')
         or public.wa_sem_acento(c.cidade) like '%' || b || '%' or public.wa_sem_acento(c.bairro) like '%' || b || '%'
         or public.wa_sem_acento(c.categoria) like '%' || b || '%' or exists (select 1 from unnest(c.etiquetas) e where e like '%' || b || '%'))
    and (cardinality(cid) = 0 or public.wa_sem_acento(c.cidade) = any (cid))
    and (cardinality(bai) = 0 or public.wa_sem_acento(c.bairro) = any (bai))
    and (cardinality(cat) = 0 or c.categoria = any (cat))
    and (cardinality(eti) = 0 or (case when _f->>'etiquetas_modo' = 'todas' then c.etiquetas @> eti else c.etiquetas && eti end))
    and (cardinality(gru) = 0 or exists (select 1 from public.wa_grupo_membros m where m.contato_id = c.id and m.grupo_id = any (gru)))
    and (coalesce((_f->>'sem_grupo')::boolean, false) = false or not exists (select 1 from public.wa_grupo_membros m where m.contato_id = c.id))
    and (cardinality(ori) = 0 or c.origem = any (ori))
    and (cardinality(con) = 0 or c.consentimento = any (con))
    and (coalesce((_f->>'somente_elegiveis')::boolean, false) = false or c.consentimento = 'autorizado')
    and (_f->>'criado_de' is null or c.created_at >= (_f->>'criado_de')::date)
    and (_f->>'criado_ate' is null or c.created_at < (_f->>'criado_ate')::date + 1);
end $$;

create or replace function public.wa_listar_contatos(_f jsonb, _limite int default 50, _offset int default 0, _ordem text default 'nome')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.wa_exigir(1, 'listar');
  with ids as (select id from public.wa_filtrar(_f) id),
  pag as (
    select c.* from public.wa_contatos c join ids on ids.id = c.id
    order by case when _ordem = 'recentes' then null else public.wa_sem_acento(c.nome) end,
             case when _ordem = 'recentes' then c.created_at end desc,
             case when _ordem = 'cidade' then public.wa_sem_acento(c.cidade) end, c.id
    limit least(greatest(_limite, 1), 500) offset greatest(_offset, 0))
  select jsonb_build_object(
    'total', (select count(*) from ids),
    'elegiveis', (select count(*) from ids join public.wa_contatos c on c.id = ids.id where c.consentimento = 'autorizado'),
    'linhas', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('grupos',
        coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'cor', g.cor) order by g.nome)
                  from public.wa_grupo_membros m join public.wa_grupos g on g.id = m.grupo_id where m.contato_id = p.id), '[]'))) from pag p), '[]'))
  into r;
  return r;
end $$;

create or replace function public.wa_ids_filtro(_f jsonb) returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.wa_filtrar(_f) id
$$;

create or replace function public.wa_opcoes_filtro() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.wa_exigir(1, 'opcoes');
  return jsonb_build_object(
    'cidades', coalesce((select jsonb_agg(jsonb_build_object('v', v, 'n', n) order by n desc, v) from (select min(cidade) v, count(*) n from public.wa_contatos where cidade is not null group by public.wa_sem_acento(cidade)) s), '[]'),
    'bairros', coalesce((select jsonb_agg(jsonb_build_object('v', v, 'n', n) order by n desc, v) from (select min(bairro) v, count(*) n from public.wa_contatos where bairro is not null group by public.wa_sem_acento(bairro)) s), '[]'),
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('v', categoria, 'n', n) order by n desc, categoria) from (select categoria, count(*) n from public.wa_contatos where categoria is not null group by categoria) s), '[]'),
    'etiquetas', coalesce((select jsonb_agg(jsonb_build_object('v', e, 'n', n) order by n desc, e) from (select e, count(*) n from public.wa_contatos, unnest(etiquetas) e group by e) s), '[]'),
    'origens', coalesce((select jsonb_agg(jsonb_build_object('v', origem, 'n', n) order by n desc, origem) from (select origem, count(*) n from public.wa_contatos where origem is not null group by origem) s), '[]'),
    'grupos', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'cor', g.cor, 'descricao', g.descricao, 'origem', g.origem, 'created_at', g.created_at, 'n', (select count(*) from public.wa_grupo_membros m where m.grupo_id = g.id)) order by g.nome) from public.wa_grupos g), '[]'));
end $$;

-- Público de uma campanha: {contatos[], grupos[], filtros: {...} | null, excluir[]} → um registro por contato (sem repetição)
create or replace function public.wa_resolver_publico(_sel jsonb)
returns table (contato_id uuid, elegivel boolean, motivo text) language plpgsql stable security definer set search_path = public as $$
begin
  if public.wa_nivel(auth.uid()) < 1 and coalesce(current_setting('wa.interno', true), '') <> '1' then return; end if;
  return query
  with base as (
    select x::uuid id from jsonb_array_elements_text(coalesce(_sel->'contatos', '[]')) x
    union
    select m.contato_id from public.wa_grupo_membros m where m.grupo_id = any (public.wa_arr(_sel->'grupos')::uuid[])
    union
    select f from public.wa_filtrar(_sel->'filtros') f where jsonb_typeof(_sel->'filtros') = 'object'
  )
  select c.id,
    c.consentimento = 'autorizado' and not exists (select 1 from public.wa_supressao s where s.telefone_hash = public.wa_hash(c.telefone)),
    case
      when exists (select 1 from public.wa_supressao s where s.telefone_hash = public.wa_hash(c.telefone)) or c.consentimento = 'revogado' then 'Pediu para sair (descadastrado)'
      when c.consentimento = 'negado' then 'Não autorizou receber mensagens'
      when c.consentimento = 'pendente' then 'Sem consentimento registrado'
      else null end
  from base join public.wa_contatos c on c.id = base.id
  where c.id <> all (public.wa_arr(_sel->'excluir')::uuid[]);
end $$;

create or replace function public.wa_contar_publico(_sel jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare bruto int; r jsonb;
begin
  perform public.wa_exigir(1, 'contar');
  select jsonb_array_length(coalesce(_sel->'contatos', '[]'))
       + (select count(*) from public.wa_grupo_membros m where m.grupo_id = any (public.wa_arr(_sel->'grupos')::uuid[]))
       + (case when jsonb_typeof(_sel->'filtros') = 'object' then (select count(*) from public.wa_filtrar(_sel->'filtros')) else 0 end)
  into bruto;
  select jsonb_build_object('selecionados', bruto, 'unicos', count(*), 'elegiveis', count(*) filter (where elegivel),
    'bloqueados', count(*) filter (where not elegivel),
    'motivos', coalesce((select jsonb_object_agg(m, n) from (select motivo m, count(*) n from public.wa_resolver_publico(_sel) where not elegivel group by motivo) s), '{}'))
  into r from public.wa_resolver_publico(_sel);
  return r;
end $$;

-- ===================================================================== Contatos: importação, massa, duplicados, consentimento
-- _linhas: [{nome, telefone, cidade, bairro, uf, categoria, etiquetas (texto "a, b" ou lista), origem, consentimento}]
-- _op: {origem, consentimento_padrao ('pendente'|'autorizado'), evidencia, grupo_id, atualizar_existentes}
create or replace function public.wa_importar_contatos(_linhas jsonb, _op jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l jsonb; i int := 0; tel text; nm text; cons text; eti text[]; cid uuid; existia boolean;
  ins int := 0; upd int := 0; ign int := 0; dup int := 0; sup int := 0; ngr int := 0;
  erros jsonb := '[]'; vistos text[] := '{}';
  grupo uuid := nullif(_op->>'grupo_id', '')::uuid;
  atualizar boolean := coalesce((_op->>'atualizar_existentes')::boolean, false);
  origem_padrao text := left(coalesce(nullif(trim(_op->>'origem'), ''), 'Importação'), 120);
  evid text := left(nullif(trim(_op->>'evidencia'), ''), 1000);
begin
  perform public.wa_exigir(2, 'importar');
  if jsonb_typeof(_linhas) <> 'array' then raise exception 'Formato inválido.'; end if;
  if jsonb_array_length(_linhas) > 2000 then raise exception 'Envie no máximo 2.000 linhas por vez.'; end if;
  perform set_config('wa.canal', 'importacao', true);
  for l in select * from jsonb_array_elements(_linhas) loop
    i := i + 1;
    tel := public.wa_normalizar_telefone(l->>'telefone');
    nm := nullif(left(regexp_replace(trim(coalesce(l->>'nome', '')), '\s+', ' ', 'g'), 120), '');
    if tel is null then ign := ign + 1; erros := erros || jsonb_build_object('linha', i, 'motivo', 'Telefone inválido: ' || coalesce(l->>'telefone', '(vazio)')); continue; end if;
    if tel = any (vistos) then dup := dup + 1; continue; end if;
    vistos := vistos || tel;
    nm := coalesce(nm, 'Contato ' || right(tel, 4));
    cons := lower(public.wa_sem_acento(coalesce(l->>'consentimento', '')));
    cons := case when cons in ('sim','s','autorizado','autorizou','yes','1','true','x') then 'autorizado'
                 when cons in ('nao','n','negado','no','0','false') then 'negado'
                 when cons in ('') then coalesce(nullif(_op->>'consentimento_padrao', ''), 'pendente') else 'pendente' end;
    if cons not in ('pendente','autorizado','negado') then cons := 'pendente'; end if;
    eti := case when jsonb_typeof(l->'etiquetas') = 'array' then public.wa_arr(l->'etiquetas') else string_to_array(coalesce(l->>'etiquetas', ''), ',') end;
    select id into cid from public.wa_contatos where telefone = tel;
    existia := found;
    if existia then
      if exists (select 1 from public.wa_contatos where id = cid and consentimento = 'revogado') then sup := sup + 1; end if;
      if atualizar then
        update public.wa_contatos c set
          nome = coalesce(nm, c.nome), cidade = coalesce(nullif(l->>'cidade', ''), c.cidade), bairro = coalesce(nullif(l->>'bairro', ''), c.bairro),
          uf = coalesce(nullif(l->>'uf', ''), c.uf), categoria = coalesce(nullif(l->>'categoria', ''), c.categoria),
          etiquetas = c.etiquetas || coalesce(eti, '{}'),
          -- a importação só pode subir de "pendente" para "autorizado"; nunca reativa quem saiu nem sobrepõe "negado"
          consentimento = case when c.consentimento = 'pendente' and cons in ('autorizado','negado') then cons else c.consentimento end,
          consentimento_origem = case when c.consentimento = 'pendente' and cons in ('autorizado','negado') then coalesce(nullif(l->>'origem', ''), origem_padrao) else c.consentimento_origem end,
          consentimento_evidencia = case when c.consentimento = 'pendente' and cons in ('autorizado','negado') then evid else c.consentimento_evidencia end
        where c.id = cid;
        upd := upd + 1;
      else
        dup := dup + 1;
      end if;
    else
      insert into public.wa_contatos(nome, telefone, cidade, bairro, uf, categoria, etiquetas, origem, consentimento, consentimento_origem, consentimento_evidencia)
      values (nm, tel, l->>'cidade', l->>'bairro', nullif(upper(left(l->>'uf', 2)), ''), l->>'categoria', coalesce(eti, '{}'),
              coalesce(nullif(left(l->>'origem', 120), ''), origem_padrao), cons,
              case when cons <> 'pendente' then coalesce(nullif(l->>'origem', ''), origem_padrao) end, case when cons <> 'pendente' then evid end)
      returning id into cid;
      if exists (select 1 from public.wa_contatos where id = cid and consentimento = 'revogado') then sup := sup + 1; end if;
      ins := ins + 1;
    end if;
    if grupo is not null then
      insert into public.wa_grupo_membros(grupo_id, contato_id, adicionado_por) values (grupo, cid, auth.uid()) on conflict do nothing;
      if found then ngr := ngr + 1; end if;
    end if;
  end loop;
  perform set_config('wa.canal', '', true);
  perform public.wa_auditar('contatos_importados', 'contatos', null, jsonb_build_object('origem', origem_padrao, 'linhas', i, 'inseridos', ins, 'atualizados', upd, 'ignorados', ign));
  return jsonb_build_object('recebidos', i, 'inseridos', ins, 'atualizados', upd, 'ja_existentes_ou_repetidos', dup, 'invalidos', ign,
                            'descadastrados', sup, 'adicionados_ao_grupo', ngr, 'erros', erros);
end $$;

-- Ações em massa: sobre os IDs informados OU sobre todos os contatos do filtro (quando _ids é null)
-- _acao: {tipo: 'add_etiqueta'|'remover_etiqueta'|'categoria'|'add_grupo'|'remover_grupo'|'excluir'|'consentimento', valor, grupo_id, origem, evidencia}
create or replace function public.wa_acao_em_massa(_ids uuid[], _filtros jsonb, _acao jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare alvo uuid[]; n int := 0; t text := _acao->>'tipo'; v text := nullif(trim(_acao->>'valor'), '');
begin
  perform public.wa_exigir(2, 'massa');
  alvo := coalesce(_ids, (select array_agg(id) from public.wa_filtrar(coalesce(_filtros, '{}')) id), '{}');
  if cardinality(alvo) = 0 then return 0; end if;
  if t = 'add_etiqueta' then
    update public.wa_contatos set etiquetas = etiquetas || array[v] where id = any (alvo); get diagnostics n = row_count;
  elsif t = 'remover_etiqueta' then
    update public.wa_contatos set etiquetas = array_remove(etiquetas, lower(v)) where id = any (alvo) and lower(v) = any (etiquetas); get diagnostics n = row_count;
  elsif t = 'categoria' then
    update public.wa_contatos set categoria = v where id = any (alvo); get diagnostics n = row_count;
  elsif t = 'add_grupo' then
    insert into public.wa_grupo_membros(grupo_id, contato_id, adicionado_por) select (_acao->>'grupo_id')::uuid, x, auth.uid() from unnest(alvo) x on conflict do nothing;
    get diagnostics n = row_count;
    update public.wa_grupos set atualizado_em = now() where id = (_acao->>'grupo_id')::uuid;
  elsif t = 'remover_grupo' then
    delete from public.wa_grupo_membros where grupo_id = (_acao->>'grupo_id')::uuid and contato_id = any (alvo); get diagnostics n = row_count;
  elsif t = 'consentimento' then
    if v not in ('autorizado','negado','revogado','pendente') then raise exception 'Situação inválida.'; end if;
    if v = 'autorizado' and length(coalesce(trim(_acao->>'origem'), '')) < 3 then raise exception 'Informe a origem da autorização.'; end if;
    -- autorização em massa nunca reativa quem pediu para sair
    update public.wa_contatos set consentimento = v, consentimento_origem = coalesce(nullif(_acao->>'origem', ''), consentimento_origem),
      consentimento_evidencia = coalesce(nullif(_acao->>'evidencia', ''), consentimento_evidencia)
    where id = any (alvo) and consentimento <> v and not (v = 'autorizado' and consentimento = 'revogado');
    get diagnostics n = row_count;
  elsif t = 'excluir' then
    delete from public.wa_contatos where id = any (alvo); get diagnostics n = row_count;
  else
    raise exception 'Ação desconhecida.';
  end if;
  perform public.wa_auditar('contatos_' || t, 'contatos', null, jsonb_build_object('quantidade', n, 'valor', v, 'grupo_id', _acao->>'grupo_id'));
  return n;
end $$;

-- Possíveis duplicados: mesmo número com/sem o 9 extra, ou mesmo nome na mesma cidade
create or replace function public.wa_possiveis_duplicados() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.wa_exigir(1, 'duplicados');
  return coalesce((select jsonb_agg(jsonb_build_object('motivo', motivo, 'a', to_jsonb(a), 'b', to_jsonb(b)))
    from (
      select distinct on (least(a.id, b.id), greatest(a.id, b.id))
        a, b, case when right(a.telefone, 8) = right(b.telefone, 8) and left(a.telefone, 4) = left(b.telefone, 4) then 'Mesmo número (com e sem o 9)' else 'Mesmo nome na mesma cidade' end motivo
      from public.wa_contatos a join public.wa_contatos b on a.id < b.id
       and ((left(a.telefone, 4) = left(b.telefone, 4) and right(a.telefone, 8) = right(b.telefone, 8))
         or (public.wa_sem_acento(a.nome) = public.wa_sem_acento(b.nome) and public.wa_sem_acento(a.cidade) = public.wa_sem_acento(b.cidade) and a.nome !~ '^Contato [0-9]{4}$'))
      limit 300) s), '[]');
end $$;

create or replace function public.wa_mesclar_contatos(_manter uuid, _remover uuid) returns void language plpgsql security definer set search_path = public as $$
declare a public.wa_contatos; b public.wa_contatos;
begin
  perform public.wa_exigir(2, 'mesclar');
  select * into a from public.wa_contatos where id = _manter; select * into b from public.wa_contatos where id = _remover;
  if a.id is null or b.id is null or a.id = b.id then raise exception 'Contatos inválidos.'; end if;
  insert into public.wa_grupo_membros(grupo_id, contato_id, adicionado_por) select grupo_id, a.id, auth.uid() from public.wa_grupo_membros where contato_id = b.id on conflict do nothing;
  perform set_config('wa.canal', 'mescla', true);
  update public.wa_contatos set
    cidade = coalesce(a.cidade, b.cidade), bairro = coalesce(a.bairro, b.bairro), uf = coalesce(a.uf, b.uf), categoria = coalesce(a.categoria, b.categoria),
    etiquetas = a.etiquetas || b.etiquetas, observacoes = left(concat_ws(' | ', a.observacoes, b.observacoes), 1000),
    -- prevalece a situação mais restritiva
    consentimento = case when 'revogado' in (a.consentimento, b.consentimento) then 'revogado' when 'negado' in (a.consentimento, b.consentimento) then 'negado'
                         when a.consentimento = 'autorizado' or b.consentimento = 'autorizado' then 'autorizado' else 'pendente' end,
    consentimento_origem = coalesce(a.consentimento_origem, b.consentimento_origem)
  where id = a.id;
  if 'revogado' in (a.consentimento, b.consentimento) then
    insert into public.wa_supressao(telefone_hash, motivo) values (public.wa_hash(b.telefone), 'descadastro') on conflict do nothing;
  end if;
  delete from public.wa_contatos where id = b.id;
  perform set_config('wa.canal', '', true);
  perform public.wa_auditar('contatos_mesclados', 'contatos', a.id::text, jsonb_build_object('removido', b.id));
end $$;

create or replace function public.wa_registrar_consentimento(_contato uuid, _situacao text, _origem text, _evidencia text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.wa_exigir(2, 'consentimento');
  if _situacao not in ('pendente','autorizado','negado','revogado') then raise exception 'Situação inválida.'; end if;
  update public.wa_contatos set consentimento = _situacao, consentimento_origem = nullif(trim(_origem), ''), consentimento_evidencia = nullif(trim(_evidencia), '')
  where id = _contato;
  if not found then raise exception 'Contato não encontrado.'; end if;
  perform public.wa_auditar('consentimento_' || _situacao, 'contato', _contato::text, jsonb_build_object('origem', _origem));
end $$;

-- ===================================================================== Grupos: automáticos e duplicação
create or replace function public.wa_grupos_automaticos(_campo text, _prefixo text default null) returns int
language plpgsql security definer set search_path = public as $$
declare r record; gid uuid; n int := 0; pre text;
begin
  perform public.wa_exigir(2, 'grupos_auto');
  if _campo not in ('cidade','bairro','categoria','etiqueta') then raise exception 'Campo inválido.'; end if;
  pre := coalesce(nullif(trim(_prefixo), ''), case _campo when 'cidade' then 'Contatos de' when 'bairro' then 'Bairro' when 'categoria' then 'Categoria:' else 'Etiqueta:' end);
  for r in
    select v, ids from (
      select min(case _campo when 'cidade' then c.cidade when 'bairro' then c.bairro || coalesce(' (' || c.cidade || ')', '') else c.categoria end) v, array_agg(c.id) ids
      from public.wa_contatos c where _campo <> 'etiqueta' and (case _campo when 'cidade' then c.cidade when 'bairro' then c.bairro else c.categoria end) is not null
      group by public.wa_sem_acento(case _campo when 'cidade' then c.cidade when 'bairro' then c.bairro || '|' || coalesce(c.cidade, '') else c.categoria end)
      union all
      select e, array_agg(c.id) from public.wa_contatos c, unnest(c.etiquetas) e where _campo = 'etiqueta' group by e
    ) s
  loop
    select id into gid from public.wa_grupos where public.wa_sem_acento(nome) = public.wa_sem_acento(left(pre || ' ' || r.v, 100));
    if gid is null then
      insert into public.wa_grupos(nome, origem, criterio, criado_por, descricao)
      values (left(pre || ' ' || r.v, 100), 'automatico', jsonb_build_object('campo', _campo, 'valor', r.v), auth.uid(), 'Criado automaticamente por ' || _campo)
      returning id into gid;
      n := n + 1;
    end if;
    insert into public.wa_grupo_membros(grupo_id, contato_id, adicionado_por) select gid, x, auth.uid() from unnest(r.ids) x on conflict do nothing;
  end loop;
  perform public.wa_auditar('grupos_automaticos', 'grupos', null, jsonb_build_object('campo', _campo, 'criados', n));
  return n;
end $$;

create or replace function public.wa_duplicar_grupo(_id uuid, _nome text) returns uuid language plpgsql security definer set search_path = public as $$
declare g public.wa_grupos; novo uuid;
begin
  perform public.wa_exigir(2, 'duplicar_grupo');
  select * into g from public.wa_grupos where id = _id;
  if g.id is null then raise exception 'Grupo não encontrado.'; end if;
  insert into public.wa_grupos(nome, descricao, cor, origem, criado_por) values (left(trim(_nome), 100), g.descricao, g.cor, 'duplicado', auth.uid()) returning id into novo;
  insert into public.wa_grupo_membros(grupo_id, contato_id, adicionado_por) select novo, contato_id, auth.uid() from public.wa_grupo_membros where grupo_id = _id;
  perform public.wa_auditar('grupo_duplicado', 'grupo', novo::text, jsonb_build_object('origem', _id));
  return novo;
end $$;

-- ===================================================================== Campanhas: confirmar, cancelar, reagendar, pausar, reenviar
create or replace function public.wa_preco(_categoria text) returns numeric language sql stable security definer set search_path = public as $$
  select case _categoria when 'MARKETING' then custo_marketing when 'UTILITY' then custo_utilidade when 'AUTHENTICATION' then custo_autenticacao else 0 end from public.wa_config where id = 1
$$;

create or replace function public.wa_confirmar_campanha(_id uuid, _agendar_para timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.wa_campanhas; m public.wa_modelos; cfg public.wa_config; ok int; bl int; quando timestamptz; st text;
begin
  perform public.wa_exigir(3, 'confirmar_campanha');
  select * into k from public.wa_campanhas where id = _id for update;
  if k.id is null then raise exception 'Campanha não encontrada.'; end if;
  if k.status <> 'rascunho' then raise exception 'Esta campanha já foi confirmada.'; end if;
  select * into cfg from public.wa_config where id = 1;
  if k.tipo = 'modelo' then
    select * into m from public.wa_modelos where id = k.modelo_id;
    if m.id is null then raise exception 'Escolha um modelo de mensagem.'; end if;
    if m.status_meta <> 'aprovado' or m.nome_meta is null then
      raise exception 'O modelo "%" não está aprovado pela Meta. Mensagens iniciadas pela empresa exigem modelo aprovado.', m.nome;
    end if;
    if m.cabecalho_tipo in ('imagem','video','documento') and (k.midia_url is null or k.midia_tipo <> case m.cabecalho_tipo when 'imagem' then 'imagem' when 'video' then 'video' else 'documento' end) then
      raise exception 'Este modelo exige um anexo do tipo %.', m.cabecalho_tipo;
    end if;
  elsif coalesce(trim(k.texto), '') = '' then
    raise exception 'Escreva a mensagem.';
  end if;
  quando := coalesce(_agendar_para, k.agendada_para);
  if quando is not null and quando < now() - interval '2 minutes' then raise exception 'A data do agendamento já passou.'; end if;
  if (quando is null or quando <= now() + interval '1 minute') and cfg.conectado_em is null then
    raise exception 'A conexão oficial com o WhatsApp ainda não foi testada com sucesso (Configurações do WhatsApp). Você pode agendar para depois ou salvar como rascunho.';
  end if;

  perform set_config('wa.interno', '1', true);
  insert into public.wa_destinatarios(campanha_id, contato_id, nome, telefone, status, motivo)
  select k.id, p.contato_id, c.nome, c.telefone, case when p.elegivel then 'pendente' else 'bloqueado' end, p.motivo
  from public.wa_resolver_publico(k.selecao) p join public.wa_contatos c on c.id = p.contato_id
  on conflict do nothing;
  select count(*) filter (where status = 'pendente'), count(*) filter (where status = 'bloqueado') into ok, bl from public.wa_destinatarios where campanha_id = k.id;
  if ok = 0 then raise exception 'Nenhum destinatário autorizado nesta seleção (% bloqueado(s) por falta de consentimento).', bl; end if;

  st := case when quando is not null and quando > now() + interval '1 minute' then 'agendada' else 'na_fila' end;
  update public.wa_campanhas set status = st, agendada_para = quando, confirmada_por = auth.uid(), confirmada_em = now(),
    total_destinatarios = ok, total_bloqueados = bl, moeda = cfg.moeda,
    custo_estimado = case when k.tipo = 'modelo' then ok * public.wa_preco(m.categoria) else 0 end
  where id = k.id;
  perform set_config('wa.interno', '', true);
  perform public.wa_auditar('campanha_confirmada', 'campanha', k.id::text, jsonb_build_object('nome', k.nome, 'destinatarios', ok, 'bloqueados', bl, 'status', st, 'agendada_para', quando));
  return jsonb_build_object('status', st, 'destinatarios', ok, 'bloqueados', bl);
end $$;

create or replace function public.wa_cancelar_campanha(_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare k public.wa_campanhas;
begin
  perform public.wa_exigir(3, 'cancelar_campanha');
  select * into k from public.wa_campanhas where id = _id for update;
  if k.status not in ('agendada','na_fila','enviando','pausada') then raise exception 'Esta campanha não pode mais ser cancelada.'; end if;
  perform set_config('wa.interno', '1', true);
  update public.wa_destinatarios set status = 'cancelado', motivo = 'Campanha cancelada', atualizado_em = now() where campanha_id = _id and status = 'pendente';
  update public.wa_campanhas set status = 'cancelada', cancelada_em = now(), cancelada_por = auth.uid() where id = _id;
  perform set_config('wa.interno', '', true);
  perform public.wa_auditar('campanha_cancelada', 'campanha', _id::text, jsonb_build_object('nome', k.nome, 'status_anterior', k.status));
end $$;

create or replace function public.wa_reagendar_campanha(_id uuid, _quando timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare k public.wa_campanhas;
begin
  perform public.wa_exigir(3, 'reagendar_campanha');
  select * into k from public.wa_campanhas where id = _id for update;
  if k.status not in ('agendada','pausada') and not (k.status = 'na_fila' and k.iniciada_em is null) then
    raise exception 'Só campanhas agendadas, pausadas ou ainda não iniciadas podem ser reagendadas.';
  end if;
  if _quando is null or _quando < now() + interval '1 minute' then raise exception 'Escolha uma data futura.'; end if;
  perform set_config('wa.interno', '1', true);
  update public.wa_campanhas set status = 'agendada', agendada_para = _quando where id = _id;
  perform set_config('wa.interno', '', true);
  perform public.wa_auditar('campanha_reagendada', 'campanha', _id::text, jsonb_build_object('de', k.agendada_para, 'para', _quando));
end $$;

create or replace function public.wa_pausar_campanha(_id uuid, _pausar boolean) returns void language plpgsql security definer set search_path = public as $$
declare k public.wa_campanhas;
begin
  perform public.wa_exigir(3, 'pausar_campanha');
  select * into k from public.wa_campanhas where id = _id for update;
  perform set_config('wa.interno', '1', true);
  if _pausar and k.status in ('na_fila','enviando','agendada') then
    update public.wa_campanhas set status = 'pausada' where id = _id;
  elsif not _pausar and k.status = 'pausada' then
    update public.wa_campanhas set status = case when k.agendada_para is not null and k.agendada_para > now() then 'agendada' else 'na_fila' end where id = _id;
  else raise exception 'Situação da campanha não permite esta ação.'; end if;
  perform set_config('wa.interno', '', true);
  perform public.wa_auditar(case when _pausar then 'campanha_pausada' else 'campanha_retomada' end, 'campanha', _id::text, null);
end $$;

-- Erros da Cloud API que valem nova tentativa (instabilidade/limite). Os demais são definitivos.
create or replace function public.wa_erro_retentavel(_codigo int) returns boolean language sql immutable as $$
  select _codigo in (1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056, 133004) or _codigo between 500 and 599
$$;

create or replace function public.wa_reenviar_falhas(_id uuid) returns int language plpgsql security definer set search_path = public as $$
declare k public.wa_campanhas; n int;
begin
  perform public.wa_exigir(3, 'reenviar_falhas');
  select * into k from public.wa_campanhas where id = _id for update;
  if k.status not in ('concluida','enviando','pausada') then raise exception 'Só é possível reenviar falhas de campanhas já iniciadas.'; end if;
  perform set_config('wa.interno', '1', true);
  -- só falhas temporárias e de contatos que continuam autorizados; "estado incerto" (-1) nunca volta sozinho para não duplicar
  update public.wa_destinatarios d set status = 'pendente', motivo = 'Nova tentativa solicitada', proxima_tentativa_em = null, tentativas = 0, falhou_em = null
  from public.wa_contatos c
  where d.campanha_id = _id and d.status = 'falhou' and d.wamid is null and c.id = d.contato_id and c.consentimento = 'autorizado'
    and public.wa_erro_retentavel(coalesce(d.erro_codigo, 0));
  get diagnostics n = row_count;
  if n > 0 then update public.wa_campanhas set status = 'na_fila', concluida_em = null where id = _id; end if;
  perform set_config('wa.interno', '', true);
  perform public.wa_auditar('campanha_reenvio_falhas', 'campanha', _id::text, jsonb_build_object('quantidade', n));
  return n;
end $$;

-- ===================================================================== Fila de envio (só para o servidor / Edge Function com service_role)
create or replace function public.wa_proximo_lote(_limite int default 40) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform set_config('wa.interno', '1', true);
  update public.wa_campanhas set status = 'na_fila' where status = 'agendada' and agendada_para <= now();
  update public.wa_campanhas set status = 'enviando', iniciada_em = coalesce(iniciada_em, now()) where status = 'na_fila';
  -- queda no meio de um envio: não repete automaticamente (poderia duplicar)
  update public.wa_destinatarios set status = 'falhou', erro_codigo = -1, falhou_em = now(),
    motivo = 'Envio interrompido sem resposta da API. Confira no WhatsApp antes de tentar de novo.'
  where status = 'processando' and atualizado_em < now() - interval '10 minutes';
  -- bloqueio automático de quem perdeu a autorização depois da confirmação
  update public.wa_destinatarios d set status = 'bloqueado', motivo = 'Consentimento retirado antes do envio', atualizado_em = now()
  from public.wa_campanhas k where k.id = d.campanha_id and k.status = 'enviando' and d.status = 'pendente'
    and (d.contato_id is null or not exists (select 1 from public.wa_contatos c where c.id = d.contato_id and c.consentimento = 'autorizado')
         or exists (select 1 from public.wa_supressao s where s.telefone_hash = public.wa_hash(d.telefone)));
  -- texto livre só dentro da janela de 24 h aberta pelo próprio contato (regra da Meta)
  update public.wa_destinatarios d set status = 'bloqueado', motivo = 'Fora da janela de 24 h: texto livre só pode ir para quem escreveu nas últimas 24 h. Use um modelo aprovado.', atualizado_em = now()
  from public.wa_campanhas k, public.wa_contatos c
  where k.id = d.campanha_id and c.id = d.contato_id and k.status = 'enviando' and k.tipo = 'texto' and d.status = 'pendente'
    and (c.ultima_msg_recebida_em is null or c.ultima_msg_recebida_em < now() - interval '24 hours' + interval '5 minutes');
  with lote as (
    select d.id from public.wa_destinatarios d join public.wa_campanhas k on k.id = d.campanha_id
    where k.status = 'enviando' and d.status = 'pendente' and (d.proxima_tentativa_em is null or d.proxima_tentativa_em <= now())
    order by k.iniciada_em, d.created_at limit least(greatest(_limite, 1), 200)
    for update of d skip locked),
  marc as (
    update public.wa_destinatarios d set status = 'processando', tentativas = d.tentativas + 1, atualizado_em = now()
    from lote where d.id = lote.id returning d.*)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', marc.id, 'campanha_id', marc.campanha_id, 'tentativa', marc.tentativas, 'telefone', c.telefone,
    'contato', jsonb_build_object('nome', c.nome, 'cidade', c.cidade, 'bairro', c.bairro, 'categoria', c.categoria, 'uf', c.uf),
    'campanha', jsonb_build_object('tipo', k.tipo, 'texto', k.texto, 'variaveis', k.variaveis, 'midia_tipo', k.midia_tipo, 'midia_url', k.midia_url, 'midia_nome', k.midia_nome),
    'modelo', case when m.id is null then null else jsonb_build_object('nome_meta', m.nome_meta, 'idioma', m.idioma, 'categoria', m.categoria, 'corpo', m.corpo,
              'variaveis', m.variaveis, 'cabecalho_tipo', m.cabecalho_tipo, 'cabecalho_texto', m.cabecalho_texto) end)), '[]')
  into r
  from marc join public.wa_campanhas k on k.id = marc.campanha_id join public.wa_contatos c on c.id = marc.contato_id
  left join public.wa_modelos m on m.id = k.modelo_id;
  return r;
end $$;

create or replace function public.wa_registrar_envio(_dest uuid, _ok boolean, _wamid text, _http int, _req jsonb, _resp jsonb, _erro_codigo int, _erro_titulo text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.wa_destinatarios; cfg public.wa_config; ret boolean;
begin
  perform set_config('wa.interno', '1', true);
  select * into d from public.wa_destinatarios where id = _dest for update;
  if d.id is null then return; end if;
  select * into cfg from public.wa_config where id = 1;
  insert into public.wa_envios(destinatario_id, campanha_id, tentativa, http_status, sucesso, wamid, requisicao, resposta)
  values (d.id, d.campanha_id, d.tentativas, _http, _ok, _wamid, _req, _resp);
  if _ok then
    update public.wa_destinatarios set status = 'enviado', wamid = _wamid, enviado_em = now(), motivo = null, erro_codigo = null, erro_titulo = null, atualizado_em = now() where id = d.id;
  else
    ret := public.wa_erro_retentavel(coalesce(_erro_codigo, 0)) and d.tentativas < cfg.max_tentativas;
    update public.wa_destinatarios set
      status = case when ret then 'pendente' else 'falhou' end,
      proxima_tentativa_em = case when ret then now() + (interval '1 minute' * power(4, d.tentativas)) end,
      falhou_em = case when ret then null else now() end,
      erro_codigo = _erro_codigo, erro_titulo = left(_erro_titulo, 300),
      motivo = case when ret then 'Falha temporária; nova tentativa automática' else left(coalesce(_erro_titulo, 'Falha no envio'), 300) end,
      atualizado_em = now()
    where id = d.id;
    -- 131050: a pessoa bloqueou mensagens de marketing da empresa no WhatsApp → respeita como descadastro
    if _erro_codigo = 131050 and d.contato_id is not null then
      perform set_config('wa.canal', 'whatsapp', true);
      update public.wa_contatos set consentimento = 'revogado', consentimento_origem = 'WhatsApp: a pessoa optou por não receber marketing (erro 131050)'
      where id = d.contato_id and consentimento <> 'revogado';
    end if;
  end if;
end $$;

create or replace function public.wa_finalizar_campanhas() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('wa.interno', '1', true);
  update public.wa_campanhas k set status = 'concluida', concluida_em = now(),
    custo_efetivo = (select sum(custo) from public.wa_destinatarios d where d.campanha_id = k.id)
  where k.status = 'enviando' and not exists (select 1 from public.wa_destinatarios d where d.campanha_id = k.id and d.status in ('pendente','processando'));
  get diagnostics n = row_count;
  return n;
end $$;

-- ===================================================================== Webhook (status e respostas)
create or replace function public.wa_webhook_status(_wamid text, _status text, _ts timestamptz, _erro_codigo int, _erro_titulo text, _custo numeric, _categoria text)
returns void language plpgsql security definer set search_path = public as $$
declare ordem int := case _status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end;
begin
  perform set_config('wa.interno', '1', true);
  update public.wa_destinatarios d set
    status = case
      when _status = 'failed' then 'falhou'
      when d.status in ('respondido','falhou') then d.status
      when ordem > (case d.status when 'enviado' then 1 when 'entregue' then 2 when 'lido' then 3 else 0 end)
        then case _status when 'sent' then 'enviado' when 'delivered' then 'entregue' when 'read' then 'lido' else d.status end
      else d.status end,
    enviado_em = coalesce(d.enviado_em, case when ordem >= 1 then _ts end),
    entregue_em = coalesce(d.entregue_em, case when ordem >= 2 then _ts end),
    lido_em = coalesce(d.lido_em, case when ordem >= 3 then _ts end),
    falhou_em = case when _status = 'failed' then _ts else d.falhou_em end,
    erro_codigo = case when _status = 'failed' then _erro_codigo else d.erro_codigo end,
    erro_titulo = case when _status = 'failed' then left(_erro_titulo, 300) else d.erro_titulo end,
    motivo = case when _status = 'failed' then left(coalesce(_erro_titulo, 'Falha informada pelo WhatsApp'), 300) else d.motivo end,
    custo = coalesce(_custo, d.custo), categoria_cobranca = coalesce(_categoria, d.categoria_cobranca),
    atualizado_em = now()
  where d.wamid = _wamid;
  if _status = 'failed' and _erro_codigo = 131050 then
    perform set_config('wa.canal', 'whatsapp', true);
    update public.wa_contatos c set consentimento = 'revogado', consentimento_origem = 'WhatsApp: a pessoa optou por não receber marketing (erro 131050)'
    from public.wa_destinatarios d where d.wamid = _wamid and c.id = d.contato_id and c.consentimento <> 'revogado';
  end if;
end $$;

-- Mensagem recebida: registra, abre a janela de 24 h, marca "respondido" e trata pedido de descadastro.
create or replace function public.wa_webhook_mensagem(_telefone text, _wamid text, _tipo text, _texto text, _contexto text, _nome_perfil text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare tel text := public.wa_normalizar_telefone(_telefone); c public.wa_contatos; cfg public.wa_config; dest public.wa_destinatarios; sair boolean := false; palavra text;
begin
  perform set_config('wa.interno', '1', true);
  select * into cfg from public.wa_config where id = 1;
  select * into c from public.wa_contatos where telefone = tel;
  if c.id is null and tel like '55%' and length(tel) = 12 then
    select * into c from public.wa_contatos where telefone = left(tel, 4) || '9' || substr(tel, 5);
  end if;
  palavra := public.wa_sem_acento(regexp_replace(coalesce(_texto, ''), '[^[:alnum:][:space:]]', '', 'g'));
  sair := palavra = any (cfg.palavras_saida);
  -- resposta a uma campanha: pelo contexto (mensagem citada) ou o envio mais recente dos últimos 7 dias
  if _contexto is not null then select * into dest from public.wa_destinatarios where wamid = _contexto; end if;
  if dest.id is null and c.id is not null then
    select * into dest from public.wa_destinatarios where contato_id = c.id and enviado_em > now() - interval '7 days' order by enviado_em desc limit 1;
  end if;
  insert into public.wa_mensagens(direcao, contato_id, telefone_hash, wamid, contexto_wamid, tipo, texto, campanha_id)
  values ('entrada', c.id, public.wa_hash(tel), _wamid, _contexto, _tipo, left(_texto, 4096), dest.campanha_id) on conflict (wamid) do nothing;
  if not found then return jsonb_build_object('duplicada', true); end if;
  if c.id is not null then
    update public.wa_contatos set ultima_msg_recebida_em = now(), nome_perfil_whatsapp = coalesce(left(_nome_perfil, 120), nome_perfil_whatsapp) where id = c.id;
  end if;
  if dest.id is not null then
    update public.wa_destinatarios set status = 'respondido', respondido_em = coalesce(respondido_em, now()), atualizado_em = now() where id = dest.id and status <> 'falhou';
  end if;
  if sair then
    insert into public.wa_supressao(telefone_hash, motivo) values (public.wa_hash(tel), 'descadastro') on conflict do nothing;
    if c.id is not null then
      perform set_config('wa.canal', 'whatsapp', true);
      update public.wa_contatos set consentimento = 'revogado', consentimento_origem = 'Pedido de descadastro pelo WhatsApp: "' || left(_texto, 40) || '"',
        consentimento_evidencia = 'Mensagem ' || _wamid where id = c.id and consentimento <> 'revogado';
    end if;
  end if;
  return jsonb_build_object('contato_id', c.id, 'descadastro', sair, 'mensagem_saida', case when sair then cfg.mensagem_saida end);
end $$;

create or replace function public.wa_registrar_saida(_telefone text, _wamid text, _texto text) returns void language sql security definer set search_path = public as $$
  insert into public.wa_mensagens(direcao, contato_id, telefone_hash, wamid, tipo, texto)
  values ('saida', (select id from public.wa_contatos where telefone = public.wa_normalizar_telefone(_telefone)), public.wa_hash(public.wa_normalizar_telefone(_telefone)), _wamid, 'text', left(_texto, 4096))
  on conflict (wamid) do nothing
$$;

create or replace function public.wa_marcar_conexao(_ok boolean, _info jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('wa.interno', '1', true);
  update public.wa_config set
    conectado_em = case when _ok then now() else null end, ultimo_teste = _info || jsonb_build_object('em', now(), 'ok', _ok),
    numero_exibicao = coalesce(_info->>'display_phone_number', numero_exibicao), nome_verificado = coalesce(_info->>'verified_name', nome_verificado),
    qualidade = coalesce(_info->>'quality_rating', qualidade), limite_mensagens = coalesce(_info->>'messaging_limit_tier', limite_mensagens)
  where id = 1;
end $$;

-- Atualiza a situação dos modelos a partir da lista da Meta: [{name, language, status, category, id, rejected_reason}]
create or replace function public.wa_sincronizar_modelos(_lista jsonb) returns int language plpgsql security definer set search_path = public as $$
declare t jsonb; n int := 0; v_corpo text;
begin
  perform set_config('wa.interno', '1', true);
  for t in select * from jsonb_array_elements(_lista) loop
    v_corpo := (select x->>'text' from jsonb_array_elements(t->'components') x where x->>'type' = 'BODY' limit 1);
    update public.wa_modelos set
      status_meta = case upper(t->>'status') when 'APPROVED' then 'aprovado' when 'PENDING' then 'pendente' when 'REJECTED' then 'rejeitado'
                     when 'PAUSED' then 'pausado' when 'DISABLED' then 'desativado' else 'pendente' end,
      meta_id = t->>'id', motivo_meta = nullif(t->>'rejected_reason', 'NONE'), sincronizado_em = now(),
      categoria = coalesce(nullif(upper(t->>'category'), ''), categoria), corpo = coalesce(v_corpo, wa_modelos.corpo)
    where nome_meta = t->>'name' and idioma = t->>'language';
    if not found and upper(t->>'status') = 'APPROVED' and v_corpo is not null then
      insert into public.wa_modelos(nome, nome_meta, idioma, categoria, corpo, status_meta, meta_id, sincronizado_em, cabecalho_tipo, variaveis)
      values (left(t->>'name', 100), t->>'name', t->>'language', coalesce(upper(t->>'category'), 'MARKETING'), left(v_corpo, 1024), 'aprovado', t->>'id', now(),
        coalesce((select case x->>'format' when 'IMAGE' then 'imagem' when 'VIDEO' then 'video' when 'DOCUMENT' then 'documento' when 'TEXT' then 'texto' end
                  from jsonb_array_elements(t->'components') x where x->>'type' = 'HEADER' limit 1), 'nenhum'),
        array(select 'primeiro_nome' from generate_series(1, (select count(*) from regexp_matches(v_corpo, '\{\{[0-9]+\}\}', 'g'))::int)))
      on conflict do nothing;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.wa_modelo_enviado(_id uuid, _meta_id text, _status text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('wa.interno', '1', true);
  update public.wa_modelos set meta_id = _meta_id, status_meta = case upper(_status) when 'APPROVED' then 'aprovado' when 'REJECTED' then 'rejeitado' else 'pendente' end, sincronizado_em = now() where id = _id;
end $$;

create or replace function public.wa_limpeza() returns void language sql security definer set search_path = public as $$
  delete from public.wa_webhook_eventos where recebido_em < now() - interval '90 days';
  delete from public.wa_envios where created_at < now() - interval '365 days';
$$;

-- ===================================================================== Painel e relatórios
create or replace function public.wa_stats_central() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.wa_exigir(1, 'painel');
  return jsonb_build_object(
    'contatos', (select count(*) from public.wa_contatos),
    'autorizados', (select count(*) from public.wa_contatos where consentimento = 'autorizado'),
    'pendentes', (select count(*) from public.wa_contatos where consentimento = 'pendente'),
    'descadastrados', (select count(*) from public.wa_contatos where consentimento = 'revogado'),
    'negados', (select count(*) from public.wa_contatos where consentimento = 'negado'),
    'grupos', (select count(*) from public.wa_grupos),
    'modelos_aprovados', (select count(*) from public.wa_modelos where status_meta = 'aprovado'),
    'campanhas', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.wa_campanhas group by status) s),
    'mensagens', (select jsonb_build_object(
        'solicitadas', count(*) filter (where status <> 'bloqueado'),
        'enviadas', count(*) filter (where enviado_em is not null),
        'entregues', count(*) filter (where entregue_em is not null),
        'lidas', count(*) filter (where lido_em is not null),
        'respondidas', count(*) filter (where respondido_em is not null),
        'falhas', count(*) filter (where status = 'falhou'),
        'bloqueadas', count(*) filter (where status = 'bloqueado'),
        'custo', coalesce(sum(custo), 0)) from public.wa_destinatarios),
    'descadastros_30d', (select count(*) from public.wa_consentimentos where situacao = 'revogado' and created_at > now() - interval '30 days'),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'enviadas', e, 'entregues', en, 'lidas', l, 'falhas', f) order by dia) from (
        select date_trunc('day', coalesce(enviado_em, falhou_em))::date dia, count(*) filter (where enviado_em is not null) e,
          count(*) filter (where entregue_em is not null) en, count(*) filter (where lido_em is not null) l, count(*) filter (where status = 'falhou') f
        from public.wa_destinatarios where coalesce(enviado_em, falhou_em) > now() - interval '30 days' group by 1) s), '[]'),
    'conectado', (select conectado_em is not null from public.wa_config where id = 1));
end $$;

create or replace function public.wa_relatorio_campanhas(_de date default null, _ate date default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.wa_exigir(1, 'relatorio');
  return coalesce((select jsonb_agg(r order by r->>'criada_em' desc) from (
    select jsonb_build_object('id', k.id, 'nome', k.nome, 'status', k.status, 'tipo', k.tipo, 'criada_em', k.created_at, 'agendada_para', k.agendada_para,
      'iniciada_em', k.iniciada_em, 'concluida_em', k.concluida_em, 'modelo', m.nome, 'moeda', k.moeda,
      'custo_estimado', k.custo_estimado, 'custo_efetivo', coalesce(k.custo_efetivo, (select sum(custo) from public.wa_destinatarios d where d.campanha_id = k.id)),
      'solicitadas', count(d.id) filter (where d.status not in ('bloqueado','cancelado')),
      'bloqueadas', count(d.id) filter (where d.status = 'bloqueado'),
      'canceladas', count(d.id) filter (where d.status = 'cancelado'),
      'pendentes', count(d.id) filter (where d.status in ('pendente','processando')),
      'enviadas', count(d.id) filter (where d.enviado_em is not null),
      'entregues', count(d.id) filter (where d.entregue_em is not null),
      'lidas', count(d.id) filter (where d.lido_em is not null),
      'respondidas', count(d.id) filter (where d.respondido_em is not null),
      'falhas', count(d.id) filter (where d.status = 'falhou')) r
    from public.wa_campanhas k left join public.wa_modelos m on m.id = k.modelo_id left join public.wa_destinatarios d on d.campanha_id = k.id
    where (_de is null or k.created_at >= _de) and (_ate is null or k.created_at < _ate + 1)
    group by k.id, m.nome) s), '[]');
end $$;

-- ===================================================================== Permissões de execução
-- (as permissões de cada tabela ficam logo após a criação dela, antes do RLS)
do $$
declare f text;
begin
  -- funções da fila e do webhook: só o servidor (service_role)
  foreach f in array array['wa_proximo_lote(integer)','wa_registrar_envio(uuid,boolean,text,integer,jsonb,jsonb,integer,text)','wa_finalizar_campanhas()',
    'wa_webhook_status(text,text,timestamptz,integer,text,numeric,text)','wa_webhook_mensagem(text,text,text,text,text,text)','wa_registrar_saida(text,text,text)',
    'wa_marcar_conexao(boolean,jsonb)','wa_sincronizar_modelos(jsonb)','wa_modelo_enviado(uuid,text,text)','wa_limpeza()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- funções da equipe: só usuários logados (a permissão fina é checada dentro de cada uma)
  foreach f in array array['wa_filtrar(jsonb)','wa_listar_contatos(jsonb,integer,integer,text)','wa_ids_filtro(jsonb)','wa_opcoes_filtro()','wa_resolver_publico(jsonb)',
    'wa_contar_publico(jsonb)','wa_importar_contatos(jsonb,jsonb)','wa_acao_em_massa(uuid[],jsonb,jsonb)','wa_possiveis_duplicados()','wa_mesclar_contatos(uuid,uuid)',
    'wa_registrar_consentimento(uuid,text,text,text)','wa_grupos_automaticos(text,text)','wa_duplicar_grupo(uuid,text)','wa_confirmar_campanha(uuid,timestamptz)',
    'wa_cancelar_campanha(uuid)','wa_reagendar_campanha(uuid,timestamptz)','wa_pausar_campanha(uuid,boolean)','wa_reenviar_falhas(uuid)',
    'wa_stats_central()','wa_relatorio_campanhas(date,date)','wa_nivel(uuid)','wa_e_dono(uuid)','wa_exigir(integer,text)','wa_preco(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- ===================================================================== Agendamento automático (opcional, recomendado)
-- Sem isto, a fila anda enquanto alguém da equipe estiver com a Central de Disparos aberta.
-- Com pg_cron + pg_net, o servidor processa a fila a cada minuto, mesmo com o painel fechado.
-- Troque <PROJETO> e <SEGREDO> (o mesmo valor do segredo WA_CRON_SECRET da Edge Function) e rode uma vez:
--
--   create extension if not exists pg_cron; create extension if not exists pg_net;
--   select cron.schedule('wa-processar-fila', '* * * * *', $c$
--     select net.http_post(url := 'https://<PROJETO>.supabase.co/functions/v1/wa-api',
--       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<SEGREDO>'),
--       body := '{"acao":"processar"}'::jsonb) $c$);
--   select cron.schedule('wa-limpeza', '17 3 * * *', 'select public.wa_limpeza()');

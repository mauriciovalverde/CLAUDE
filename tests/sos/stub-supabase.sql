-- Esqueleto mínimo do Supabase/Lovable Cloud para testar o módulo SOS num Postgres local (NÃO rodar no banco real).
create extension if not exists pgcrypto schema public;
create schema if not exists extensions;
drop extension if exists pgcrypto; create extension pgcrypto schema extensions;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
grant usage on schema public, extensions to anon, authenticated, service_role;
create schema if not exists auth; grant usage on schema auth to anon, authenticated, service_role;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
create table if not exists auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant select on auth.users to service_role;
create schema if not exists storage; grant usage on schema storage to anon, authenticated, service_role;
create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant select, insert on storage.objects to authenticated;
do $$ begin create type public.app_role as enum ('admin','equipe','familia','profissional'); exception when duplicate_object then null; end $$;
create table if not exists public.perfis (id uuid primary key references auth.users(id), nome_chamada text, email text, telefone text);
create table if not exists public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), role public.app_role);
create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create table if not exists public.notificacoes (id uuid primary key default gen_random_uuid(), user_id uuid, titulo text, mensagem text, link text, categoria text, lida boolean default false, created_at timestamptz default now());
create table if not exists public.logs_admin (id uuid primary key default gen_random_uuid(), autor_id uuid, acao text, alvo text, detalhes text, created_at timestamptz default now());
create or replace function public.registrar_tentativa_negada(_recurso text) returns void language plpgsql security definer set search_path = public as $$
begin if auth.uid() is null then return; end if; insert into public.logs_admin(autor_id, acao, alvo) values (auth.uid(), 'acesso_negado', left(_recurso, 80)); end $$;
do $$ begin create publication supabase_realtime; exception when duplicate_object then null; end $$;
grant select on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

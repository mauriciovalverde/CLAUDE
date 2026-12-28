-- Fator Político: esquema inicial
create extension if not exists pg_trgm;
create extension if not exists unaccent;

-- unaccent não é IMMUTABLE; este invólucro permite usá-la em colunas geradas e índices.
create or replace function sem_acento(t text) returns text
  language sql immutable parallel safe strict as $$ select public.unaccent('public.unaccent', t) $$;

-- ───────── Configuração, segurança e operação ─────────
create table configuracoes (chave text primary key, valor jsonb not null, atualizado_em timestamptz not null default now());
create table segredos (chave text primary key, valor_cifrado text not null, atualizado_em timestamptz not null default now());

create table imagens (
  id bigint generated always as identity primary key,
  arquivo text not null, largura int not null, altura int not null, bytes int not null,
  variantes jsonb not null default '{}', dhash text, sha256 text not null unique,
  titulo text not null, alt text not null default '', legenda text not null default '',
  credito text not null, origem text not null default '', origem_url text,
  licenca text not null, restricoes text not null default '', autorizada boolean not null default false,
  ilustracao_ia boolean not null default false, personalidades text[] not null default '{}',
  acontecimento text not null default '', categoria_id bigint,
  busca tsvector generated always as (to_tsvector('portuguese', sem_acento(titulo||' '||alt||' '||legenda||' '||acontecimento))) stored,
  criado_em timestamptz not null default now(), criado_por bigint);
create index on imagens using gin (busca);

create table autores (
  id bigint generated always as identity primary key, nome text not null, slug text not null unique,
  tipo text not null default 'pessoa' check (tipo in ('pessoa','redacao')),
  cargo text not null default '', bio text not null default '', foto_id bigint references imagens on delete set null,
  colunista boolean not null default false, redes jsonb not null default '{}', ativo boolean not null default true);

create table usuarios (
  id bigint generated always as identity primary key, nome text not null, email text not null unique, senha_hash text not null,
  papel text not null check (papel in ('proprietario','administrador','editor_chefe','jornalista','colunista','revisor','comercial','analista')),
  autor_id bigint references autores on delete set null, totp_cifrado text, totp_ativo boolean not null default false, totp_ultimo bigint not null default 0,
  ativo boolean not null default true, falhas int not null default 0, bloqueado_ate timestamptz,
  criado_em timestamptz not null default now(), ultimo_acesso timestamptz);
create table sessoes (
  token_hash text primary key, usuario_id bigint not null references usuarios on delete cascade,
  mfa_ok boolean not null default false, agente text not null default '',
  criado_em timestamptz not null default now(), expira_em timestamptz not null);
create index on sessoes (usuario_id);

create table auditoria (id bigint generated always as identity primary key, quando timestamptz not null default now(),
  usuario_id bigint references usuarios on delete set null, usuario_nome text not null default 'sistema',
  acao text not null, alvo text not null default '', detalhe jsonb not null default '{}');
create index on auditoria (quando desc);
create table erros_sistema (id bigint generated always as identity primary key, quando timestamptz not null default now(),
  origem text not null, mensagem text not null, detalhe text not null default '');
create index on erros_sistema (quando desc);
create table alertas (id bigint generated always as identity primary key, quando timestamptz not null default now(),
  tipo text not null, titulo text not null, detalhe text not null default '', link text, chave text unique, lido boolean not null default false);
create table limites (chave text primary key, n int not null, expira_em timestamptz not null);

create table fila (
  id bigint generated always as identity primary key, tipo text not null, grupo text not null default 'geral', dados jsonb not null default '{}',
  chave text, status text not null default 'pendente' check (status in ('pendente','rodando','concluido','falhou','cancelado')),
  prioridade int not null default 5, tentativas int not null default 0, max_tentativas int not null default 3,
  executar_em timestamptz not null default now(), bloqueado_ate timestamptz, erro text,
  criado_em timestamptz not null default now(), terminado_em timestamptz);
create unique index fila_chave_ativa on fila (chave) where status in ('pendente','rodando');
create index fila_proximos on fila (grupo, prioridade, executar_em) where status = 'pendente';

-- ───────── Taxonomia ─────────
create table categorias (
  id bigint generated always as identity primary key, nome text not null, slug text not null unique,
  pai_id bigint references categorias on delete set null, descricao text not null default '',
  ordem int not null default 100, no_menu boolean not null default true, ativo boolean not null default true,
  modo text check (modo in ('manual','semi','automatico')), patrocinador text not null default '');
alter table imagens add foreign key (categoria_id) references categorias on delete set null;
create table tags (id bigint generated always as identity primary key, nome text not null, slug text not null unique);

create table entidades (
  id bigint generated always as identity primary key, nome text not null, slug text not null,
  tipo text not null check (tipo in ('personagem','instituicao','partido','assunto','projeto-de-lei','processo','empresa','municipio','estado')),
  apelidos text[] not null default '{}', descricao text not null default '', corpo_md text not null default '',
  cronologia jsonb not null default '[]', documentos jsonb not null default '[]', faq jsonb not null default '[]',
  imagem_id bigint references imagens on delete set null, modo text check (modo in ('manual','semi','automatico')),
  verificada_em timestamptz, verificada_por bigint references usuarios on delete set null,
  criado_em timestamptz not null default now(), unique (tipo, slug));

-- ───────── Radar ─────────
create table fontes (
  id bigint generated always as identity primary key, nome text not null, site text not null, url text not null,
  categoria text not null default 'Política',
  metodo text not null check (metodo in ('rss','sitemap','api_ibge','api_camara_votacoes','manual')),
  tipo text not null check (tipo in ('oficial','agencia_publica','imprensa')),
  permissao text not null check (permissao in ('titulo_link','trecho','texto_integral')),
  licenca text not null default '', observacao text not null default '',
  intervalo_min int not null default 10 check (intervalo_min >= 1), prioridade int not null default 5 check (prioridade between 1 and 10),
  concorrente boolean not null default false, ativo boolean not null default false,
  modo text check (modo in ('manual','semi','automatico')), seletor_texto text not null default '',
  etag text, modificado_em text, ultima_verificacao timestamptz, proxima_verificacao timestamptz not null default now(),
  ultimo_ok boolean, ultimo_erro text, falhas_seguidas int not null default 0, total_itens int not null default 0,
  criado_em timestamptz not null default now());
create table fonte_verificacoes (id bigint generated always as identity primary key, fonte_id bigint not null references fontes on delete cascade,
  quando timestamptz not null default now(), ok boolean not null, http int, novos int not null default 0, lidos int not null default 0, ms int not null default 0, erro text);
create index on fonte_verificacoes (fonte_id, quando desc);

create table pautas (
  id bigint generated always as identity primary key, titulo text not null, resumo text not null default '',
  categoria_id bigint references categorias on delete set null,
  status text not null default 'nova' check (status in ('nova','em_producao','produzida','descartada')),
  pontuacao int not null default 0, motivos jsonb not null default '[]', urgente boolean not null default false,
  sensibilidades text[] not null default '{}', total_itens int not null default 0, total_fontes int not null default 0,
  tem_oficial boolean not null default false, inicio_em timestamptz not null, ultimo_em timestamptz not null,
  criado_em timestamptz not null default now());
create index on pautas (status, pontuacao desc); create index on pautas (ultimo_em desc);
create table itens (
  id bigint generated always as identity primary key, fonte_id bigint not null references fontes on delete cascade,
  url text not null unique, titulo text not null, resumo text not null default '', texto text not null default '',
  publicado_em timestamptz not null, data_estimada boolean not null default false, coletado_em timestamptz not null default now(), assinatura text not null,
  alterado_em timestamptz, titulo_anterior text, retratacao boolean not null default false,
  pauta_id bigint references pautas on delete set null, entidades text[] not null default '{}',
  busca tsvector generated always as (to_tsvector('portuguese', sem_acento(titulo||' '||resumo))) stored);
create index on itens (pauta_id); create index on itens (publicado_em desc); create index on itens (fonte_id, publicado_em desc);
create index on itens using gin (busca);

-- ───────── Matérias ─────────
create table materias (
  id bigint generated always as identity primary key, pauta_id bigint references pautas on delete set null,
  tipo text not null default 'noticia' check (tipo in ('noticia','reportagem','analise','opiniao','editorial','patrocinado','checagem')),
  status text not null default 'rascunho' check (status in ('rascunho','aprovacao','agendada','publicada','rejeitada','excluida')),
  status_anterior text, titulo text not null, subtitulo text not null default '', titulo_seo text not null default '', meta_descricao text not null default '',
  slug text not null, categoria_id bigint not null references categorias, subcategoria_id bigint references categorias on delete set null,
  autor_id bigint not null references autores, corpo_md text not null default '', corpo_html text not null default '',
  o_fator text not null default '', faq jsonb not null default '[]',
  palavra_chave text not null default '', palavras_secundarias text[] not null default '{}', intencao text not null default '',
  imagem_id bigint references imagens on delete set null, urgente boolean not null default false, especial boolean not null default false,
  patrocinador text not null default '', origem text not null default 'humana' check (origem in ('humana','ia')), revisada_por_humano boolean not null default false,
  minutos int not null default 1, seo_pontos int not null default 0, seo_detalhe jsonb not null default '[]',
  verificacao jsonb not null default '{}', motivos_revisao text[] not null default '{}',
  motivo_rejeicao text not null default '', alerta_fonte text not null default '',
  criada_em timestamptz not null default now(), editada_em timestamptz not null default now(),
  publicada_em timestamptz, atualizada_em timestamptz, agendada_para timestamptz, excluida_em timestamptz,
  criado_por bigint references usuarios on delete set null, aprovado_por bigint references usuarios on delete set null,
  busca tsvector generated always as (setweight(to_tsvector('portuguese', sem_acento(titulo)),'A') || setweight(to_tsvector('portuguese', sem_acento(subtitulo)),'B') || setweight(to_tsvector('portuguese', sem_acento(corpo_md)),'C')) stored,
  constraint publicada_tem_data check (status <> 'publicada' or publicada_em is not null));
create unique index materias_slug on materias (slug);
create index on materias (status, publicada_em desc); create index on materias (categoria_id, publicada_em desc) where status='publicada';
create index on materias (autor_id, publicada_em desc) where status='publicada';
create index on materias using gin (busca); create index on materias using gin (titulo gin_trgm_ops);
create table materia_versoes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  quando timestamptz not null default now(), usuario_nome text not null default 'sistema', dados jsonb not null);
create index on materia_versoes (materia_id, quando desc);
create table materia_fontes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  item_id bigint references itens on delete set null, veiculo text not null, titulo text not null, url text not null, unique (materia_id, url));
create index on materia_fontes (item_id);
create table afirmacoes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  codigo text not null, texto text not null, trecho_fonte text not null, url text not null, veiculo text not null,
  confere boolean not null, usada boolean not null default false);
create index on afirmacoes (materia_id);
create table materia_tags (materia_id bigint references materias on delete cascade, tag_id bigint references tags on delete cascade, primary key (materia_id, tag_id));
create index on materia_tags (tag_id);
create table materia_entidades (materia_id bigint references materias on delete cascade, entidade_id bigint references entidades on delete cascade, primary key (materia_id, entidade_id));
create index on materia_entidades (entidade_id);
create table correcoes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  quando timestamptz not null default now(), motivo text not null, responsavel text not null);
create table redirecionamentos (de text primary key, para text not null, criado_em timestamptz not null default now());
create table manchetes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  canal text not null check (canal in ('jornalistica','pesquisa','discover','social','notificacao')), texto text not null,
  nota int not null default 0, detalhe jsonb not null default '[]', em_teste boolean not null default false,
  impressoes int not null default 0, cliques int not null default 0, unique (materia_id, canal));
create table capa (secao text not null check (secao in ('manchete','secundarias')), posicao int not null,
  materia_id bigint not null unique references materias on delete cascade, primary key (secao, posicao));
create table distribuicoes (id bigint generated always as identity primary key, materia_id bigint not null references materias on delete cascade,
  canal text not null, conteudo text not null, status text not null default 'pronto' check (status in ('pronto','enviando','enviado','falhou')),
  erro text, enviado_em timestamptz, unique (materia_id, canal));

create table videos (id bigint generated always as identity primary key, titulo text not null, youtube_id text not null unique, descricao text not null default '',
  materia_id bigint references materias on delete set null, categoria_id bigint references categorias on delete set null, duracao_s int, publicado_em timestamptz not null default now(), ativo boolean not null default true);

-- ───────── Linha de produção e IA ─────────
create table execucoes (id bigint generated always as identity primary key, pauta_id bigint not null references pautas on delete cascade,
  materia_id bigint references materias on delete set null, modo text not null check (modo in ('manual','semi','automatico')),
  status text not null default 'rodando' check (status in ('rodando','aguardando','concluida','falhou','cancelada')),
  iniciado_por text not null default 'sistema', criado_em timestamptz not null default now(), terminado_em timestamptz);
create index on execucoes (criado_em desc); create index on execucoes (pauta_id);
create table etapas (id bigint generated always as identity primary key, execucao_id bigint not null references execucoes on delete cascade,
  nome text not null, ordem int not null, status text not null default 'pendente' check (status in ('pendente','rodando','aguardando','concluida','falhou')),
  inicio timestamptz, fim timestamptz, custo_usd numeric(12,6) not null default 0, tentativas int not null default 0,
  erro text, saida jsonb, unique (execucao_id, nome));
create table ia_chamadas (id bigint generated always as identity primary key, quando timestamptz not null default now(), tarefa text not null,
  provedor text not null, modelo text not null, execucao_id bigint references execucoes on delete set null, materia_id bigint references materias on delete set null,
  tokens_entrada int not null default 0, tokens_saida int not null default 0, tokens_cache int not null default 0,
  custo_usd numeric(12,6) not null default 0, reservado_usd numeric(12,6) not null default 0, ms int not null default 0,
  status text not null default 'ok' check (status in ('reservada','ok','erro')), erro text);
create index on ia_chamadas (quando desc);
create table ia_cache (chave text primary key, tarefa text not null, resposta jsonb not null, provedor text not null, modelo text not null, execucao_id bigint references execucoes on delete set null, criado_em timestamptz not null default now());
create table ia_pedidos (id bigint generated always as identity primary key, chave text not null unique, tarefa text not null, execucao_id bigint references execucoes on delete cascade,
  prompt text not null, status text not null default 'aberto' check (status in ('aberto','respondido')), criado_em timestamptz not null default now(), respondido_em timestamptz);

-- ───────── Audiência, público e comercial ─────────
create table visitas (id text primary key, quando timestamptz not null default now(), caminho text not null, materia_id bigint references materias on delete cascade,
  visitante text not null, origem text not null default 'direto', referencia text not null default '', dispositivo text not null default 'computador',
  segundos int not null default 0, rolagem int not null default 0, visto_em timestamptz not null default now());
create index on visitas (quando desc); create index on visitas (materia_id, quando); create index on visitas (visto_em);
create table vitais (id bigint generated always as identity primary key, quando timestamptz not null default now(), metrica text not null check (metrica in ('LCP','INP','CLS')), valor real not null, dispositivo text not null, caminho text not null);
create index on vitais (metrica, quando desc);
create table metricas_externas (fonte text not null, dia date not null, dimensao text not null, chave text not null, dados jsonb not null, coletado_em timestamptz not null default now(), primary key (fonte, dia, dimensao, chave));
create table relatorios (dia date primary key, dados jsonb not null, criado_em timestamptz not null default now());
create table anuncios (id bigint generated always as identity primary key, nome text not null, cliente text not null default '', posicao text not null check (posicao in ('topo','lateral','materia','rodape')),
  imagem_id bigint references imagens on delete set null, destino text not null, inicio timestamptz not null, fim timestamptz not null,
  dispositivo text not null default 'todos' check (dispositivo in ('todos','celular','computador')), categoria_id bigint references categorias on delete cascade,
  receita_centavos bigint not null default 0, ativo boolean not null default true);
create table anuncio_metricas (anuncio_id bigint references anuncios on delete cascade, dia date not null, dispositivo text not null, impressoes int not null default 0, cliques int not null default 0, primary key (anuncio_id, dia, dispositivo));
create table assinantes (id bigint generated always as identity primary key, email text not null unique, status text not null default 'pendente' check (status in ('pendente','ativo','cancelado')),
  token text not null unique, consentimento_em timestamptz not null default now(), confirmado_em timestamptz);
create table newsletters (id bigint generated always as identity primary key, assunto text not null, html text not null, patrocinador text not null default '', status text not null default 'rascunho' check (status in ('rascunho','enviando','enviada','falhou')),
  criado_em timestamptz not null default now(), enviado_em timestamptz, enviados int not null default 0, falhas int not null default 0, erro text);
create table mensagens (id bigint generated always as identity primary key, quando timestamptz not null default now(), tipo text not null check (tipo in ('contato','denuncia','erro','direito_resposta','anuncie')),
  materia_id bigint references materias on delete set null, nome text not null default '', email text not null default '', texto_cifrado text not null, status text not null default 'nova' check (status in ('nova','em_analise','resolvida')));
create table verificacoes_seo (id bigint generated always as identity primary key, tipo text not null, materia_id bigint references materias on delete cascade, detalhe text not null, gravidade text not null default 'media', quando timestamptz not null default now());

-- Alterar o slug de matéria já publicada sempre deixa um 301 para trás.
create or replace function registrar_redirecionamento() returns trigger language plpgsql as $$
declare c_velha text; c_nova text; de_ text; para_ text;
begin
  if old.publicada_em is not null and (old.slug <> new.slug or old.categoria_id <> new.categoria_id) then
    select slug into c_velha from categorias where id = old.categoria_id;
    select slug into c_nova from categorias where id = new.categoria_id;
    de_ := '/'||c_velha||'/'||old.slug||'/'; para_ := '/'||c_nova||'/'||new.slug||'/';
    delete from redirecionamentos where de = para_;
    update redirecionamentos set para = para_ where para = de_;
    insert into redirecionamentos (de, para) values (de_, para_) on conflict (de) do update set para = excluded.para;
  end if;
  return new;
end $$;
create trigger materias_redirecionamento after update of slug, categoria_id on materias for each row execute function registrar_redirecionamento();

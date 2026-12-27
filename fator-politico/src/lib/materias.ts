import { sql, json, type Tx } from "./db";
import { config, segredo, SITE, type Modo } from "./config";
import { paraHtml, mdParaTexto } from "./html";
import { pontuarSeo } from "./seo";
import { auditar } from "./registro";
import { enfileirar } from "./fila";
import { normalizar, palavras, slug as fazerSlug, slugNome, escaparRegex } from "./texto";
import { limparMemoria } from "./memoria";

export type Quem = { id: number; nome: string } | null;
export const TIPOS: Record<string, string> = { noticia: "Notícia", reportagem: "Reportagem", analise: "Análise", opiniao: "Opinião", editorial: "Editorial", checagem: "Checagem", patrocinado: "Conteúdo patrocinado" };
export type Campos = Partial<{ pauta_id: number | null; tipo: string; titulo: string; subtitulo: string; titulo_seo: string; meta_descricao: string; slug: string; categoria_id: number; subcategoria_id: number | null; autor_id: number; corpo_md: string; o_fator: string; faq: { pergunta: string; resposta: string }[]; palavra_chave: string; palavras_secundarias: string[]; intencao: string; imagem_id: number | null; urgente: boolean; especial: boolean; patrocinador: string; origem: string; motivos_revisao: string[]; verificacao: unknown; criado_por: number | null }>;
const VERSIONADOS = ["tipo", "titulo", "subtitulo", "titulo_seo", "meta_descricao", "slug", "categoria_id", "subcategoria_id", "autor_id", "corpo_md", "o_fator", "palavra_chave", "imagem_id"] as const;

async function slugLivre(tx: Tx, titulo: string, digitado = "", id?: number) {
  // O endereço digitado é respeitado; só o gerado a partir do título perde as palavras vazias.
  const s = slugNome(digitado).slice(0, 90).replace(/-$/, "") || fazerSlug(titulo) || "materia";
  // Endereços de matérias, categorias e páginas fixas não podem colidir.
  for (let i = 1; ; i++) { const c = i === 1 ? s : `${s}-${i}`; if (!(await tx`select 1 from materias where slug=${c} and id<>${id ?? 0}`).length && !(await tx`select 1 from categorias where slug=${c}`).length) return c; }
}

export async function salvarMateria(id: number | null, c: Campos, quem: Quem, o: { tags?: string[]; versao?: boolean } = {}): Promise<number> {
  const novo = await sql.begin(async (tx) => {
    let atual: Record<string, any> | undefined;
    if (id) {
      [atual] = await tx`select * from materias where id=${id} for update`;
      if (!atual) throw new Error("Matéria não encontrada");
      const mudou = VERSIONADOS.some((k) => k in c && c[k] !== undefined && String(c[k] ?? "") !== String(atual![k] ?? ""));
      if (mudou && o.versao !== false) await tx`insert into materia_versoes (materia_id, usuario_nome, dados) values (${id}, ${quem?.nome ?? "sistema"}, ${json(Object.fromEntries(VERSIONADOS.map((k) => [k, atual![k]])))})`;
    }
    const v: Record<string, any> = { ...c };
    if (v.slug !== undefined || !id) v.slug = await slugLivre(tx, c.titulo || atual?.titulo || "", v.slug, id ?? undefined);
    if (v.corpo_md !== undefined) { v.corpo_html = paraHtml(v.corpo_md); v.minutos = Math.max(1, Math.round(palavras(mdParaTexto(v.corpo_md)) / 220)); }
    for (const k of ["faq", "verificacao"]) if (v[k] !== undefined) v[k] = json(v[k]);
    let mid = id;
    if (!id) {
      v.categoria_id ??= (await tx`select id from categorias where slug='politica'`)[0]!.id;
      v.autor_id ??= (await tx`select id from autores where slug='redacao'`)[0]!.id;
      v.titulo ??= "Sem título";
      const [l] = await tx`insert into materias ${tx(v)} returning id`; mid = l!.id;
    } else if (Object.keys(v).length) await tx`update materias set ${tx(v)}, editada_em=now() where id=${id}`;
    if (o.tags) {
      await tx`delete from materia_tags where materia_id=${mid}`;
      for (const t of [...new Set(o.tags.map((x) => x.trim()).filter(Boolean))].slice(0, 10)) await tx`with x as (insert into tags (nome,slug) values (${t},${slugNome(t)}) on conflict (slug) do update set slug=excluded.slug returning id) insert into materia_tags select ${mid}, id from x on conflict do nothing`;
    }
    return mid!;
  });
  await ligarEntidades(novo); await recalcularSeo(novo); limparMemoria();
  return novo;
}

export async function recalcularSeo(id: number) {
  const [m] = await sql`select m.*, i.largura, i.alt, (select count(*) from materia_tags where materia_id=m.id) nt, (select count(*) from materia_fontes where materia_id=m.id) nf,
    exists(select 1 from materias x where x.id<>m.id and x.status in ('publicada','agendada') and lower(x.titulo)=lower(m.titulo)) rt,
    m.meta_descricao<>'' and exists(select 1 from materias x where x.id<>m.id and x.status in ('publicada','agendada') and x.meta_descricao=m.meta_descricao) rd,
    (select titulo from materias x where x.id<>m.id and x.status='publicada' and m.palavra_chave<>'' and lower(x.palavra_chave)=lower(m.palavra_chave) and x.publicada_em > now()-interval '30 days' limit 1) rk
    from materias m left join imagens i on i.id=m.imagem_id where m.id=${id}`;
  if (!m) return 0;
  const r = pontuarSeo({ ...(m as any), tem_imagem: !!m.imagem_id, largura_imagem: m.largura ?? 0, alt_imagem: m.alt ?? "", tags: m.nt, fontes: m.nf, titulo_repetido: m.rt, descricao_repetida: m.rd, chave_repetida: m.rk });
  await sql`update materias set seo_pontos=${r.total}, seo_detalhe=${json(r.regras)} where id=${id}`;
  return r.total;
}

/** Relaciona a matéria às entidades citadas no título, subtítulo ou corpo. */
export async function ligarEntidades(id: number) {
  const [m] = await sql`select titulo, subtitulo, corpo_md from materias where id=${id}`;
  const t = mdParaTexto(`${m!.titulo}\n${m!.subtitulo}\n${m!.corpo_md}`), ids: number[] = [];
  for (const e of await sql`select id, nome, apelidos from entidades`) if ([e.nome, ...e.apelidos].some((n: string) => new RegExp(`(^|[^\\p{L}])${escaparRegex(n)}($|[^\\p{L}])`, "u").test(t))) ids.push(e.id);
  await sql.begin(async (tx) => { await tx`delete from materia_entidades where materia_id=${id}`; if (ids.length) await tx`insert into materia_entidades select ${id}, unnest(${ids}::bigint[])`; });
}
/** Página de acervo só existe para o público com descrição verificada ou três matérias publicadas. */
export const ENTIDADE_PUBLICA = sql_publica();
function sql_publica() { return () => sql`(e.verificada_em is not null and e.descricao <> '' or (select count(*) from materia_entidades me join materias mm on mm.id=me.materia_id where me.entidade_id=e.id and mm.status='publicada') >= 3)`; }

/** Primeira menção a cada entidade com página pública vira link interno (até 4), fora de aspas, títulos e links. */
export async function linksInternos(md: string) {
  const ents = await sql`select e.nome, e.apelidos, e.tipo, e.slug from entidades e where ${ENTIDADE_PUBLICA()} order by length(e.nome) desc`;
  let n = 0;
  const linhas = md.split("\n");
  for (const e of ents) {
    if (n >= 4) break;
    const alvo = `/${e.tipo}/${e.slug}/`; if (md.includes(`](${alvo})`)) continue;
    const re = new RegExp(`(^|[^\\p{L}\\[])(${[e.nome, ...e.apelidos].sort((a: string, b: string) => b.length - a.length).map((x: string) => escaparRegex(x)).join("|")})(?![\\p{L}\\]])`, "u");
    for (let i = 0; i < linhas.length; i++) { const l = linhas[i]!; if (/^(#|>|$)/.test(l) || /\]\(/.test(l) || !re.test(l) || /[“"]/.test(l.slice(0, l.search(re)))) continue; linhas[i] = l.replace(re, `$1[$2](${alvo})`); n++; break; }
  }
  return linhas.join("\n");
}

const RANK: Record<Modo, number> = { manual: 0, semi: 1, automatico: 2 };
/** Vale a regra específica (fonte, categoria, assunto); havendo mais de uma, a mais cautelosa. Sem nenhuma, o modo geral. */
export const resolverModo = (geral: Modo, especificos: (Modo | null | undefined)[]) => { const e = especificos.filter(Boolean) as Modo[]; return e.length ? e.reduce((a, b) => (RANK[b] < RANK[a] ? b : a)) : geral; };
export async function modoDaPauta(pautaId: number): Promise<Modo> {
  const { modo } = await config("publicacao");
  const l = await sql`select f.modo from itens i join fontes f on f.id=i.fonte_id where i.pauta_id=${pautaId} union all select c.modo from pautas p join categorias c on c.id=p.categoria_id where p.id=${pautaId}
    union all select e.modo from entidades e where e.modo is not null and exists (select 1 from itens i where i.pauta_id=${pautaId} and e.nome = any(i.entidades))`;
  return resolverModo(modo, l.map((x) => x.modo));
}

export class ErroPublicacao extends Error {}
export async function publicar(id: number, quem: Quem, o: { automatico?: boolean; agendada?: boolean } = {}) {
  await sql.begin(async (tx) => {
    // Uma publicação por vez: limites, duplicidade e botão de emergência são lidos já dentro da trava.
    await tx`select pg_advisory_xact_lock(7002)`;
    const [m] = await tx`select * from materias where id=${id} for update`;
    if (!m) throw new ErroPublicacao("Matéria não encontrada");
    if (m.status === "publicada") return;
    if (["excluida", "rejeitada"].includes(m.status)) throw new ErroPublicacao("Restaure a matéria antes de publicar");
    if (o.agendada && m.status !== "agendada") throw new ErroPublicacao("O agendamento foi cancelado");
    if (!m.titulo.trim() || palavras(mdParaTexto(m.corpo_md)) < 30) throw new ErroPublicacao("Matéria sem título ou com menos de 30 palavras");
    if (m.tipo === "patrocinado" && !m.patrocinador) throw new ErroPublicacao("Informe o patrocinador do conteúdo patrocinado");
    if (m.imagem_id) { const [i] = await tx`select autorizada from imagens where id=${m.imagem_id}`; if (!i?.autorizada) throw new ErroPublicacao("A imagem principal não está marcada como autorizada"); }
    if (o.automatico || o.agendada) {
      const [l] = await tx`select valor from configuracoes where chave='publicacao'`;
      if (l?.valor?.parada) throw new ErroPublicacao("Parada de emergência ativa");
    }
    if (o.automatico) {
      const c = await config("publicacao");
      const [n] = await tx`select count(*) filter (where quando > now()-interval '1 hour')::int hora, count(*)::int dia from auditoria where acao='publicação automática' and quando > now()-interval '24 hours'`;
      if (n!.hora >= c.max_hora || n!.dia >= c.max_dia) throw new ErroPublicacao(`Limite de publicações automáticas atingido (${n!.hora}/h, ${n!.dia}/dia)`);
      if (m.motivos_revisao.length) throw new ErroPublicacao("Há motivos que exigem revisão humana");
    }
    await tx`update materias set status='publicada', publicada_em=coalesce(publicada_em, now()), agendada_para=null, aprovado_por=coalesce(${quem?.id ?? null}, aprovado_por), revisada_por_humano = revisada_por_humano or ${!!quem} where id=${id}`;
    if (m.pauta_id) await tx`update pautas set status='produzida' where id=${m.pauta_id}`;
    await tx`insert into auditoria (usuario_id, usuario_nome, acao, alvo) values (${quem?.id ?? null}, ${quem?.nome ?? "sistema"}, ${o.automatico ? "publicação automática" : o.agendada ? "publicação agendada" : "publicação"}, ${`materia:${id}`})`;
  });
  limparMemoria();
  await enfileirar("pos_publicacao", { materia: id }, { chave: `pos-${id}` });
}

export async function mudarStatus(id: number, para: "aprovacao" | "rascunho" | "rejeitada" | "excluida", quem: Quem, motivo = "") {
  await sql`update materias set status_anterior=status, status=${para}, motivo_rejeicao=${para === "rejeitada" ? motivo : ""}, excluida_em=${para === "excluida" ? new Date() : null}, agendada_para=null where id=${id}`;
  await sql`delete from capa where materia_id=${id}`;
  await auditar(quem, `matéria: ${para}`, `materia:${id}`, { motivo }); limparMemoria();
}
export async function restaurar(id: number, quem: Quem) {
  // Volta como rascunho: nada reaparece no ar sem alguém publicar de novo.
  await sql`update materias set status='rascunho', excluida_em=null where id=${id} and status in ('excluida','rejeitada')`;
  await auditar(quem, "matéria restaurada", `materia:${id}`);
}
export async function agendar(id: number, quando: Date, quem: Quem) {
  if (+quando < Date.now()) throw new ErroPublicacao("Escolha um horário no futuro");
  await sql`update materias set status='agendada', agendada_para=${quando}, aprovado_por=${quem?.id ?? null}, revisada_por_humano=true where id=${id} and status in ('rascunho','aprovacao','agendada')`;
  await auditar(quem, "matéria agendada", `materia:${id}`, { quando });
}
export async function corrigir(id: number, motivo: string, quem: NonNullable<Quem>) {
  await sql.begin(async (tx) => {
    await tx`insert into correcoes (materia_id, motivo, responsavel) values (${id}, ${motivo}, ${quem.nome})`;
    await tx`update materias set atualizada_em=now(), alerta_fonte='' where id=${id}`;
  });
  await auditar(quem, "correção publicada", `materia:${id}`, { motivo }); limparMemoria();
}
export const caminho = (m: { cat_slug: string; slug: string }) => `/${m.cat_slug}/${m.slug}/`;
export async function limparCdn(caminhos: string[]) {
  const t = await segredo("CLOUDFLARE_API_TOKEN"), { cloudflare_zona } = await config("newsletter");
  if (!t || !cloudflare_zona) return false;
  const r = await fetch(`https://api.cloudflare.com/client/v4/zones/${cloudflare_zona}/purge_cache`, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify({ files: caminhos.map((c) => SITE() + c) }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Cloudflare: HTTP ${r.status}`);
  return true;
}
export const parecidaPublicada = async (titulo: string, id = 0) => (await sql`select id, titulo, similarity(lower(titulo), ${titulo.toLowerCase()}) s from materias where id<>${id} and status in ('publicada','agendada','aprovacao') and criada_em > now()-interval '7 days' and similarity(lower(titulo), ${titulo.toLowerCase()}) > 0.55 order by s desc limit 1`)[0] as { id: number; titulo: string; s: number } | undefined;
export { normalizar };

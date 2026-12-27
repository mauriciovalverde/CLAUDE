import { sql } from "./db";
import { memoria } from "./memoria";
import { config, SITE } from "./config";
import { ENTIDADE_PUBLICA } from "./materias";
import { emAlta } from "./pautas";

export type Imagem = { arquivo: string; largura: number; altura: number; variantes: Record<string, string>; alt: string; legenda: string; credito: string; ilustracao_ia: boolean };
export type Cartao = { id: number; titulo: string; subtitulo: string; slug: string; cat: string; categoria: string; tipo: string; urgente: boolean; publicada_em: Date; atualizada_em: Date | null; autor: string; autor_slug: string; imagem: Imagem | null; patrocinador: string; manchete_id?: number };
const CAMPOS = () => sql`m.id, m.titulo, m.subtitulo, m.slug, m.tipo, m.urgente, m.publicada_em, m.atualizada_em, m.patrocinador, c.slug cat, c.nome categoria, a.nome autor, a.slug autor_slug,
  case when i.id is null then null else json_build_object('arquivo',i.arquivo,'largura',i.largura,'altura',i.altura,'variantes',i.variantes,'alt',i.alt,'legenda',i.legenda,'credito',i.credito,'ilustracao_ia',i.ilustracao_ia) end imagem`;
const DE = () => sql`from materias m join categorias c on c.id=m.categoria_id join autores a on a.id=m.autor_id left join imagens i on i.id=m.imagem_id`;
export const url = (c: { cat: string; slug: string }) => `/${c.cat}/${c.slug}/`;

export type Filtro = { categoria?: string; tag?: string; autor?: string; entidade?: number; urgente?: boolean; especial?: boolean; opiniao?: boolean; ids?: number[]; fora?: number[]; busca?: string };
export function listar(f: Filtro, n = 20, pagina = 1, passo = n) {
  return memoria(`l:${JSON.stringify([f, n, pagina, passo])}`, 20, async () => (await sql`select ${CAMPOS()} ${DE()} where m.status='publicada'
    ${f.categoria ? sql`and (c.slug=${f.categoria} or c.pai_id=(select id from categorias where slug=${f.categoria}) or m.subcategoria_id=(select id from categorias where slug=${f.categoria}))` : sql``}
    ${f.tag ? sql`and exists(select 1 from materia_tags mt join tags t on t.id=mt.tag_id where mt.materia_id=m.id and t.slug=${f.tag})` : sql``}
    ${f.autor ? sql`and a.slug=${f.autor}` : sql``} ${f.entidade ? sql`and exists(select 1 from materia_entidades where materia_id=m.id and entidade_id=${f.entidade})` : sql``}
    ${f.urgente ? sql`and m.urgente and m.publicada_em > now()-interval '12 hours'` : sql``} ${f.especial ? sql`and (m.especial or m.tipo='reportagem')` : sql``} ${f.opiniao ? sql`and m.tipo in ('opiniao','analise','editorial') and a.colunista` : sql``}
    ${f.ids ? sql`and m.id = any(${f.ids})` : sql``} ${f.fora?.length ? sql`and m.id <> all(${f.fora})` : sql``}
    ${f.busca ? sql`and m.busca @@ websearch_to_tsquery('portuguese', sem_acento(${f.busca})) order by ts_rank(m.busca, websearch_to_tsquery('portuguese', sem_acento(${f.busca}))) * exp(-extract(epoch from now()-m.publicada_em)/7776000) desc` : sql`order by m.publicada_em desc`}
    limit ${n} offset ${(pagina - 1) * passo}`) as unknown as Cartao[]);
}
export const categoriasPublicas = () => memoria("cats", 60, async () => (await sql`select c.*, p.slug pai from categorias c left join categorias p on p.id=c.pai_id where c.ativo order by c.ordem`) as unknown as { id: number; nome: string; slug: string; pai: string | null; descricao: string; no_menu: boolean; patrocinador: string }[]);
export const maisLidasPublicas = () => memoria("lidas", 120, async () => { const l = await sql`select materia_id id from visitas where materia_id is not null and quando > now()-interval '24 hours' group by 1 having count(*) >= 3 order by count(distinct visitante) desc limit 8`; const ids = l.map((x) => x.id as number), m = ids.length ? await listar({ ids }, 8) : []; return ids.map((i) => m.find((x) => x.id === i)).filter(Boolean).slice(0, 5) as Cartao[]; });
/** Assuntos em alta: só os que têm página pública. */
export const assuntosEmAlta = () => memoria("alta", 300, async () => { const n = (await emAlta(24, 40)).map((e) => e.nome); return n.length ? (await sql`select e.nome, e.tipo, e.slug from entidades e where e.nome = any(${n}) and ${ENTIDADE_PUBLICA()} order by array_position(${n}::text[], e.nome) limit 8`) as unknown as { nome: string; tipo: string; slug: string }[] : []; });

const ORD = { manchete: 0, secundarias: 1 };
/** Capa manual usa só o que foi fixado; automática ignora; híbrida completa o que faltar. */
export async function capa() {
  return memoria("capa", 15, async () => {
    const { modo } = await config("capa"), fixas = modo === "automatica" ? [] : await sql`select secao, posicao, materia_id from capa order by posicao`;
    const ids = fixas.sort((a, b) => ORD[a.secao as "manchete"] - ORD[b.secao as "manchete"] || a.posicao - b.posicao).map((x) => x.materia_id as number);
    const postas = ids.length ? (await listar({ ids }, 20)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : [];
    const man = postas.filter((p) => fixas.some((f) => f.materia_id === p.id && f.secao === "manchete")), sec = postas.filter((p) => !man.includes(p));
    if (modo !== "manual" || !postas.length) {
      const auto = (await sql`select ${CAMPOS()} ${DE()} where m.status='publicada' and m.tipo<>'patrocinado' and m.id <> all(${ids}) order by (case when m.urgente and m.publicada_em>now()-interval '6 hours' then 40 else 0 end) + (case when i.id is not null then 12 else 0 end) + coalesce((select pontuacao from pautas where id=m.pauta_id),50)*0.4 + least(30,(select count(*) from visitas v where v.materia_id=m.id and v.quando>now()-interval '6 hours')) - extract(epoch from now()-m.publicada_em)/3600*2.5 desc limit 8`) as unknown as Cartao[];
      while (!man.length && auto.length) man.push(auto.shift()!); while (sec.length < 5 && auto.length) sec.push(auto.shift()!);
    }
    return { manchete: man[0] ?? null, secundarias: sec.slice(0, 5) };
  });
}
/** Teste de manchete: cada renovação da capa sorteia uma versão; a página da matéria mantém sempre o título oficial. */
export async function aplicarTeste(c: Cartao | null): Promise<Cartao | null> {
  if (!c || !(await config("capa")).teste_manchetes) return c;
  const v = await memoria(`mt:${c.id}`, 60, () => sql`select id, texto from manchetes where materia_id=${c.id} and em_teste order by id`);
  if (v.length < 2) return c; const s = v[Math.floor(Math.random() * v.length)]!;
  return { ...c, titulo: s.texto as string, manchete_id: s.id as number };
}

export const materiaPublica = (slug: string) => memoria(`m:${slug}`, 20, async () => {
  const [m] = await sql`select ${CAMPOS()}, m.corpo_html, m.corpo_md, m.o_fator, m.faq, m.titulo_seo, m.meta_descricao, m.minutos, m.origem, m.revisada_por_humano, m.palavra_chave, m.palavras_secundarias, m.categoria_id, a.tipo autor_tipo, a.cargo autor_cargo, a.bio autor_bio, s.nome subcategoria, s.slug subcat
    ${DE()} left join categorias s on s.id=m.subcategoria_id where m.slug=${slug} and m.status='publicada'`;
  if (!m) return null;
  const [fontes, correcoes, tags, ents, video] = await Promise.all([sql`select veiculo, titulo, url from materia_fontes where materia_id=${m.id} order by id`, sql`select quando, motivo, responsavel from correcoes where materia_id=${m.id} order by quando desc`, sql`select t.nome, t.slug, (select count(*)::int from materia_tags x join materias mm on mm.id=x.materia_id where x.tag_id=t.id and mm.status='publicada') n from tags t join materia_tags mt on mt.tag_id=t.id where mt.materia_id=${m.id} order by t.nome`, sql`select e.id, e.nome, e.tipo, e.slug, ${ENTIDADE_PUBLICA()} publica from entidades e join materia_entidades me on me.entidade_id=e.id where me.materia_id=${m.id}`, sql`select * from videos where materia_id=${m.id} and ativo limit 1`]);
  const rel = await sql`select x.id from materias x where x.status='publicada' and x.id<>${m.id} order by (select count(*) from materia_entidades a join materia_entidades b on a.entidade_id=b.entidade_id where a.materia_id=x.id and b.materia_id=${m.id})*3 + (select count(*) from materia_tags a join materia_tags b on a.tag_id=b.tag_id where a.materia_id=x.id and b.materia_id=${m.id})*2 + (x.categoria_id=${m.categoria_id})::int - extract(epoch from now()-x.publicada_em)/2592000 desc limit 5`;
  const ids = rel.map((r) => r.id as number), rels = ids.length ? (await listar({ ids }, 5)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : [];
  return { ...(m as unknown as Cartao & { corpo_html: string; corpo_md: string; o_fator: string; faq: { pergunta: string; resposta: string }[]; titulo_seo: string; meta_descricao: string; minutos: number; origem: string; revisada_por_humano: boolean; palavra_chave: string; palavras_secundarias: string[]; autor_tipo: string; autor_cargo: string; autor_bio: string; subcategoria: string | null; subcat: string | null }), fontes: fontes as unknown as { veiculo: string; titulo: string; url: string }[], correcoes: correcoes as unknown as { quando: Date; motivo: string; responsavel: string }[], tags: tags as unknown as { nome: string; slug: string; n: number }[], entidades: ents as unknown as { id: number; nome: string; tipo: string; slug: string; publica: boolean }[], video: (video[0] ?? null) as { titulo: string; youtube_id: string; descricao: string; publicado_em: Date; duracao_s: number | null } | null, relacionadas: rels };
});
export type MateriaPublica = NonNullable<Awaited<ReturnType<typeof materiaPublica>>>;

export const anuncio = (posicao: string, cat?: string) => memoria(`ad:${posicao}:${cat ?? ""}`, 30, async () => (await sql`select a.id, a.nome, a.cliente, a.dispositivo, i.arquivo, i.largura, i.altura, i.alt from anuncios a join imagens i on i.id=a.imagem_id left join categorias c on c.id=a.categoria_id where a.ativo and a.posicao=${posicao} and now() between a.inicio and a.fim and (a.categoria_id is null or c.slug=${cat ?? ""}) order by a.categoria_id nulls last, random() limit 1`)[0] as { id: number; cliente: string; dispositivo: string; arquivo: string; largura: number; altura: number; alt: string } | undefined);

// ── Dados estruturados ──
export const ld = (o: unknown) => ({ __html: JSON.stringify(o).replace(/</g, "\\u003c") });
export async function organizacao() {
  const e = await config("empresa");
  return { "@type": "NewsMediaOrganization", "@id": `${SITE()}/#organizacao`, name: "Fator Político", url: `${SITE()}/`, logo: { "@type": "ImageObject", url: `${SITE()}/icone-512.png`, width: 512, height: 512 }, ...(e.razao_social ? { legalName: e.razao_social } : {}), ...(e.email ? { email: e.email } : {}), ...(e.redes.length ? { sameAs: e.redes } : {}), publishingPrinciples: `${SITE()}/politica-editorial/`, correctionsPolicy: `${SITE()}/politica-de-correcoes/`, ethicsPolicy: `${SITE()}/politica-editorial/`, masthead: `${SITE()}/expediente/` };
}
export const migalhas = (l: [string, string][]) => ({ "@type": "BreadcrumbList", itemListElement: [["Início", "/"] as [string, string], ...l].map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE() + u })) });
export const imagensLd = (i: Imagem | null) => !i ? undefined : ["16x9", "4x3", "1x1"].map((p) => [1200, 800, 480].map((w) => i.variantes[`${p}-${w}-webp`]).find(Boolean)).filter(Boolean).map((n) => `${SITE()}/midia/${n}`);
export async function newsArticle(m: MateriaPublica) {
  const u = SITE() + url(m), tipo = m.tipo === "opiniao" || m.tipo === "editorial" ? "OpinionNewsArticle" : m.tipo === "analise" ? "AnalysisNewsArticle" : m.tipo === "reportagem" ? "ReportageNewsArticle" : m.tipo === "patrocinado" ? "AdvertiserContentArticle" : "NewsArticle";
  return { "@context": "https://schema.org", "@graph": [{ "@type": tipo === "NewsArticle" ? tipo : ["NewsArticle", tipo], "@id": `${u}#materia`, mainEntityOfPage: u, headline: m.titulo.slice(0, 110), description: m.meta_descricao || m.subtitulo, image: imagensLd(m.imagem), datePublished: new Date(m.publicada_em).toISOString(), dateModified: new Date(m.atualizada_em ?? m.publicada_em).toISOString(), author: m.autor_tipo === "pessoa" ? { "@type": "Person", name: m.autor, url: `${SITE()}/autor/${m.autor_slug}/`, ...(m.autor_cargo ? { jobTitle: m.autor_cargo } : {}) } : { "@type": "Organization", name: m.autor, url: `${SITE()}/autor/${m.autor_slug}/` }, publisher: { "@id": `${SITE()}/#organizacao` }, articleSection: m.categoria, keywords: m.tags.map((t) => t.nome).join(", ") || undefined, isAccessibleForFree: true, inLanguage: "pt-BR", citation: m.fontes.map((f) => f.url), ...(m.patrocinador ? { sponsor: { "@type": "Organization", name: m.patrocinador } } : {}) }, await organizacao(), migalhas([[m.categoria, `/${m.cat}/`], [m.titulo, url(m)]]),
    ...(m.video ? [{ "@type": "VideoObject", name: m.video.titulo, description: m.video.descricao || m.video.titulo, thumbnailUrl: `https://i.ytimg.com/vi/${m.video.youtube_id}/hqdefault.jpg`, uploadDate: new Date(m.video.publicado_em).toISOString(), embedUrl: `https://www.youtube-nocookie.com/embed/${m.video.youtube_id}`, ...(m.video.duracao_s ? { duration: `PT${m.video.duracao_s}S` } : {}) }] : [])] };
}

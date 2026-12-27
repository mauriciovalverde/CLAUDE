import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Anuncio, Lista, Pags } from "@/componentes/site";
import { Formulario, Medicao, MeusAssuntos } from "@/componentes/cliente";
import { categoriasPublicas, ld, listar, migalhas, organizacao, url } from "@/lib/publico";
import { PAGINAS } from "@/lib/institucional";
import { config } from "@/lib/config";
import { paraHtml } from "@/lib/html";
import { sql } from "@/lib/db";
import { emailPronto } from "@/lib/newsletter";

type P = { params: Promise<{ categoria: string }>; searchParams: Promise<{ p?: string }> };
const LISTAS: Record<string, { titulo: string; resumo: string; f: Parameters<typeof listar>[0] }> = { ultimas: { titulo: "Últimas notícias", resumo: "Tudo o que publicamos, do mais recente ao mais antigo.", f: {} }, especiais: { titulo: "Reportagens especiais", resumo: "Apurações de maior fôlego.", f: { especial: true } }, colunistas: { titulo: "Colunistas", resumo: "Análise e opinião assinadas.", f: { opiniao: true } } };
const OUTRAS: Record<string, [string, string]> = { videos: ["Vídeos", "Vídeos do Fator Político."], newsletter: ["Newsletter", "As principais notícias de política no seu e-mail."], "meus-assuntos": ["Meus assuntos", "As últimas dos temas que você acompanha."] };
async function qual(slug: string) {
  const i = PAGINAS[slug]; if (i) return { t: "inst" as const, titulo: i.titulo, resumo: i.resumo, i };
  const l = LISTAS[slug]; if (l) return { t: "lista" as const, titulo: l.titulo, resumo: l.resumo, f: l.f };
  const o = OUTRAS[slug]; if (o) return { t: "outra" as const, titulo: o[0], resumo: o[1] };
  const c = (await categoriasPublicas()).find((x) => x.slug === slug); return c ? { t: "lista" as const, titulo: c.nome, resumo: c.descricao || `Notícias de ${c.nome}.`, f: { categoria: slug }, c } : null;
}
export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const { categoria } = await params, p = Number((await searchParams).p) || 1, q = await qual(categoria); if (!q) return {};
  return { title: p > 1 ? `${q.titulo}, página ${p}` : q.titulo, description: q.resumo, alternates: { canonical: `/${categoria}/${p > 1 ? `?p=${p}` : ""}`, ...("c" in q && q.c ? { types: { "application/rss+xml": `/${categoria}/rss.xml` } } : {}) }, ...(categoria === "meus-assuntos" ? { robots: { index: false } } : {}) };
}
export default async function Pagina({ params, searchParams }: P) {
  const { categoria } = await params, p = Math.max(1, Math.min(500, Number((await searchParams).p) || 1)), q = await qual(categoria); if (!q) notFound();
  const cab = <><script type="application/ld+json" dangerouslySetInnerHTML={ld({ "@context": "https://schema.org", "@graph": [await organizacao(), migalhas([[q.titulo, `/${categoria}/`]])] })} /><Medicao /><header className="tit-pag"><h1>{q.titulo}</h1><p>{q.resumo}{"c" in q && q.c?.patrocinador ? ` Oferecimento: ${q.c.patrocinador}.` : ""}</p></header></>;
  if (q.t === "inst") {
    const eq = categoria === "equipe" ? await sql`select nome, slug, cargo, tipo from autores where ativo order by tipo desc, nome` : [];
    return <div className="cx">{cab}<div className="txt" dangerouslySetInnerHTML={{ __html: paraHtml(q.i.md(await config("empresa"))) }} />{eq.length > 0 && <ul className="fio" style={{ maxWidth: 620 }}>{eq.map((a) => <li key={a.slug} style={{ display: "block" }}><Link prefetch={false} href={`/autor/${a.slug}/`}>{a.nome}</Link>{a.cargo && <p className="meta">{a.cargo}</p>}</li>)}</ul>}{q.i.form && <Formulario rota="/api/mensagem/" extra={{ tipo: q.i.form.tipo }} campos={q.i.form.campos} botao={q.i.form.botao} ok="Recebemos sua mensagem." />}</div>;
  }
  if (q.t === "outra") {
    if (categoria === "newsletter") return <div className="cx">{cab}{(await emailPronto()) ? <Formulario rota="/api/newsletter/" campos="email" botao="Quero receber" ok="Enviamos um e-mail para você confirmar a inscrição." /> : <p>As inscrições ainda não foram abertas.</p>}</div>;
    if (categoria === "meus-assuntos") return <div className="cx">{cab}<MeusAssuntos /></div>;
    const v = await sql`select v.*, m.slug, c.slug cat from videos v left join materias m on m.id=v.materia_id and m.status='publicada' left join categorias c on c.id=m.categoria_id where v.ativo order by v.publicado_em desc limit 24`;
    return <div className="cx">{cab}{!v.length && <p>Nenhum vídeo publicado ainda.</p>}<div className="gr g2">{v.map((x) => <article key={x.id} id={x.youtube_id}><iframe className="vid" src={`https://www.youtube-nocookie.com/embed/${x.youtube_id}`} title={x.titulo} loading="lazy" allowFullScreen /><h2 className="t2">{x.titulo}</h2><p className="meta">{x.descricao}</p>{x.slug && <Link prefetch={false} className="cat" href={url(x as never)}>Leia a matéria</Link>}</article>)}</div></div>;
  }
  const l = await listar(q.f, 21, p, 20); if (!l.length && p > 1) notFound();
  return <div className="cx">{cab}<div className="corpo2"><div>{l.length ? <Lista l={l.slice(0, 20)} /> : <p>Ainda não há matérias nesta seção.</p>}<Pags base={`/${categoria}/`} p={p} tem={l.length > 20} /></div><aside><Anuncio pos="lateral" cat={categoria} /></aside></div></div>;
}

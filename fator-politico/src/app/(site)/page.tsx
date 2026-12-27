import type { Metadata } from "next";
import Link from "next/link";
import { Anuncio, Bloco, Card, Foto, Selo } from "@/componentes/site";
import { Medicao } from "@/componentes/cliente";
import { aplicarTeste, assuntosEmAlta, capa, categoriasPublicas, ld, listar, maisLidasPublicas, organizacao, url } from "@/lib/publico";
import { SITE } from "@/lib/config";
import { haQuanto } from "@/lib/texto";
import { sql } from "@/lib/db";
import { memoria } from "@/lib/memoria";
import { emailPronto } from "@/lib/newsletter";

export const metadata: Metadata = { alternates: { canonical: "/", types: { "application/rss+xml": "/rss.xml" } } };
export default async function Inicio() {
  const [c, ult, lidas, alta, cats, col, esp, vids, mail] = await Promise.all([capa(), listar({}, 12), maisLidasPublicas(), assuntosEmAlta(), categoriasPublicas(), listar({ opiniao: true }, 3), listar({ especial: true }, 3), memoria("vids", 60, () => sql`select titulo, youtube_id from videos where ativo order by publicado_em desc limit 3`), emailPronto()]);
  const man = await aplicarTeste(c.manchete), usados = [man, ...c.secundarias].flatMap((x) => (x ? [x.id] : []));
  const blocos = (await Promise.all(cats.filter((x) => x.no_menu).map(async (x) => ({ c: x, l: await listar({ categoria: x.slug, fora: usados }, 3) })))).filter((b) => b.l.length);
  return <><script type="application/ld+json" dangerouslySetInnerHTML={ld({ "@context": "https://schema.org", "@graph": [await organizacao(), { "@type": "WebSite", url: `${SITE()}/`, name: "Fator Político", publisher: { "@id": `${SITE()}/#organizacao` }, inLanguage: "pt-BR" }] })} />
    <Medicao /><div className="cx">
      {alta.length > 0 && <nav className="alta" aria-label="Assuntos em alta"><strong>Em alta</strong>{alta.map((e) => <Link prefetch={false} key={e.slug} href={`/${e.tipo}/${e.slug}/`}>{e.nome}</Link>)}</nav>}
      <Anuncio pos="topo" />
      {!man && <div className="tit-pag"><h1>Fator Político</h1><p>As primeiras notícias serão publicadas em breve.</p></div>}
      {man && <section className={`hero${c.secundarias.length ? "" : " so"}`} aria-label="Manchetes"><article data-manchete={man.manchete_id}><Selo m={man} /><h1><Link prefetch={false} href={url(man)}>{man.titulo}</Link></h1><p className="sub">{man.subtitulo}</p>{man.imagem && <Link prefetch={false} href={url(man)} tabIndex={-1} aria-hidden="true"><Foto i={man.imagem} prioridade sizes="(min-width:1040px) 760px, 100vw" decorativa /></Link>}<p className="meta">{man.autor}, <time dateTime={new Date(man.publicada_em).toISOString()}>{haQuanto(man.publicada_em)}</time></p></article>
        {c.secundarias.length > 0 && <div className="sec">{c.secundarias.map((m, i) => <Card key={m.id} m={m} n={i < 2 ? 2 : 3} foto={i === 0} />)}</div>}</section>}
      <div className="corpo2"><div>{blocos.map(({ c: x, l }, i) => <div key={x.slug} className="bloco" style={{ display: "contents" }}><Bloco titulo={x.patrocinador ? `${x.nome}, oferecimento ${x.patrocinador}` : x.nome} href={`/${x.slug}/`}><div className={`gr g${Math.min(3, Math.max(2, l.length))}`}>{l.map((m) => <Card key={m.id} m={m} />)}</div></Bloco>{i === 1 && <Anuncio pos="materia" />}<div style={{ height: 34 }} /></div>)}
        {esp.length > 0 && <Bloco titulo="Reportagens especiais" href="/especiais/"><div className="gr g3">{esp.map((m) => <Card key={m.id} m={m} />)}</div></Bloco>}
        {vids.length > 0 && <Bloco titulo="Vídeos" href="/videos/"><div className="gr g3">{vids.map((v) => <article key={v.youtube_id}><Link prefetch={false} href={`/videos/#${v.youtube_id}`}><img src={`https://i.ytimg.com/vi/${v.youtube_id}/hqdefault.jpg`} width={480} height={360} alt="" loading="lazy" /><h3 className="t3">{v.titulo}</h3></Link></article>)}</div></Bloco>}</div>
        <aside>{ult.length > 0 && <Bloco titulo="Últimas notícias" href="/ultimas/"><ul className="fio">{ult.slice(0, 9).map((m) => <li key={m.id}><time dateTime={new Date(m.publicada_em).toISOString()}>{new Date(m.publicada_em).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).replace(":", "h")}</time><Link prefetch={false} href={url(m)}>{m.titulo}</Link></li>)}</ul></Bloco>}
          {lidas.length > 0 && <Bloco titulo="Mais lidas"><ol className="lidas">{lidas.map((m) => <li key={m.id}><Link prefetch={false} href={url(m)}>{m.titulo}</Link></li>)}</ol></Bloco>}
          {col.length > 0 && <Bloco titulo="Colunistas" href="/colunistas/"><div className="gr">{col.map((m) => <article key={m.id}><Link prefetch={false} className="cat" href={`/autor/${m.autor_slug}/`}>{m.autor}</Link><h3 className="t3"><Link prefetch={false} href={url(m)}>{m.titulo}</Link></h3></article>)}</div></Bloco>}
          {mail && <section className="news"><h2>Newsletter</h2><p>As principais notícias de política no seu e-mail.</p><Link prefetch={false} className="bt" href="/newsletter/" style={{ display: "inline-block" }}>Quero receber</Link></section>}
          <Anuncio pos="lateral" /></aside></div>
      <Anuncio pos="rodape" /></div></>;
}

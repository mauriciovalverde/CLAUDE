import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Anuncio, Bloco, Card, Foto, Lista, Pags, Selo } from "@/componentes/site";
import { Acompanhar, Compartilhar, Formulario, Medicao } from "@/componentes/cliente";
import { imagensLd, ld, listar, materiaPublica, migalhas, newsArticle, organizacao, url } from "@/lib/publico";
import { ENTIDADE_PUBLICA } from "@/lib/materias";
import { SITE } from "@/lib/config";
import { cortar, dataCurta, dataHora } from "@/lib/texto";
import { paraHtml } from "@/lib/html";
import { sql } from "@/lib/db";

const TIPOS_ENT: Record<string, string> = { personagem: "Personagem", instituicao: "Instituição", partido: "Partido", assunto: "Assunto", "projeto-de-lei": "Projeto de lei", processo: "Processo", empresa: "Empresa", municipio: "Município", estado: "Estado" };
type P = { params: Promise<{ categoria: string; slug: string }>; searchParams: Promise<{ p?: string }> };
const entidade = async (tipo: string, slug: string) => (await sql`select e.*, ${ENTIDADE_PUBLICA()} publica from entidades e where tipo=${tipo} and slug=${slug}`)[0];
const og = (n?: string) => (n ? [{ url: `/midia/${n}`, width: 1200, height: 675 }] : [{ url: "/icone-512.png", width: 512, height: 512 }]);

export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const { categoria, slug } = await params, p = Number((await searchParams).p) || 1, u = `/${categoria}/${slug}/`;
  if (categoria in TIPOS_ENT) { const e = await entidade(categoria, slug); return e?.publica ? { title: `${e.nome}: últimas notícias`, description: cortar(e.descricao || `Notícias, histórico e documentos sobre ${e.nome}.`, 155), alternates: { canonical: u + (p > 1 ? `?p=${p}` : "") } } : {}; }
  if (categoria === "autor" || categoria === "tag") { const [x] = await sql`select nome from ${sql(categoria === "autor" ? "autores" : "tags")} where slug=${slug}`; const n = categoria === "tag" ? (await listar({ tag: slug }, 3)).length : 9; return x ? { title: x.nome, description: `Matérias de ${x.nome} no Fator Político.`, alternates: { canonical: u + (p > 1 ? `?p=${p}` : "") }, ...(n < 3 ? { robots: { index: false, follow: true } } : {}) } : {}; }
  const m = await materiaPublica(slug); if (!m) return {};
  const t = m.titulo_seo || m.titulo, d = m.meta_descricao || cortar(m.subtitulo, 155), img = og(m.imagem?.variantes.og);
  return { title: { absolute: t }, description: d, authors: [{ name: m.autor, url: `/autor/${m.autor_slug}/` }], alternates: { canonical: url(m) }, openGraph: { type: "article", title: m.titulo, description: d, url: url(m), siteName: "Fator Político", locale: "pt_BR", images: img, publishedTime: new Date(m.publicada_em).toISOString(), modifiedTime: new Date(m.atualizada_em ?? m.publicada_em).toISOString(), section: m.categoria, tags: m.tags.map((x) => x.nome) }, twitter: { card: m.imagem ? "summary_large_image" : "summary", title: m.titulo, description: d, images: img.map((i) => i.url) } };
}

export default async function Pagina({ params, searchParams }: P) {
  const { categoria, slug } = await params, p = Math.max(1, Math.min(500, Number((await searchParams).p) || 1));
  if (categoria in TIPOS_ENT) return <Assunto tipo={categoria} slug={slug} p={p} />;
  if (categoria === "autor" || categoria === "tag") {
    const [x] = categoria === "autor" ? await sql`select * from autores where slug=${slug}` : await sql`select * from tags where slug=${slug}`; if (!x) notFound();
    const l = await listar({ [categoria]: slug }, 21, p, 20), redes = Object.values((x.redes ?? {}) as Record<string, string>);
    return <div className="cx"><Medicao /><script type="application/ld+json" dangerouslySetInnerHTML={ld({ "@context": "https://schema.org", "@graph": [await organizacao(), categoria === "autor" ? { "@type": "ProfilePage", mainEntity: { "@type": x.tipo === "pessoa" ? "Person" : "Organization", name: x.nome, description: x.bio || undefined, url: `${SITE()}/autor/${slug}/`, ...(x.cargo ? { jobTitle: x.cargo } : {}), ...(redes.length ? { sameAs: redes } : {}) } } : migalhas([[x.nome, `/tag/${slug}/`]])] })} /><header className="tit-pag"><h1>{x.nome}</h1>{x.cargo && <p>{x.cargo}</p>}{x.bio && <p>{x.bio}</p>}</header>{l.length ? <Lista l={l.slice(0, 20)} /> : <p>Nenhuma matéria publicada ainda.</p>}<Pags base={`/${categoria}/${slug}/`} p={p} tem={l.length > 20} /></div>;
  }
  const m = await materiaPublica(slug); if (!m) notFound();
  if (m.cat !== categoria) permanentRedirect(url(m));
  const ents = m.entidades.filter((e) => e.publica), [prox] = m.relacionadas, ultimas = await listar({ fora: [m.id, ...m.relacionadas.map((r) => r.id)] }, 5), meio = m.corpo_html.split("</p>");
  const corte = meio.length > 7 ? 4 : 0, parte = (a: number, b?: number) => { const s = meio.slice(a, b).join("</p>"); return b !== undefined ? s + "</p>" : s; };
  return <article className="cx mat"><script type="application/ld+json" dangerouslySetInnerHTML={ld(await newsArticle(m))} /><Medicao materia={m.id} />
    <nav className="migalha" aria-label="Você está em"><a href="/">Início</a><a href={`/${m.cat}/`}>{m.categoria}</a>{m.subcat && <a href={`/${m.subcat}/`}>{m.subcategoria}</a>}</nav>
    <header className="topo-m" style={{ paddingTop: 14 }}><Selo m={m} /><h1>{m.titulo}</h1><p className="sub">{m.subtitulo}</p>{m.tipo === "patrocinado" && <p className="aviso">Conteúdo pago por {m.patrocinador}. A redação do Fator Político não participou da produção.</p>}
      <div className="ass"><p>Por <strong><a rel="author" href={`/autor/${m.autor_slug}/`}>{m.autor}</a></strong><br /><time dateTime={new Date(m.publicada_em).toISOString()}>{dataHora(m.publicada_em)}</time>{m.atualizada_em && <>, atualizado em <time dateTime={new Date(m.atualizada_em).toISOString()}>{dataHora(m.atualizada_em)}</time></>}, {m.minutos} min de leitura</p><Compartilhar titulo={m.titulo} link={SITE() + url(m)} /></div></header>
    {m.imagem && <figure className="fig"><Foto i={m.imagem} prioridade sizes="(min-width:1240px) 1240px, 100vw" /><figcaption>{m.imagem.legenda} {m.imagem.ilustracao_ia ? "Ilustração feita com inteligência artificial." : `Foto: ${m.imagem.credito}`}</figcaption></figure>}
    <div className="duas" style={{ marginTop: 26 }}><div>
      {m.o_fator && <section className="fator"><h2>Por que importa</h2><p>{m.o_fator}</p></section>}
      <div className="txt" dangerouslySetInnerHTML={{ __html: corte ? parte(0, corte) : m.corpo_html }} />{corte > 0 && <><Anuncio pos="materia" cat={m.cat} /><div className="txt" dangerouslySetInnerHTML={{ __html: parte(corte) }} /></>}
      {m.video && <iframe className="vid" src={`https://www.youtube-nocookie.com/embed/${m.video.youtube_id}`} title={m.video.titulo} loading="lazy" allowFullScreen />}
      {m.faq.length > 0 && <section className="cx2"><h2>Perguntas e respostas</h2>{m.faq.map((f) => <details key={f.pergunta}><summary>{f.pergunta}</summary><p>{f.resposta}</p></details>)}</section>}
      {m.fontes.length > 0 && <section className="cx2"><h2>Fontes consultadas</h2><ul>{m.fontes.map((f) => <li key={f.url}><strong>{f.veiculo}:</strong> <a href={f.url} rel="noopener" target="_blank"><u>{f.titulo}</u></a></li>)}</ul></section>}
      {m.correcoes.length > 0 && <section className="cx2"><h2>Correções</h2><ul>{m.correcoes.map((c) => <li key={+c.quando}><strong>{dataHora(c.quando)}:</strong> {c.motivo} <span className="meta">Responsável: {c.responsavel}</span></li>)}</ul></section>}
      {m.origem === "ia" && <p className="meta" style={{ marginTop: 22, maxWidth: 760 }}>Texto produzido com apoio de inteligência artificial{m.revisada_por_humano ? " e revisado por uma pessoa da redação" : ", com conferência automática dos fatos nas fontes citadas"}. <a href="/politica-de-inteligencia-artificial/"><u>Saiba como usamos</u></a>.</p>}
      <div className="tags">{ents.slice(0, 6).map((e) => <a key={e.id} href={`/${e.tipo}/${e.slug}/`}>{e.nome}</a>)}{m.tags.filter((t) => !ents.some((e) => e.nome === t.nome)).map((t) => <a key={t.slug} href={`/tag/${t.slug}/`}>{t.nome}</a>)}</div>
      {ents[0] && <p style={{ marginTop: 18 }}><Acompanhar nome={ents[0].nome} caminho={`/${ents[0].tipo}/${ents[0].slug}/`} /></p>}
      <section className="cx2"><details><summary>Comunicar erro nesta matéria</summary><Formulario rota="/api/mensagem/" extra={{ tipo: "erro", materia: m.id }} campos="mensagem" botao="Enviar" ok="Obrigado. A redação vai verificar." /></details></section>
      {prox && <section className="cx2"><h2>Próxima matéria</h2><Card m={prox} n={2} /></section>}
    </div><aside>{m.relacionadas.length > 1 && <Bloco titulo="Leia também"><div className="gr">{m.relacionadas.slice(1).map((r) => <Card key={r.id} m={r} foto={false} />)}</div></Bloco>}<Anuncio pos="lateral" cat={m.cat} />{ultimas.length > 0 && <Bloco titulo="Últimas notícias" href="/ultimas/"><div className="gr">{ultimas.map((r) => <Card key={r.id} m={r} foto={false} />)}</div></Bloco>}</aside></div></article>;
}

async function Assunto({ tipo, slug, p }: { tipo: string; slug: string; p: number }) {
  const e = await entidade(tipo, slug); if (!e?.publica) notFound();
  const [l, rel, img] = await Promise.all([listar({ entidade: e.id }, 21, p, 20), sql`select x.nome, x.tipo, x.slug, count(*) n from entidades x join materia_entidades a on a.entidade_id=x.id join materia_entidades b on b.materia_id=a.materia_id and b.entidade_id=${e.id} join materias m on m.id=a.materia_id and m.status='publicada' where x.id<>${e.id} and exists (select 1 from entidades e where e.id=x.id and ${ENTIDADE_PUBLICA()}) group by x.id order by n desc limit 10`, e.imagem_id ? sql`select * from imagens where id=${e.imagem_id} and autorizada` : []]), u = `/${tipo}/${slug}/`, i = (img[0] ?? null) as never;
  return <div className="cx"><Medicao /><script type="application/ld+json" dangerouslySetInnerHTML={ld({ "@context": "https://schema.org", "@graph": [await organizacao(), { "@type": "CollectionPage", url: SITE() + u, name: e.nome, about: { "@type": tipo === "personagem" ? "Person" : ["instituicao", "partido", "empresa"].includes(tipo) ? "Organization" : "Thing", name: e.nome, alternateName: e.apelidos, description: e.descricao || undefined, image: imagensLd(i) } }, migalhas([[e.nome, u]])] })} />
    <header className="tit-pag"><span className="cat">{TIPOS_ENT[tipo]}</span><h1>{e.nome}</h1>{e.descricao && <p>{e.descricao}</p>}<p><Acompanhar nome={e.nome} caminho={u} /></p>{e.verificada_em && <p className="meta">Informações verificadas pela redação em {dataCurta(e.verificada_em)}.</p>}</header>
    <div className="corpo2"><div>{p === 1 && e.verificada_em && e.corpo_md && <div className="txt" dangerouslySetInnerHTML={{ __html: paraHtml(e.corpo_md) }} />}
      {p === 1 && e.verificada_em && e.cronologia.length > 0 && <Bloco titulo="Cronologia"><ul className="fio">{e.cronologia.map((c: any, k: number) => <li key={k} style={{ gridTemplateColumns: "100px 1fr" }}><time>{c.data}</time><span>{c.texto}</span></li>)}</ul></Bloco>}
      <Bloco titulo="Últimas notícias"><Lista l={l.slice(0, 20)} /></Bloco><Pags base={u} p={p} tem={l.length > 20} />
      {p === 1 && e.verificada_em && e.faq.length > 0 && <section className="cx2"><h2>Perguntas frequentes</h2>{e.faq.map((f: any) => <details key={f.pergunta}><summary>{f.pergunta}</summary><p>{f.resposta}</p></details>)}</section>}</div>
      <aside>{e.verificada_em && e.documentos.length > 0 && <Bloco titulo="Documentos"><ul className="fio">{e.documentos.map((d: any) => <li key={d.url} style={{ display: "block" }}><a href={d.url} rel="noopener" target="_blank">{d.titulo}</a></li>)}</ul></Bloco>}{rel.length > 0 && <Bloco titulo="Relacionados"><div className="tags" style={{ marginTop: 0 }}>{rel.map((r) => <a key={r.slug} href={`/${r.tipo}/${r.slug}/`}>{r.nome}</a>)}</div></Bloco>}</aside></div></div>;
}

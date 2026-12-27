import { sql } from "./db";
import { SITE, config } from "./config";
import { memoria } from "./memoria";
import { listar, url } from "./publico";
import { ENTIDADE_PUBLICA } from "./materias";
import { PAGINAS } from "./institucional";

export const x = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
export const xml = (corpo: string, tipo = "application/xml") => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${corpo}`, { headers: { "content-type": `${tipo}; charset=utf-8`, "cache-control": "public, max-age=60" } });
const iso = (d: Date | string) => new Date(d).toISOString();
const conj = (dentro: string, extra = "") => `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${extra}>\n${dentro}\n</urlset>`;
const loc = (c: string, mod?: Date | string | null, dentro = "") => `<url><loc>${x(SITE() + c)}</loc>${mod ? `<lastmod>${iso(mod)}</lastmod>` : ""}${dentro}</url>`;
export const POR_MAPA = 5000;

export async function rss(categoria?: { nome: string; slug: string }) {
  const l = await listar(categoria ? { categoria: categoria.slug } : {}, 30), eu = `${SITE()}${categoria ? `/${categoria.slug}` : ""}/rss.xml`;
  return xml(`<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>${x(categoria ? `${categoria.nome} | Fator Político` : "Fator Político")}</title><link>${SITE()}/${categoria ? `${categoria.slug}/` : ""}</link><description>${x(categoria ? `Notícias de ${categoria.nome}` : "Política, economia, justiça e segurança pública")}</description><language>pt-BR</language><atom:link href="${eu}" rel="self" type="application/rss+xml"/>${l[0] ? `<lastBuildDate>${new Date(l[0].publicada_em).toUTCString()}</lastBuildDate>` : ""}
${l.map((m) => `<item><title>${x(m.titulo)}</title><link>${x(SITE() + url(m))}</link><guid isPermaLink="false">${x(`fatorpolitico:${m.id}`)}</guid><pubDate>${new Date(m.publicada_em).toUTCString()}</pubDate><dc:creator>${x(m.autor)}</dc:creator><category>${x(m.categoria)}</category><description>${x(m.subtitulo)}</description>${m.imagem?.variantes.og ? `<media:content url="${x(`${SITE()}/midia/${m.imagem.variantes.og}`)}" medium="image"><media:credit>${x(m.imagem.credito)}</media:credit></media:content>` : ""}</item>`).join("\n")}</channel></rss>`, "application/rss+xml");
}
export const indice = () => memoria("sm:i", 60, async () => {
  const [n] = await sql`select count(*)::int n, max(coalesce(atualizada_em,publicada_em)) u from materias where status='publicada'`, p = Math.max(1, Math.ceil(n!.n / POR_MAPA)), mod = n!.u ? `<lastmod>${iso(n!.u)}</lastmod>` : "";
  return `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...Array.from({ length: p }, (_, i) => `/sitemap.xml${i ? `?p=${i + 1}` : ""}`), "/sitemap-paginas.xml", "/news-sitemap.xml", "/sitemap-imagens.xml", "/sitemap-videos.xml"].map((c) => `<sitemap><loc>${x(SITE() + c)}</loc>${c === "/sitemap-paginas.xml" ? "" : mod}</sitemap>`).join("\n")}\n</sitemapindex>`;
});
const publicadas = (limite: number, salto = 0) => sql`select m.titulo, m.slug, c.slug cat, m.publicada_em, m.atualizada_em, m.tipo from materias m join categorias c on c.id=m.categoria_id where m.status='publicada' order by m.publicada_em desc limit ${limite} offset ${salto}`;
export const mapaMaterias = (p: number) => memoria(`sm:${p}`, 60, async () => conj((await publicadas(POR_MAPA, (p - 1) * POR_MAPA)).map((m) => loc(url(m as never), m.atualizada_em ?? m.publicada_em)).join("\n")));
export const mapaPaginas = () => memoria("sm:pg", 300, async () => {
  const c = await sql`select c.slug, max(coalesce(m.atualizada_em,m.publicada_em)) u from categorias c join materias m on (m.categoria_id=c.id or m.subcategoria_id=c.id) and m.status='publicada' where c.ativo group by c.slug`;
  const e = await sql`select e.tipo, e.slug, (select max(coalesce(m.atualizada_em,m.publicada_em)) from materia_entidades me join materias m on m.id=me.materia_id and m.status='publicada' where me.entidade_id=e.id) u from entidades e where ${ENTIDADE_PUBLICA()}`;
  const a = await sql`select a.slug, max(m.publicada_em) u from autores a join materias m on m.autor_id=a.id and m.status='publicada' group by a.slug`;
  return conj([loc("/"), ...c.map((l) => loc(`/${l.slug}/`, l.u)), ...e.map((l) => loc(`/${l.tipo}/${l.slug}/`, l.u)), ...a.map((l) => loc(`/autor/${l.slug}/`, l.u)), ...Object.keys(PAGINAS).map((k) => loc(`/${k}/`))].join("\n"));
});
/** Só as últimas 48 horas e no máximo mil URLs, como o Google News exige. Conteúdo pago fica de fora. */
export const mapaNews = () => memoria("sm:n", 30, async () => conj((await sql`select m.titulo, m.slug, c.slug cat, m.publicada_em from materias m join categorias c on c.id=m.categoria_id where m.status='publicada' and m.tipo<>'patrocinado' and m.publicada_em > now()-interval '48 hours' order by m.publicada_em desc limit 1000`).map((m) => loc(url(m as never), null, `<news:news><news:publication><news:name>Fator Político</news:name><news:language>pt</news:language></news:publication><news:publication_date>${iso(m.publicada_em)}</news:publication_date><news:title>${x(m.titulo)}</news:title></news:news>`)).join("\n"), ' xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"'));
export const mapaImagens = () => memoria("sm:im", 300, async () => conj((await sql`select m.slug, c.slug cat, i.arquivo, i.variantes from materias m join categorias c on c.id=m.categoria_id join imagens i on i.id=m.imagem_id where m.status='publicada' and i.autorizada order by m.publicada_em desc limit 10000`).map((m) => loc(url(m as never), null, `<image:image><image:loc>${x(`${SITE()}/midia/${m.variantes["16x9-1200-webp"] ?? m.arquivo}`)}</image:loc></image:image>`)).join("\n"), ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'));
export const mapaVideos = () => memoria("sm:v", 300, async () => conj((await sql`select v.*, m.slug, c.slug cat from videos v join materias m on m.id=v.materia_id and m.status='publicada' join categorias c on c.id=m.categoria_id where v.ativo limit 5000`).map((v) => loc(url(v as never), null, `<video:video><video:thumbnail_loc>https://i.ytimg.com/vi/${x(v.youtube_id)}/hqdefault.jpg</video:thumbnail_loc><video:title>${x(v.titulo)}</video:title><video:description>${x(v.descricao || v.titulo)}</video:description><video:player_loc>https://www.youtube-nocookie.com/embed/${x(v.youtube_id)}</video:player_loc>${v.duracao_s ? `<video:duration>${v.duracao_s}</video:duration>` : ""}<video:publication_date>${iso(v.publicado_em)}</video:publication_date></video:video>`)).join("\n"), ' xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"'));
export const adsTxt = async () => (await config("comercial")).ads_txt;

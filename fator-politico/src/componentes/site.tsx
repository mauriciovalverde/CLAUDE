import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { anuncio, url, type Cartao, type Imagem } from "@/lib/publico";
import { config } from "@/lib/config";
import { TIPOS } from "@/lib/materias";
import { dataHora, haQuanto } from "@/lib/texto";

const a = (href: string) => ({ href, prefetch: false as const });
/** Variantes geradas no envio; largura e altura fixas evitam salto de layout. */
export function Foto({ i, prop = "16x9", sizes, prioridade, decorativa }: { i: Imagem; prop?: "16x9" | "4x3" | "1x1"; sizes: string; prioridade?: boolean; decorativa?: boolean }) {
  const ws = [480, 800, 1200].filter((w) => i.variantes[`${prop}-${w}-webp`]), set = (f: string) => ws.map((w) => `/midia/${i.variantes[`${prop}-${w}-${f}`]} ${w}w`).join(", "), m = ws.at(-1) ?? 480, r = prop === "16x9" ? 9 / 16 : prop === "4x3" ? 3 / 4 : 1;
  return <picture><source type="image/avif" srcSet={set("avif")} sizes={sizes} /><img src={`/midia/${i.variantes[`${prop}-${ws[0] ?? 480}-webp`]}`} srcSet={set("webp")} sizes={sizes} width={m} height={Math.round(m * r)} alt={decorativa ? "" : i.alt} loading={prioridade ? "eager" : "lazy"} fetchPriority={prioridade ? "high" : "auto"} decoding="async" /></picture>;
}
export const Selo = ({ m }: { m: Cartao }) => m.tipo === "noticia" ? <Link className="cat" {...a(`/${m.cat}/`)}>{m.categoria}</Link> : <span className="cat selo">{TIPOS[m.tipo]}{m.patrocinador && `: ${m.patrocinador}`}</span>;
export function Card({ m, n = 3, foto = true, resumo }: { m: Cartao; n?: 2 | 3; foto?: boolean; resumo?: boolean }) {
  return <article className={foto && m.imagem ? "mini" : ""}>{foto && m.imagem && <Link className="fig0" {...a(url(m))} tabIndex={-1} aria-hidden="true"><Foto i={m.imagem} sizes="(min-width:1040px) 290px, (min-width:720px) 45vw, 118px" decorativa /></Link>}<div><Selo m={m} /><h3 className={`t${n}`}><Link {...a(url(m))}>{m.titulo}</Link></h3>{resumo && <p className="meta">{m.subtitulo}</p>}<p className="meta"><time dateTime={new Date(m.publicada_em).toISOString()}>{haQuanto(m.publicada_em)}</time></p></div></article>;
}
export const Lista = ({ l }: { l: Cartao[] }) => <div className="lista">{l.map((m) => <article key={m.id} className={m.imagem ? "ci" : ""}>{m.imagem && <Link {...a(url(m))} tabIndex={-1} aria-hidden="true"><Foto i={m.imagem} sizes="(min-width:720px) 270px, 100vw" decorativa /></Link>}<div><Selo m={m} /><h2 className="t2"><Link {...a(url(m))}>{m.titulo}</Link></h2><p className="r">{m.subtitulo}</p><p className="meta">{m.autor}, <time dateTime={new Date(m.publicada_em).toISOString()}>{dataHora(m.publicada_em)}</time></p></div></article>)}</div>;
export const Pags = ({ base, p, tem }: { base: string; p: number; tem: boolean }) => (p > 1 || tem) ? <nav className="pags" aria-label="Páginas">{p > 1 && <Link className="bt s" {...a(p === 2 ? base : `${base}${base.includes("?") ? "&" : "?"}p=${p - 1}`)}>Mais recentes</Link>}{tem && <Link className="bt s" {...a(`${base}${base.includes("?") ? "&" : "?"}p=${p + 1}`)}>Mais antigas</Link>}</nav> : null;
export const Bloco = ({ titulo, href, children }: { titulo: string; href?: string; children: ReactNode }) => <section className="bloco"><header><h2>{href ? <Link {...a(href)}>{titulo}</Link> : titulo}</h2>{href && <Link {...a(href)} aria-label={`Ver tudo de ${titulo}`}>Ver tudo</Link>}</header>{children}</section>;

/** Só ocupa espaço quando há anúncio vendido ou AdSense configurado; e aí a altura já nasce reservada. */
export async function Anuncio({ pos, cat }: { pos: "topo" | "lateral" | "materia" | "rodape"; cat?: string }) {
  await connection();
  const d = await anuncio(pos, cat);
  if (d) return <aside className={`ad ${pos}`} aria-label="Publicidade" data-anuncio={d.id} data-dispositivo={d.dispositivo}><small>Publicidade{d.cliente && ` · ${d.cliente}`}</small><a href={`/api/anuncio/${d.id}/`} rel="sponsored nofollow noopener" target="_blank"><img src={`/midia/${d.arquivo}`} width={d.largura} height={d.altura} alt={d.alt || `Anúncio de ${d.cliente}`} loading="lazy" style={{ maxHeight: pos === "lateral" ? 600 : 250, width: "auto" }} /></a></aside>;
  const c = await config("comercial"), slot = c.adsense_slots[pos];
  return c.adsense_cliente && slot ? <aside className={`ad ${pos}`} aria-label="Publicidade"><small>Publicidade</small><ins className="adsbygoogle" style={{ display: "block", width: "100%", minHeight: pos === "lateral" ? 600 : 90 }} data-ad-client={c.adsense_cliente} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" /></aside> : null;
}

import "../site.css";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Consentimento, ReverConsentimento } from "@/componentes/cliente";
import { categoriasPublicas, listar, url } from "@/lib/publico";
import { config, SITE } from "@/lib/config";
import { PAGINAS } from "@/lib/institucional";

export async function generateMetadata(): Promise<Metadata> {
  await connection(); const g = await config("google");
  return { metadataBase: new URL(SITE()), title: { default: "Fator Político: política, economia e justiça no Brasil", template: "%s | Fator Político" }, description: "Notícias de política, economia, justiça e segurança pública, com fontes abertas ao leitor.", openGraph: { siteName: "Fator Político", locale: "pt_BR", type: "website" }, twitter: { card: "summary_large_image" }, robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 }, icons: { icon: "/icone.svg", apple: "/apple-touch-icon.png" }, alternates: { types: { "application/rss+xml": "/rss.xml" } }, verification: g.verificacao ? { google: g.verificacao } : undefined };
}
export const viewport: Viewport = { themeColor: "#0b0b0c" };
export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection();
  const [cats, urg, e, g, com] = await Promise.all([categoriasPublicas(), listar({ urgente: true }, 1), config("empresa"), config("google"), config("comercial")]), menu = cats.filter((c) => c.no_menu);
  return <html lang="pt-BR"><body><a className="pular" href="#conteudo">Ir para o conteúdo</a>
    <header className="cab"><div className="cx"><Link href="/" prefetch={false} className="logo" aria-label="Fator Político, página inicial">FATOR<b>×</b>POLÍTICO</Link><form action="/busca/" role="search"><input type="search" name="q" placeholder="Buscar notícias" aria-label="Buscar notícias" required minLength={2} /><button>Buscar</button></form></div></header>
    <nav className="menu" aria-label="Categorias"><div className="cx"><ul>{menu.map((c) => <li key={c.slug}><Link prefetch={false} href={`/${c.slug}/`}>{c.nome}</Link></li>)}<li><Link prefetch={false} href="/colunistas/">Colunistas</Link></li><li><Link prefetch={false} href="/videos/">Vídeos</Link></li></ul></div></nav>
    {urg[0] && <aside className="urg" aria-label="Urgente"><div className="cx"><strong>Urgente</strong><Link prefetch={false} href={url(urg[0])}>{urg[0].titulo}</Link></div></aside>}
    <main id="conteudo">{children}</main>
    <footer className="rod"><div className="cx"><div className="g"><section><h2>Seções</h2><ul>{menu.map((c) => <li key={c.slug}><Link prefetch={false} href={`/${c.slug}/`}>{c.nome}</Link></li>)}<li><Link prefetch={false} href="/especiais/">Reportagens especiais</Link></li></ul></section><section><h2>Institucional</h2><ul>{Object.entries(PAGINAS).filter(([k]) => k !== "robo").map(([k, p]) => <li key={k}><Link prefetch={false} href={`/${k}/`}>{p.titulo}</Link></li>)}</ul></section><section><h2>Acompanhe</h2><ul><li><Link prefetch={false} href="/meus-assuntos/">Meus assuntos</Link></li><li><a href="/rss.xml">RSS</a></li><li><Link prefetch={false} href="/newsletter/">Newsletter</Link></li>{e.redes.map((r) => <li key={r}><a href={r} rel="me noopener">{new URL(r).hostname.replace("www.", "")}</a></li>)}{(g.ga4_medicao || com.adsense_cliente) && <li><ReverConsentimento /></li>}</ul></section></div><p className="fim">{e.razao_social || "Fator Político"}{e.cnpj && `, CNPJ ${e.cnpj}`}</p></div></footer>
    <Consentimento ga4={g.ga4_medicao} adsense={com.adsense_cliente} /></body></html>;
}

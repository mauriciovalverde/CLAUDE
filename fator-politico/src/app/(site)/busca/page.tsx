import type { Metadata } from "next";
import Link from "next/link";
import { Lista, Pags } from "@/componentes/site";
import { listar } from "@/lib/publico";
import { ENTIDADE_PUBLICA } from "@/lib/materias";
import { sql } from "@/lib/db";
export const metadata: Metadata = { title: "Busca", robots: { index: false, follow: true } };
export default async function Busca({ searchParams }: { searchParams: Promise<{ q?: string; p?: string }> }) {
  const s = await searchParams, q = (s.q ?? "").slice(0, 120).trim(), p = Math.max(1, Math.min(50, Number(s.p) || 1));
  const [l, e] = q.length > 1 ? await Promise.all([listar({ busca: q }, 21, p, 20), sql`select nome, tipo, slug from entidades e where (nome ilike ${`%${q.replace(/[%_\\]/g, "")}%`} or ${q} = any(apelidos)) and ${ENTIDADE_PUBLICA()} limit 6`]) : [[], []];
  return <div className="cx"><header className="tit-pag"><h1>{q ? `Resultados para “${q}”` : "Busca"}</h1></header>{e.length > 0 && <div className="tags" style={{ marginTop: 0 }}>{e.map((x) => <Link prefetch={false} key={x.slug} href={`/${x.tipo}/${x.slug}/`}>{x.nome}</Link>)}</div>}{l.length ? <Lista l={l.slice(0, 20)} /> : q && <p>Nada encontrado. Tente outras palavras ou o nome de uma pessoa ou órgão.</p>}<Pags base={`/busca/?q=${encodeURIComponent(q)}`} p={p} tem={l.length > 20} /></div>;
}

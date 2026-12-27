import { listar, url } from "@/lib/publico";
import { SITE } from "@/lib/config";
import { sql } from "@/lib/db";
export const dynamic = "force-dynamic";
/** Leitura pública do que já está publicado: ?categoria=, ?assunto=/personagem/x/, ?n= (até 50), ?p=. */
export async function GET(r: Request) {
  const q = new URL(r.url).searchParams, n = Math.max(1, Math.min(50, Math.trunc(Number(q.get("n"))) || 20)), p = Math.max(1, Math.min(200, Math.trunc(Number(q.get("p"))) || 1)), a = q.get("assunto"), cat = q.get("categoria");
  let entidade: number | undefined;
  if (a) { const [, tipo = "", slug = ""] = a.split("/"); const [e] = await sql`select id from entidades where tipo=${tipo} and slug=${slug}`; if (!e) return Response.json({ materias: [] }); entidade = e.id; }
  const l = await listar({ ...(entidade ? { entidade } : {}), ...(cat ? { categoria: cat } : {}) }, n, p);
  return Response.json({ materias: l.map((m) => ({ id: m.id, titulo: m.titulo, subtitulo: m.subtitulo, tipo: m.tipo, categoria: m.categoria, autor: m.autor, url: SITE() + url(m), imagem: m.imagem?.variantes.og ? `${SITE()}/midia/${m.imagem.variantes.og}` : null, publicada_em: m.publicada_em, atualizada_em: m.atualizada_em })) }, { headers: { "cache-control": "public, max-age=30" } });
}

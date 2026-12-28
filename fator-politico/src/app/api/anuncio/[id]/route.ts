import { sql } from "@/lib/db";
import { dispositivo, ehRobo } from "@/lib/medir";
export const dynamic = "force-dynamic";
export async function GET(r: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id), [a] = Number.isSafeInteger(id) ? await sql`select destino from anuncios where id=${id} and ativo and now() between inicio and fim` : [];
  if (!a) return new Response(null, { status: 302, headers: { location: "/" } });
  const ua = r.headers.get("user-agent") ?? "";
  if (!ehRobo(ua)) await sql`insert into anuncio_metricas (anuncio_id,dia,dispositivo,cliques) values (${id},(now() at time zone 'America/Sao_Paulo')::date,${dispositivo(ua)},1) on conflict (anuncio_id,dia,dispositivo) do update set cliques=anuncio_metricas.cliques+1`;
  return new Response(null, { status: 302, headers: { location: a.destino, "cache-control": "no-store", "referrer-policy": "origin" } });
}

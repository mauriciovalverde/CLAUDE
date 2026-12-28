import { sql } from "@/lib/db";
import { config } from "@/lib/config";
export const dynamic = "force-dynamic";
/** Para o monitor externo: banco respondendo e worker com sinal nos últimos 2 minutos. Sem detalhes internos. */
export async function GET() {
  try { await sql`select 1`; const { worker_visto_em: w } = await config("operacao"), vivo = !!w && Date.now() - +new Date(w) < 120_000; return Response.json({ banco: true, worker: vivo }, { status: vivo ? 200 : 503, headers: { "cache-control": "no-store" } }); }
  catch { return Response.json({ banco: false }, { status: 503 }); }
}

import { z } from "zod";
import { sql } from "@/lib/db";
import { hmac } from "@/lib/cripto";
import { ipHash, limitar } from "@/lib/auth";
import { dispositivo, ehRobo, origem } from "@/lib/medir";
import { SITE } from "@/lib/config";

const id = z.string().uuid(), n = z.number().int().positive().max(2 ** 40), c = z.string().max(300).startsWith("/");
const M = z.discriminatedUnion("t", [z.object({ t: z.literal("v"), id, c, m: n.optional(), r: z.string().max(2000).optional(), u: z.string().max(60).nullish() }), z.object({ t: z.literal("s"), id, s: z.number().int().min(0).max(14400), p: z.number().int().min(0).max(100) }), z.object({ t: z.literal("a"), id: n }), z.object({ t: z.literal("mi"), id: n }), z.object({ t: z.literal("mc"), id: n }), z.object({ t: z.literal("w"), n: z.enum(["LCP", "INP", "CLS"]), x: z.number().min(0).max(120000), c })]);
const nada = () => new Response(null, { status: 204 });
/** Medição própria. O visitante é um HMAC de IP + navegador + dia: muda à meia-noite e não volta ao IP. */
export async function POST(r: Request) {
  const ua = r.headers.get("user-agent") ?? "", site = r.headers.get("origin");
  if (ehRobo(ua) || (site && site !== SITE() && site !== process.env.ORIGEM_EXTRA) || Number(r.headers.get("content-length") ?? 0) > 5000) return nada();
  const p = M.safeParse(await r.json().catch(() => null)); if (!p.success) return new Response(null, { status: 400 });
  const ip = await ipHash(); if (!(await limitar(`a:${ip}`, 400, 300))) return new Response(null, { status: 429 });
  const m = p.data, d = dispositivo(ua), hoje = new Date().toLocaleDateString("sv", { timeZone: "America/Sao_Paulo" });
  if (m.t === "v") await sql`insert into visitas (id,caminho,materia_id,visitante,origem,referencia,dispositivo) select ${m.id},${m.c},(select id from materias where id=${m.m ?? 0} and status='publicada'),${hmac(`${hoje}:${ip}:${ua}`).slice(0, 24)},${origem(m.r ?? "", m.u ?? null, new URL(SITE()).hostname)},${(() => { try { return new URL(m.r ?? "").hostname.slice(0, 120); } catch { return ""; } })()},${d} on conflict do nothing`;
  else if (m.t === "s") await sql`update visitas set segundos=greatest(segundos,${m.s}), rolagem=greatest(rolagem,${m.p}), visto_em=now() where id=${m.id} and quando > now()-interval '6 hours'`;
  else if (m.t === "a") await sql`insert into anuncio_metricas (anuncio_id,dia,dispositivo,impressoes) select id,${hoje},${d},1 from anuncios where id=${m.id} on conflict (anuncio_id,dia,dispositivo) do update set impressoes=anuncio_metricas.impressoes+1`;
  else if (m.t === "mi") await sql`update manchetes set impressoes=impressoes+1 where id=${m.id} and em_teste`;
  else if (m.t === "mc") await sql`update manchetes set cliques=cliques+1 where id=${m.id} and em_teste`;
  else await sql`insert into vitais (metrica,valor,dispositivo,caminho) values (${m.n},${m.x},${d},${m.c})`;
  return nada();
}

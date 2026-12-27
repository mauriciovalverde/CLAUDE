import { z } from "zod";
import { emailPronto, inscrever } from "@/lib/newsletter";
import { ipHash, limitar } from "@/lib/auth";
import { hmac } from "@/lib/cripto";
import { registrarErro } from "@/lib/registro";
const M = z.object({ email: z.string().trim().toLowerCase().email().max(200), aceite: z.string(), site: z.string().max(200).default(""), tempo: z.number() });
export async function POST(r: Request) {
  const p = M.safeParse(await r.json().catch(() => null)); if (!p.success) return Response.json({ erro: "Informe um e-mail válido." }, { status: 400 });
  if (p.data.site || p.data.tempo < 1500) return Response.json({ ok: true });
  if (!(await emailPronto())) return Response.json({ erro: "As inscrições ainda não foram abertas." }, { status: 503 });
  // Limite por IP e por destinatário: ninguém usa o formulário para encher a caixa de outra pessoa.
  if (!(await limitar(`nl:${await ipHash()}`, 5, 3600)) || !(await limitar(`nl:${hmac(p.data.email).slice(0, 24)}`, 2, 86400))) return Response.json({ erro: "Muitas tentativas. Tente mais tarde." }, { status: 429 });
  try { await inscrever(p.data.email); return Response.json({ ok: true }); } catch (e) { await registrarErro("newsletter", e); return Response.json({ erro: "Não foi possível enviar a confirmação. Tente mais tarde." }, { status: 502 }); }
}

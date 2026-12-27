import { z } from "zod";
import { sql } from "@/lib/db";
import { cifrar } from "@/lib/cripto";
import { ipHash, limitar } from "@/lib/auth";
import { alertar } from "@/lib/registro";
const M = z.object({ tipo: z.enum(["contato", "denuncia", "erro", "direito_resposta", "anuncie"]), materia: z.number().int().positive().optional(), nome: z.string().trim().max(120).default(""), email: z.union([z.literal(""), z.string().trim().email().max(200)]).default(""), texto: z.string().trim().min(15).max(8000), aceite: z.string(), site: z.string().max(200).default(""), tempo: z.number() });
export async function POST(r: Request) {
  if (Number(r.headers.get("content-length") ?? 0) > 40_000) return Response.json({ erro: "Mensagem grande demais." }, { status: 413 });
  const p = M.safeParse(await r.json().catch(() => null)); if (!p.success) return Response.json({ erro: "Confira os campos: a mensagem precisa ter pelo menos 15 letras." }, { status: 400 });
  const m = p.data; if (m.site || m.tempo < 2500) return Response.json({ ok: true }); // robô: finge que deu certo
  if (m.tipo !== "denuncia" && (!m.nome || !m.email)) return Response.json({ erro: "Preencha nome e e-mail." }, { status: 400 });
  if (!(await limitar(`msg:${await ipHash()}`, 5, 3600))) return Response.json({ erro: "Muitas mensagens em pouco tempo. Tente mais tarde." }, { status: 429 });
  await sql`insert into mensagens (tipo,materia_id,nome,email,texto_cifrado) values (${m.tipo},(select id from materias where id=${m.materia ?? 0}),${m.tipo === "denuncia" ? "" : m.nome},${m.tipo === "denuncia" ? "" : m.email},${cifrar(m.tipo === "denuncia" ? `${m.nome || m.email ? `Contato: ${m.nome} ${m.email}\n\n` : ""}${m.texto}` : m.texto)})`;
  await alertar("mensagem", { contato: "Nova mensagem de leitor", denuncia: "Nova denúncia", erro: "Leitor comunicou um erro", direito_resposta: "Pedido de direito de resposta", anuncie: "Pedido de proposta comercial" }[m.tipo], { link: "/admin/mensagens/" });
  return Response.json({ ok: true });
}

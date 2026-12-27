import { sql, json } from "./db";
export const auditar = (u: { id: number; nome: string } | null, acao: string, alvo = "", detalhe: unknown = {}) =>
  sql`insert into auditoria (usuario_id, usuario_nome, acao, alvo, detalhe) values (${u?.id ?? null}, ${u?.nome ?? "sistema"}, ${acao}, ${alvo}, ${json(detalhe)})`;
export async function registrarErro(origem: string, e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  console.error(`[${origem}]`, m);
  try { await sql`insert into erros_sistema (origem, mensagem, detalhe) values (${origem}, ${m.slice(0, 500)}, ${(e instanceof Error ? e.stack ?? "" : "").slice(0, 4000)})`; } catch { /* banco fora do ar: já está no console */ }
}
export const alertar = (tipo: string, titulo: string, o: { detalhe?: string; link?: string; chave?: string } = {}) =>
  sql`insert into alertas (tipo, titulo, detalhe, link, chave) values (${tipo}, ${titulo}, ${o.detalhe ?? ""}, ${o.link ?? null}, ${o.chave ?? null}) on conflict (chave) do nothing`;

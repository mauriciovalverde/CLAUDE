import { sql, json } from "./db";
import { registrarErro } from "./registro";

export type Grupo = "coleta" | "ia" | "geral";
export type Trabalho = { id: number; tipo: string; dados: Record<string, never>; tentativas: number; max_tentativas: number };
/** `chave` impede dois trabalhos iguais ativos ao mesmo tempo. */
export async function enfileirar(tipo: string, dados: object = {}, o: { chave?: string; grupo?: Grupo; prioridade?: number; em?: Date; max?: number } = {}) {
  const [l] = await sql`insert into fila (tipo, grupo, dados, chave, prioridade, executar_em, max_tentativas)
    values (${tipo}, ${o.grupo ?? "geral"}, ${json(dados)}, ${o.chave ?? null}, ${o.prioridade ?? 5}, ${o.em ?? new Date()}, ${o.max ?? 3})
    on conflict (chave) where status in ('pendente','rodando') do nothing returning id`;
  return (l?.id as number | undefined) ?? null;
}
const POSSE_MIN = 15;
export async function pegar(grupo: Grupo): Promise<Trabalho | null> {
  const [t] = await sql<Trabalho[]>`update fila set status='rodando', tentativas = tentativas + 1, bloqueado_ate = now() + ${POSSE_MIN} * interval '1 minute'
    where id = (select id from fila where grupo = ${grupo} and status = 'pendente' and executar_em <= now() order by prioridade, executar_em for update skip locked limit 1)
    returning id, tipo, dados, tentativas, max_tentativas`;
  return t ?? null;
}
export async function executar(t: Trabalho, f: (t: Trabalho) => Promise<unknown>) {
  try { await f(t); await sql`update fila set status='concluido', terminado_em=now(), erro=null where id=${t.id}`; }
  catch (e) {
    const m = e instanceof Error ? e.message : String(e), acabou = t.tentativas >= t.max_tentativas || (e as { definitivo?: boolean }).definitivo;
    await sql`update fila set status=${acabou ? "falhou" : "pendente"}, erro=${m.slice(0, 1000)}, terminado_em=${acabou ? new Date() : null}, executar_em = now() + ${30 * 4 ** (t.tentativas - 1)} * interval '1 second' where id=${t.id}`;
    if (acabou) await registrarErro(`fila:${t.tipo}`, e);
  }
}
/** Trabalhos de um processo que morreu voltam para a fila quando a posse vence. */
export const recuperarOrfaos = () => sql`update fila set status = case when tentativas >= max_tentativas then 'falhou' else 'pendente' end, erro = 'processo interrompido' where status='rodando' and bloqueado_ate < now()`;

import type { z } from "zod";
import { z as zod } from "zod";
import { sql, json } from "../db";
import { config, type TarefaIA, type Config } from "../config";
import { sha256 } from "../cripto";
import { alertar } from "../registro";
import { chamarProvedor, ErroIA, type Resposta } from "./provedores";

export { ErroIA };
/** Falta uma pessoa colar a resposta no painel (modo assistido, sem API). */
export class AguardandoResposta extends Error { constructor(public pedidoId: number) { super("Aguardando resposta no modo assistido"); } }
export class OrcamentoEsgotado extends ErroIA { constructor(m: string) { super(m, true); } }

const VERSAO = "v1";
export const chaveCache = (tarefa: string, sistema: string, usuario: string) => sha256([VERSAO, tarefa, sistema, usuario].join("\u0000"));
export function custo(precos: Config["ia"]["precos"], modelo: string, u: Pick<Resposta, "entrada" | "saida" | "cacheLida" | "cacheEscrita">) {
  const p = precos[modelo]; if (!p) return null;
  // Leitura de cache contada a 10% e gravação a 125% da entrada: teto dos preços publicados, nunca abaixo do cobrado.
  return (u.entrada * p[0] + u.cacheLida * p[0] * 0.1 + u.cacheEscrita * p[0] * 1.25 + u.saida * p[1]) / 1e6;
}
/** Meia-noite e virada de mês contam pelo horário de Brasília. */
export async function gastos(tx: typeof sql = sql) {
  const [g] = await tx`select coalesce(sum(custo_usd+reservado_usd) filter (where quando >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),0)::float dia,
    coalesce(sum(custo_usd+reservado_usd),0)::float mes from ia_chamadas where quando >= date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`;
  return { dia: g!.dia as number, mes: g!.mes as number };
}
/** Reserva o custo máximo antes de chamar, para chamadas simultâneas não furarem o limite. */
async function reservar(c: Config["ia"], tarefa: string, provedor: string, modelo: string, teto: number, execucaoId: number | null) {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7001)`;
    const g = await gastos(tx as never);
    if (!(c.limite_dia_usd > 0) || !(c.limite_mes_usd > 0)) throw new OrcamentoEsgotado("Orçamento de IA não configurado: defina os limites diário e mensal");
    if (g.dia + teto > c.limite_dia_usd) throw new OrcamentoEsgotado(`Limite diário de IA: US$ ${g.dia.toFixed(2)} de US$ ${c.limite_dia_usd.toFixed(2)}, e esta chamada pode custar até US$ ${teto.toFixed(2)}`);
    if (g.mes + teto > c.limite_mes_usd) throw new OrcamentoEsgotado(`Limite mensal de IA: US$ ${g.mes.toFixed(2)} de US$ ${c.limite_mes_usd.toFixed(2)}, e esta chamada pode custar até US$ ${teto.toFixed(2)}`);
    const [l] = await tx`insert into ia_chamadas (tarefa,provedor,modelo,execucao_id,reservado_usd,status) values (${tarefa},${provedor},${modelo},${execucaoId},${teto},'reservada') returning id`;
    return l!.id as number;
  });
}

export function lerResposta<T>(texto: string, esquema: z.ZodType<T>): T {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const ini = limpo.indexOf("{"), fim = limpo.lastIndexOf("}");
  let v: unknown;
  try { v = JSON.parse(limpo.slice(ini, fim + 1)); } catch { throw new ErroIA("A resposta não é um JSON válido"); }
  const r = esquema.safeParse(v);
  if (!r.success) throw new ErroIA(`Resposta fora do formato: ${r.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return r.data;
}

export async function pedir<T>(tarefa: TarefaIA, o: { sistema: string; usuario: string; esquema: z.ZodType<T>; execucaoId?: number | null; maxSaida?: number }): Promise<{ dados: T; custo: number; cache: boolean }> {
  const c = await config("ia"), t = c.tarefas[tarefa], chave = chaveCache(tarefa, o.sistema, o.usuario);
  const [k] = await sql`select resposta from ia_cache where chave=${chave}`;
  if (k) return { dados: o.esquema.parse(k.resposta), custo: 0, cache: true };
  if (t.provedor === "assistida") {
    const prompt = `${o.sistema}\n\n${o.usuario}\n\nResponda somente com um objeto JSON que siga este esquema, sem comentários:\n${JSON.stringify(zod.toJSONSchema(o.esquema))}`;
    const [p] = await sql`insert into ia_pedidos (chave,tarefa,execucao_id,prompt) values (${chave},${tarefa},${o.execucaoId ?? null},${prompt}) on conflict (chave) do update set execucao_id=excluded.execucao_id, status='aberto' returning id`;
    throw new AguardandoResposta(p!.id);
  }
  const maxSaida = o.maxSaida ?? 16_000, preco = c.precos[t.modelo];
  if (!preco) throw new ErroIA(`Informe o preço do modelo ${t.modelo} em Painel > Inteligência artificial antes de usá-lo`, true);
  const teto = (((o.sistema.length + o.usuario.length) / 2.5 + 2000) * preco[0] * 1.25 + maxSaida * preco[1]) / 1e6;
  const id = await reservar(c, tarefa, t.provedor, t.modelo, teto, o.execucaoId ?? null), t0 = Date.now();
  const fechar = async (u: Resposta | undefined, erro?: string) => {
    // Sem uso informado (queda de rede), mantém a reserva: melhor contar a mais que estourar o limite.
    const valor = u ? custo(c.precos, u.modelo, u) ?? custo(c.precos, t.modelo, u)! : erro && /HTTP 4|Credencial|Claude:/.test(erro) ? 0 : teto;
    await sql`update ia_chamadas set status=${erro ? "erro" : "ok"}, erro=${erro?.slice(0, 500) ?? null}, reservado_usd=0, custo_usd=${valor}, modelo=${u?.modelo ?? t.modelo}, tokens_entrada=${(u?.entrada ?? 0) + (u?.cacheEscrita ?? 0)}, tokens_saida=${u?.saida ?? 0}, tokens_cache=${u?.cacheLida ?? 0}, ms=${Date.now() - t0} where id=${id}`;
    return valor;
  };
  let r: Resposta;
  try { r = await chamarProvedor(t.provedor, { modelo: t.modelo, sistema: o.sistema, usuario: o.usuario, esquema: o.esquema, esforco: t.esforco, maxSaida }); }
  catch (e) { await fechar(e instanceof ErroIA ? e.uso : undefined, (e as Error).message); throw e; }
  let dados: T;
  try { dados = lerResposta(r.texto, o.esquema); } catch (e) { await fechar(r, (e as Error).message); throw e; }
  const valor = await fechar(r);
  await sql`insert into ia_cache (chave,tarefa,resposta,provedor,modelo,execucao_id) values (${chave},${tarefa},${json(dados)},${t.provedor},${r.modelo},${o.execucaoId ?? null}) on conflict do nothing`;
  await avisarOrcamento(c);
  return { dados, custo: valor, cache: false };
}
async function avisarOrcamento(c: Config["ia"]) {
  const g = await gastos(), hoje = new Date().toLocaleDateString("sv", { timeZone: "America/Sao_Paulo" });
  if (g.dia >= c.limite_dia_usd * c.alerta_pct / 100) await alertar("orcamento", `IA usou ${Math.round(g.dia / c.limite_dia_usd * 100)}% do limite diário`, { link: "/admin/ia/", chave: `orc-dia-${hoje}` });
  if (g.mes >= c.limite_mes_usd * c.alerta_pct / 100) await alertar("orcamento", `IA usou ${Math.round(g.mes / c.limite_mes_usd * 100)}% do limite mensal`, { link: "/admin/ia/", chave: `orc-mes-${hoje.slice(0, 7)}` });
}

/** Grava a resposta colada por uma pessoa e devolve a execução que esperava por ela. */
export async function responderPedido(id: number, texto: string, esquemas: Record<string, z.ZodType>) {
  const [p] = await sql`select * from ia_pedidos where id=${id}`;
  if (!p) throw new Error("Pedido não encontrado");
  const dados = lerResposta(texto, esquemas[p.tarefa as string]!);
  await sql.begin(async (tx) => {
    await tx`insert into ia_cache (chave,tarefa,resposta,provedor,modelo,execucao_id) values (${p.chave},${p.tarefa},${json(dados)},'assistida','informado pela redação',${p.execucao_id}) on conflict (chave) do update set resposta=excluded.resposta`;
    await tx`update ia_pedidos set status='respondido', respondido_em=now() where id=${id}`;
  });
  return p.execucao_id as number | null;
}

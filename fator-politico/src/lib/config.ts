import { sql, json } from "./db";
import { cifrar, decifrar } from "./cripto";

export type Modo = "manual" | "semi" | "automatico";
export type TarefaIA = "classificacao" | "verificacao" | "redacao" | "revisao" | "seo" | "titulos" | "resumos";
export type Provedor = "assistida" | "anthropic" | "openai" | "gemini" | "compativel";
export const TAREFAS: Record<TarefaIA, string> = {
  classificacao: "Classificação (mesmo acontecimento?)", verificacao: "Verificação de fatos", redacao: "Redação", revisao: "Revisão",
  seo: "SEO", titulos: "Criação de títulos", resumos: "Resumos e redes sociais",
};
const tarefa = { provedor: "assistida" as Provedor, modelo: "claude-opus-5-6", esforco: "medium" as "low" | "medium" | "high" };

export const PADRAO = {
  publicacao: { modo: "semi" as Modo, parada: false, max_hora: 4, max_dia: 40, min_fontes: 2, min_fatos: 4, seo_minimo: 75, exigir_imagem: false },
  producao: { automatica: false, pontuacao_minima: 70, max_dia: 30 },
  ia: {
    limite_dia_usd: 0, limite_mes_usd: 0, alerta_pct: 80,
    tarefas: { classificacao: { ...tarefa, esforco: "low" as const }, verificacao: tarefa, redacao: tarefa, revisao: tarefa, seo: { ...tarefa, esforco: "low" as const }, titulos: { ...tarefa, esforco: "low" as const }, resumos: { ...tarefa, esforco: "low" as const } } as Record<TarefaIA, typeof tarefa>,
    // US$ por milhão de tokens [entrada, saída]. Modelo sem preço não é chamado: o limite de gastos dependeria de adivinhação.
    precos: { "claude-opus-5-6": [4, 20], "claude-sonnet-5-6": [2, 10], "claude-haiku-5-5": [0.1, 0.5], "claude-opus-5-5": [4, 20], "claude-opus-4-8": [5, 25], "claude-sonnet-5": [2, 10] } as Record<string, [number, number]>,
  },
  capa: { modo: "hibrida" as "automatica" | "manual" | "hibrida", teste_manchetes: false },
  empresa: { razao_social: "", cnpj: "", endereco: "", email: "", telefone: "", responsavel: "", encarregado_lgpd: "", redes: [] as string[] },
  comercial: { adsense_cliente: "", ads_txt: "", adsense_slots: { topo: "", lateral: "", materia: "", rodape: "" } as Record<string, string> },
  google: { ga4_medicao: "", ga4_propriedade: "", gsc_site: "", verificacao: "" },
  distribuicao: { automatica: false, canais: { telegram: false, facebook: false, webhook: false } as Record<string, boolean>, telegram_chat: "", facebook_pagina: "", webhook_url: "" },
  newsletter: { remetente: "", cloudflare_zona: "" },
  operacao: { dias_itens: 90, dias_visitas: 180, worker_visto_em: "" },
};
export type Config = typeof PADRAO;

const juntar = (base: unknown, sobre: unknown): unknown => {
  if (sobre === undefined || sobre === null) return base;
  if (base && typeof base === "object" && !Array.isArray(base) && typeof sobre === "object")
    return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(sobre)])].map((k) => [k, juntar((base as Record<string, unknown>)[k], (sobre as Record<string, unknown>)[k])]));
  return sobre;
};

export async function config<K extends keyof Config>(chave: K): Promise<Config[K]> {
  const [l] = await sql`select valor from configuracoes where chave = ${chave}`;
  return juntar(PADRAO[chave], l?.valor) as Config[K];
}
export async function salvarConfig<K extends keyof Config>(chave: K, parcial: Partial<Config[K]>) {
  // Junta no próprio banco: salvar um formulário nunca desfaz uma parada de emergência acionada no mesmo instante.
  await sql`insert into configuracoes (chave, valor) values (${chave}, ${json(parcial)}) on conflict (chave) do update set valor = configuracoes.valor || excluded.valor, atualizado_em = now()`;
}

export const SEGREDOS = {
  ANTHROPIC_API_KEY: "Claude (Anthropic)", OPENAI_API_KEY: "OpenAI", GEMINI_API_KEY: "Gemini", COMPATIVEL_API_KEY: "Serviço compatível: chave", COMPATIVEL_URL: "Serviço compatível: endereço",
  GOOGLE_CONTA_SERVICO: "Conta de serviço Google (JSON)", RESEND_API_KEY: "Resend (e-mails)", TELEGRAM_BOT_TOKEN: "Bot do Telegram",
  FACEBOOK_PAGE_TOKEN: "Página do Facebook", WEBHOOK_SEGREDO: "Assinatura do webhook", CLOUDFLARE_API_TOKEN: "Cloudflare (limpar cache)",
} as const;
export type Segredo = keyof typeof SEGREDOS;
export async function segredo(chave: Segredo): Promise<string | null> {
  if (process.env[chave]) return process.env[chave]!;
  const [l] = await sql`select valor_cifrado from segredos where chave = ${chave}`;
  return l ? decifrar(l.valor_cifrado) : null;
}
export async function salvarSegredo(chave: Segredo, valor: string) {
  if (!valor) await sql`delete from segredos where chave = ${chave}`;
  else await sql`insert into segredos (chave, valor_cifrado) values (${chave}, ${cifrar(valor)}) on conflict (chave) do update set valor_cifrado = excluded.valor_cifrado, atualizado_em = now()`;
}
export async function segredosConfigurados() {
  const l = await sql`select chave from segredos`;
  const s = new Set(l.map((x) => x.chave as string));
  return Object.fromEntries(Object.keys(SEGREDOS).map((k) => [k, process.env[k] ? "ambiente" : s.has(k) ? "painel" : null])) as Record<Segredo, "ambiente" | "painel" | null>;
}
export const SITE = () => (process.env.SITE_URL ?? "https://fatorpolitico.com.br").replace(/\/$/, "");

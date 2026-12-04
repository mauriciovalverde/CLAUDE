// Central de Disparos WhatsApp: tipos, rótulos e acesso ao banco/Edge Functions.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { baixarArquivo, csv } from "@/lib/br";

export const db = supabase as any;

export type Consent = "pendente" | "autorizado" | "negado" | "revogado";
export type Contato = {
  id: string; nome: string; telefone: string; cidade: string | null; bairro: string | null; uf: string | null; categoria: string | null;
  etiquetas: string[]; origem: string | null; observacoes: string | null; consentimento: Consent; consentimento_em: string | null;
  consentimento_origem: string | null; consentimento_evidencia: string | null; descadastrado_em: string | null; created_at: string;
  ultima_msg_recebida_em: string | null; grupos?: { id: string; nome: string; cor: string }[];
};
export type Grupo = { id: string; nome: string; descricao: string | null; cor: string; origem: string; created_at: string; n?: number };
export type Modelo = {
  id: string; nome: string; nome_meta: string | null; idioma: string; categoria: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  cabecalho_tipo: "nenhum" | "texto" | "imagem" | "video" | "documento"; cabecalho_texto: string | null; corpo: string; rodape: string | null;
  botoes: { tipo: "resposta" | "url"; texto: string; url?: string }[]; variaveis: string[]; exemplos: string[];
  status_meta: "rascunho" | "pendente" | "aprovado" | "rejeitado" | "pausado" | "desativado"; motivo_meta: string | null; sincronizado_em: string | null;
};
export type Filtros = {
  busca?: string; cidades?: string[]; bairros?: string[]; categorias?: string[]; etiquetas?: string[]; etiquetas_modo?: "qualquer" | "todas";
  grupos?: string[]; sem_grupo?: boolean; origens?: string[]; consentimento?: Consent[]; somente_elegiveis?: boolean; criado_de?: string; criado_ate?: string;
};
export type Selecao = { contatos: string[]; grupos: string[]; filtros: Filtros | null; excluir: string[] };
export type Campanha = {
  id: string; nome: string; tipo: "modelo" | "texto"; modelo_id: string | null; texto: string | null; variaveis: string[];
  midia_tipo: "nenhuma" | "imagem" | "video" | "documento"; midia_url: string | null; midia_nome: string | null; selecao: Selecao;
  status: "rascunho" | "agendada" | "na_fila" | "enviando" | "pausada" | "concluida" | "cancelada"; agendada_para: string | null; fuso: string;
  total_destinatarios: number; total_bloqueados: number; custo_estimado: number | null; custo_efetivo: number | null; moeda: string;
  created_at: string; confirmada_em: string | null; iniciada_em: string | null; concluida_em: string | null; cancelada_em: string | null;
};
export type Opcoes = { cidades: { v: string; n: number }[]; bairros: { v: string; n: number }[]; categorias: { v: string; n: number }[]; etiquetas: { v: string; n: number }[]; origens: { v: string; n: number }[]; grupos: (Grupo & { n: number })[] };

export const CONSENT: Record<Consent, { l: string; tom: string }> = {
  autorizado: { l: "Autorizado", tom: "green" }, pendente: { l: "Sem consentimento", tom: "amber" },
  negado: { l: "Não autorizou", tom: "red" }, revogado: { l: "Descadastrado", tom: "red" },
};
export const STATUS_CAMPANHA: Record<Campanha["status"], { l: string; tom: string }> = {
  rascunho: { l: "Rascunho", tom: "navy" }, agendada: { l: "Agendada", tom: "blue" }, na_fila: { l: "Na fila", tom: "blue" },
  enviando: { l: "Enviando", tom: "amber" }, pausada: { l: "Pausada", tom: "amber" }, concluida: { l: "Concluída", tom: "green" }, cancelada: { l: "Cancelada", tom: "red" },
};
export const STATUS_DEST: Record<string, { l: string; tom: string }> = {
  pendente: { l: "Aguardando", tom: "navy" }, processando: { l: "Enviando", tom: "amber" }, bloqueado: { l: "Bloqueado", tom: "red" },
  enviado: { l: "Enviado", tom: "blue" }, entregue: { l: "Entregue", tom: "blue" }, lido: { l: "Lido", tom: "green" },
  respondido: { l: "Respondeu", tom: "green" }, falhou: { l: "Falhou", tom: "red" }, cancelado: { l: "Cancelado", tom: "navy" },
};
export const STATUS_MODELO: Record<Modelo["status_meta"], { l: string; tom: string }> = {
  rascunho: { l: "Rascunho (não enviado à Meta)", tom: "navy" }, pendente: { l: "Em análise na Meta", tom: "amber" }, aprovado: { l: "Aprovado pela Meta", tom: "green" },
  rejeitado: { l: "Rejeitado pela Meta", tom: "red" }, pausado: { l: "Pausado pela Meta", tom: "amber" }, desativado: { l: "Desativado pela Meta", tom: "red" },
};
export const CATEGORIA_MODELO: Record<Modelo["categoria"], string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
export const FUSOS = ["America/Bahia", "America/Sao_Paulo", "America/Recife", "America/Fortaleza", "America/Belem", "America/Manaus", "America/Cuiaba", "America/Porto_Velho", "America/Rio_Branco", "America/Noronha"];

export const selecaoVazia = (): Selecao => ({ contatos: [], grupos: [], filtros: null, excluir: [] });
export const filtrosAtivos = (f: Filtros | null | undefined) =>
  !!f && Object.entries(f).some(([k, v]) => k !== "etiquetas_modo" && (Array.isArray(v) ? v.length > 0 : !!v));

/** Lança o erro do Supabase com a mensagem em português vinda do banco. */
export async function rpc<T = any>(nome: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
}

/** Chama a Edge Function wa-api. Se a função não estiver publicada, devolve um erro claro. */
export async function waApi<T = any>(acao: string, extra: Record<string, unknown> = {}): Promise<T & { erro?: string; naoInstalada?: boolean }> {
  try {
    const { data, error } = await db.functions.invoke("wa-api", { body: { acao, ...extra } });
    if (error) {
      let msg = error.message as string;
      try { const ctx = await error.context?.json?.(); if (ctx?.erro) msg = ctx.erro; } catch { /* sem corpo */ }
      const naoInstalada = /404|not found|Failed to send|Failed to fetch/i.test(String(error.message));
      return { erro: naoInstalada ? "A função do servidor (wa-api) ainda não foi publicada. Veja o guia em docs/DISPAROS-WHATSAPP.md." : msg, naoInstalada } as any;
    }
    return data;
  } catch (e) {
    return { erro: (e as Error).message, naoInstalada: true } as any;
  }
}

export const nivelLabel = (n: number) => ["Sem acesso", "Leitura", "Editor", "Disparo"][n] ?? "—";

// ------------------------------------------------------------- exportação (CSV e Excel)
export type Tabela = (string | number | null | undefined)[][];
export function exportarCSV(nome: string, t: Tabela) { baixarArquivo(`${nome}.csv`, csv(t)); }
export async function exportarExcel(nome: string, t: Tabela) {
  const { default: escrever } = await import("write-excel-file/browser");
  const [cab, ...linhas] = t;
  await escrever([
    cab.map((v) => ({ value: String(v ?? ""), fontWeight: "bold" as const })),
    ...linhas.map((l) => l.map((v) => (v === null || v === undefined || v === "" ? null : typeof v === "number" ? v : String(v)))),
  ]).toFile(`${nome}.xlsx`);
}

export const fMoeda = (v: number | null | undefined, moeda = "USD") =>
  v === null || v === undefined ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(v));
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

/** Data/hora no fuso escolhido (o navegador pode estar em outro). */
export function fDataHoraFuso(iso: string | null | undefined, fuso = "America/Bahia") {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: fuso, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
/** Converte "AAAA-MM-DDTHH:MM" digitado no fuso escolhido para ISO (UTC). */
export function localParaISO(valor: string, fuso: string): string {
  const [d, h] = valor.split("T");
  const [y, m, dia] = d.split("-").map(Number);
  const [hh, mm] = h.split(":").map(Number);
  const palpite = Date.UTC(y, m - 1, dia, hh, mm);
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(palpite)).reduce((o, p) => ({ ...o, [p.type]: p.value }), {} as Record<string, string>);
  const comoLocal = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute);
  return new Date(palpite - (comoLocal - palpite)).toISOString();
}
/** ISO → "AAAA-MM-DDTHH:MM" no fuso escolhido (para preencher o campo). */
export function isoParaLocal(iso: string, fuso: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(iso)).reduce((o, x) => ({ ...o, [x.type]: x.value }), {} as Record<string, string>);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// ------------------------------------------------------------- acesso (só por convite do dono)
let acessoCache: { uid: string; nivel: number } | null = null;
/** Nível do usuário na Central (0 = sem acesso). Quem não tem acesso nem vê o link. */
export function useAcessoDisparos(uid?: string | null) {
  const [nivel, setNivel] = useState(() => (acessoCache && acessoCache.uid === uid ? acessoCache.nivel : 0));
  useEffect(() => {
    if (!uid) { setNivel(0); return; }
    if (acessoCache?.uid === uid) { setNivel(acessoCache.nivel); return; }
    db.rpc("wa_nivel", { _uid: uid }).then(({ data, error }: any) => {
      const n = error ? 0 : Number(data ?? 0);
      acessoCache = { uid, nivel: n };
      setNivel(n);
    });
  }, [uid]);
  return nivel;
}

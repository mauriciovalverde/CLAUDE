// Utilitários das Edge Functions da Central de Disparos (somente servidor).
// Segredos (Supabase → Edge Functions → Secrets), nunca no banco nem no navegador:
//   WHATSAPP_TOKEN          token de acesso permanente de um Usuário do Sistema (Meta Business), com whatsapp_business_messaging
//                            e whatsapp_business_management
//   WHATSAPP_APP_SECRET     "Chave secreta do aplicativo" (valida a assinatura X-Hub-Signature-256 dos webhooks)
//   WHATSAPP_VERIFY_TOKEN   texto livre combinado com a Meta na hora de cadastrar o webhook
//   WA_CRON_SECRET          (opcional) segredo para o agendador do banco (pg_cron) processar a fila sozinho
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
export const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const servico = (): SupabaseClient =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

export const segredo = (n: string) => (Deno.env.get(n) ?? "").trim();

export type Config = {
  phone_number_id: string | null; waba_id: string | null; api_versao: string; lote_por_execucao: number;
  custo_marketing: number; custo_utilidade: number; custo_autenticacao: number; conectado_em: string | null;
};
export async function lerConfig(db: SupabaseClient): Promise<Config> {
  const { data, error } = await db.from("wa_config").select("*").eq("id", 1).single();
  if (error) throw new Error("Tabela wa_config não encontrada. Rode o script docs/sql/disparos-whatsapp.sql.");
  return data as Config;
}

/** Chamada à Graph API com o token do servidor. */
export async function graph(cfg: Config, caminho: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; corpo: any }> {
  const token = segredo("WHATSAPP_TOKEN");
  if (!token) return { ok: false, status: 0, corpo: { error: { code: 0, message: "Segredo WHATSAPP_TOKEN não configurado no servidor." } } };
  try {
    const r = await fetch(`https://graph.facebook.com/${cfg.api_versao}/${caminho}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
    let corpo: any = null;
    try { corpo = await r.json(); } catch { corpo = null; }
    return { ok: r.ok, status: r.status, corpo };
  } catch (e) {
    // queda de rede/timeout: não sabemos se a Meta recebeu → o chamador decide (no envio, vira "estado incerto")
    return { ok: false, status: -1, corpo: { error: { code: -1, message: `Sem resposta da Meta: ${(e as Error).message}` } } };
  }
}

const enc = new TextEncoder();
/** Valida X-Hub-Signature-256 (HMAC-SHA256 do corpo bruto com a chave secreta do app), em tempo constante. */
export async function assinaturaValida(corpoBruto: string, cabecalho: string | null): Promise<boolean> {
  const chave = segredo("WHATSAPP_APP_SECRET");
  if (!chave || !cabecalho?.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperado = [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(corpoBruto)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const recebido = cabecalho.slice(7).toLowerCase();
  if (recebido.length !== esperado.length) return false;
  let dif = 0;
  for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i);
  return dif === 0;
}

/** Preço por categoria de cobrança informada no webhook (pricing.category), pela tabela configurada no painel. */
export function precoCategoria(cfg: Config, categoria?: string | null): number {
  switch ((categoria ?? "").toLowerCase()) {
    case "marketing": case "marketing_lite": return Number(cfg.custo_marketing);
    case "utility": return Number(cfg.custo_utilidade);
    case "authentication": case "authentication_international": return Number(cfg.custo_autenticacao);
    default: return 0; // service (janela de atendimento) e referral_conversion são gratuitas
  }
}

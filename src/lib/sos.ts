// SOS – Invasão de Terra: acesso a dados do app (as regras ficam no banco: docs/sql/sos-invasao-terra.sql).
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/dados";
export * from "../../supabase/functions/_shared/sos-core.ts";

export type NivelSos = "usuario" | "admin" | "superadmin";
export const STATUS_SOS: Record<string, [string, string]> = {
  PENDENTE_DE_VERIFICACAO: ["Em verificação", "amber"],
  AGUARDANDO_INFORMACOES: ["Aguardando suas informações", "coral"],
  CONFIRMADA: ["Confirmada", "red"],
  REJEITADA: ["Não confirmada", "navy"],
  ENCERRADA: ["Encerrada", "green"],
};
export const PRIORIDADES: [string, string, string][] = [["critica", "Crítica", "red"], ["alta", "Alta", "coral"], ["media", "Média", "amber"], ["baixa", "Baixa", "navy"]];
export const STATUS_ALERTA: Record<string, [string, string]> = {
  AGUARDANDO_CONFIRMACAO: ["Aguardando confirmação", "amber"], ENVIANDO: ["Enviando", "blue"], ENVIADO: ["Enviado", "green"],
  CANCELADO: ["Cancelado", "navy"], EXPIRADO: ["Expirado", "navy"],
};
export const SIM_NAO_NS: [string, string][] = [["sim", "Sim"], ["nao", "Não"], ["nao_sei", "Não sei"]];

export async function rpc<T = any>(nome: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
}

/** Chama a Edge Function sos-push (envio pelo servidor). Falha de rede não desfaz o que já foi gravado no banco. */
export async function chamarPush(corpo: Record<string, unknown>): Promise<any> {
  const { data, error } = await (supabase as any).functions.invoke("sos-push", { body: corpo });
  if (error) {
    let msg = error.message as string;
    try { const j = await error.context?.json?.(); if (j?.erro) msg = j.erro; } catch { /* corpo não-JSON */ }
    throw new Error(msg);
  }
  return data;
}

export const novaChave = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/-/g, "").slice(0, 32);

/** Situação da conexão no momento do SOS (vai junto com a ocorrência). */
export function statusConexao(): string {
  if (typeof navigator === "undefined") return "desconhecido";
  if (!navigator.onLine) return "offline";
  const c = (navigator as any).connection;
  return [c?.effectiveType, c?.type].filter(Boolean).join("/") || "online";
}

export function posicaoAtual(timeout = 12000): Promise<{ lat: number; lng: number; acc: number } | null> {
  return new Promise((ok) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => ok(null),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 });
  });
}

// ------------------------------------------------------------------ anexos (armazenamento privado "sos-anexos")
const ACEITOS = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime|webm|3gpp)|audio\/(mpeg|mp4|aac|ogg|webm|wav|x-m4a))$/;
export function validarAnexo(f: File): string | null {
  if (!ACEITOS.test(f.type)) return `${f.name}: envie foto, vídeo ou áudio.`;
  if (f.size > 100 * 1024 * 1024) return `${f.name}: maior que 100 MB.`;
  return null;
}
export async function enviarAnexo(uid: string, incidente: string, f: File, onProgresso: (p: number) => void): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo.");
  const ext = (f.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const path = `${uid}/${incidente}/${crypto.randomUUID()}.${ext}`;
  await new Promise<void>((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open("POST", `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/sos-anexos/${path}`);
    x.setRequestHeader("Authorization", `Bearer ${token}`);
    x.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string);
    x.setRequestHeader("Content-Type", f.type || "application/octet-stream");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgresso(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : falha(new Error(`Falha no envio (${x.status}).`)));
    x.onerror = () => falha(new Error("Sem conexão."));
    x.send(f);
  });
  await rpc("sos_anexar", { _incidente: incidente, _path: path, _mime: f.type, _tamanho: f.size });
}
export async function urlAnexo(path: string) {
  const { data } = await db.storage.from("sos-anexos").createSignedUrl(path, 600);
  return (data?.signedUrl as string | undefined) ?? null;
}

// ------------------------------------------------------------------ SOS guardado no aparelho quando a internet cai
const FILA = "sos-terra-fila";
export function filaLer(): any[] { try { return JSON.parse(localStorage.getItem(FILA) || "[]"); } catch { return []; } }
export function filaSalvar(v: any[]) { try { localStorage.setItem(FILA, JSON.stringify(v)); } catch { /* sem armazenamento */ } }

/** Reenvia pedidos de SOS que ficaram guardados no aparelho por falta de internet (mesma chave = sem duplicar). */
export async function reenviarFila(): Promise<number> {
  const fila = filaLer(); if (!fila.length || (typeof navigator !== "undefined" && !navigator.onLine)) return 0;
  let enviados = 0; const resto: any[] = [];
  for (const d of fila) {
    try { const r = await rpc<{ id: string }>("sos_criar_incidente", { _d: d }); enviados++; chamarPush({ acao: "novo_sos", incident_id: r.id }).catch(() => {}); }
    catch (e) { if (!/já enviou vários pedidos|Identificador/i.test(String((e as Error).message))) resto.push(d); }
  }
  filaSalvar(resto);
  return enviados;
}

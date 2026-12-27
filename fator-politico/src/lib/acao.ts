import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { exigir, type Permissao, type Usuario } from "./auth";
import { registrarErro } from "./registro";

export type Resposta = { ok?: string; erro?: string; ir?: string };
type F = (fd: FormData, u: Usuario) => Promise<Resposta | string | void>;
/** Toda ação do painel passa por aqui: confere sessão e permissão no servidor e devolve a mensagem para a tela. */
export function acao(p: Permissao | undefined, f: F, o: { livre2fa?: boolean } = {}) {
  return async (fd: FormData): Promise<Resposta> => {
    const u = await exigir(p, o);
    try { const r = await f(fd, u); return typeof r === "string" ? { ok: r } : r ?? { ok: "Salvo." }; }
    catch (e) {
      unstable_rethrow(e);
      if (e instanceof ZodError) return { erro: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
      const m = e as Error & { code?: string };
      if (m.code === "23505") return { erro: "Já existe um registro com esse nome, endereço ou e-mail." };
      if (m.code) { await registrarErro("painel", e); return { erro: "O banco recusou a operação. O detalhe está em Registros." }; }
      return { erro: m.message };
    }
  };
}
export const txt = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? "").trim().slice(0, max);
export const lig = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "1";
export function num(fd: FormData, k: string, min = 0, max = Number.MAX_SAFE_INTEGER) { const b = txt(fd, k).replace(",", "."), n = Number(b); if (!b || !Number.isFinite(n) || n < min || n > max) throw new Error(`Valor inválido em ${k}: use um número${max < 1e9 ? ` entre ${min} e ${max}` : ""}`); return n; }
export const idDe = (fd: FormData, k = "id") => { const n = num(fd, k, 1); if (!Number.isInteger(n)) throw new Error("Registro inválido"); return n; };
export const idOu = (fd: FormData, k: string) => (txt(fd, k) ? idDe(fd, k) : null);
export const lista = (fd: FormData, k: string, sep = /[,\n]/) => txt(fd, k, 5000).split(sep).map((x) => x.trim()).filter(Boolean);
export function umDe<T extends string>(fd: FormData, k: string, op: readonly T[]): T { const v = txt(fd, k) as T; if (!op.includes(v)) throw new Error(`Opção inválida em ${k}`); return v; }
export function urlHttps(s: string, campo: string) { try { const u = new URL(s); if (u.protocol === "https:" || u.protocol === "http:") return u.href; } catch { /* abaixo */ } throw new Error(`Endereço inválido em ${campo}`); }
/** Horário digitado no painel é sempre o de Brasília (UTC-3, sem horário de verão). */
export function quandoBr(s: string) { const d = new Date(`${s}:00-03:00`); if (!s || Number.isNaN(+d)) throw new Error("Informe data e horário"); return d; }
export const paraCampoData = (d: Date | null) => (d ? new Date(+d - 3 * 3600_000).toISOString().slice(0, 16) : "");

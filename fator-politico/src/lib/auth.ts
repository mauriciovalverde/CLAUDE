import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { sql } from "./db";
import { conferirSenha, conferirTotp, criarHashSenha, decifrar, hmac, sha256, token } from "./cripto";
import { SITE } from "./config";
import { auditar } from "./registro";

export const PERMISSOES = { radar: "Radar e pautas", redacao: "Escrever e editar", publicar: "Publicar", capa: "Capa", taxonomia: "Categorias, tags e autores", midia: "Imagens e vídeos", seo: "SEO", audiencia: "Audiência", distribuicao: "Distribuição e newsletter", mensagens: "Mensagens de leitores", acervo: "Acervo", comercial: "Publicidade", ia: "Inteligência artificial", usuarios: "Usuários", config: "Configurações", logs: "Registros" } as const;
export type Permissao = keyof typeof PERMISSOES;
export type Papel = "proprietario" | "administrador" | "editor_chefe" | "jornalista" | "colunista" | "revisor" | "comercial" | "analista";
const TODAS = Object.keys(PERMISSOES) as Permissao[];
export const PAPEIS: Record<Papel, { nome: string; pode: Permissao[] }> = {
  proprietario: { nome: "Proprietário", pode: TODAS }, administrador: { nome: "Administrador", pode: TODAS },
  editor_chefe: { nome: "Editor-chefe", pode: ["radar", "redacao", "publicar", "capa", "taxonomia", "midia", "seo", "audiencia", "distribuicao", "mensagens", "acervo"] },
  jornalista: { nome: "Jornalista", pode: ["radar", "redacao", "midia", "audiencia"] }, colunista: { nome: "Colunista", pode: ["redacao", "midia"] },
  revisor: { nome: "Revisor", pode: ["redacao", "seo", "acervo"] }, comercial: { nome: "Comercial", pode: ["comercial", "audiencia", "midia"] }, analista: { nome: "Analista", pode: ["audiencia", "seo", "radar"] },
};
export type Usuario = { id: number; nome: string; email: string; papel: Papel; autor_id: number | null; totp_ativo: boolean };
export const pode = (u: Usuario, p: Permissao) => PAPEIS[u.papel].pode.includes(p);
/** Quem administra o sistema só trabalha com 2FA ligado. */
export const precisa2fa = (u: Usuario) => ["proprietario", "administrador"].includes(u.papel) && !u.totp_ativo;

const COOKIE = "fp_sessao", HORAS = 12;
const ck = () => ({ httpOnly: true, sameSite: "lax" as const, path: "/", secure: SITE().startsWith("https"), maxAge: HORAS * 3600 });
const lerSessao = cache(async () => {
  const t = (await cookies()).get(COOKIE)?.value; if (!t) return null;
  const [s] = await sql`select s.token_hash, s.mfa_ok, u.id, u.nome, u.email, u.papel, u.autor_id, u.totp_ativo from sessoes s join usuarios u on u.id=s.usuario_id where s.token_hash=${sha256(t)} and s.expira_em > now() and u.ativo`;
  return s ? { hash: s.token_hash as string, mfa: (s.mfa_ok || !s.totp_ativo) as boolean, usuario: { id: s.id, nome: s.nome, email: s.email, papel: s.papel, autor_id: s.autor_id, totp_ativo: s.totp_ativo } as Usuario } : null;
});
export const sessao = lerSessao;
export async function exigir(p?: Permissao, o: { livre2fa?: boolean } = {}): Promise<Usuario> {
  const s = await lerSessao();
  if (!s) redirect("/entrar/"); if (!s.mfa) redirect("/entrar/codigo/");
  if (precisa2fa(s.usuario) && !o.livre2fa) redirect("/admin/seguranca/");
  if (p && !pode(s.usuario, p)) redirect("/admin/?erro=" + encodeURIComponent(`Seu perfil não tem acesso a: ${PERMISSOES[p]}`));
  return s.usuario;
}

/** Contador por janela no banco: vale para todos os processos. O IP só entra como HMAC. */
export async function limitar(chave: string, max: number, segundos: number) {
  const [l] = await sql`insert into limites (chave,n,expira_em) values (${chave},1,now()+${segundos}*interval '1 second') on conflict (chave) do update set n=case when limites.expira_em<now() then 1 else limites.n+1 end, expira_em=case when limites.expira_em<now() then excluded.expira_em else limites.expira_em end returning n`;
  return (l!.n as number) <= max;
}
/** Só confia no IP que o proxy de borda informa: atrás da Cloudflare, cf-connecting-ip. */
export async function ipHash() { const h = await headers(); return hmac("ip:" + (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",").pop()?.trim() ?? "local")).slice(0, 32); }

let isca: Promise<string> | null = null;
export async function entrar(email: string, senha: string): Promise<"ok" | "codigo" | "erro" | "limite"> {
  if (!(await limitar(`login:${await ipHash()}`, 20, 900))) return "limite";
  const [u] = await sql`select * from usuarios where email=${email.trim().toLowerCase()}`;
  // Sempre calcula um hash, para o tempo de resposta não revelar quais e-mails existem.
  const ok = await conferirSenha(senha, u?.senha_hash ?? (await (isca ??= criarHashSenha(token()))));
  if (u && u.bloqueado_ate && +u.bloqueado_ate > Date.now()) return "limite";
  if (!u || !u.ativo || !ok) {
    if (u) await sql`update usuarios set falhas=falhas+1, bloqueado_ate=case when falhas+1 >= 8 then now()+interval '15 minutes' end where id=${u.id}`;
    await auditar(null, "falha de login", u ? `usuario:${u.id}` : "desconhecido"); return "erro";
  }
  const t = token(), h = await headers();
  await sql`insert into sessoes (token_hash,usuario_id,agente,expira_em) values (${sha256(t)},${u.id},${(h.get("user-agent") ?? "").slice(0, 200)},now()+${HORAS}*interval '1 hour')`;
  await sql`update usuarios set falhas=0, bloqueado_ate=null, ultimo_acesso=now() where id=${u.id}`;
  (await cookies()).set(COOKIE, t, ck());
  if (!u.totp_ativo) await auditar({ id: u.id, nome: u.nome }, "login");
  return u.totp_ativo ? "codigo" : "ok";
}
export async function validarCodigo(codigo: string) {
  const s = await lerSessao(); if (!s) return false;
  if (!(await limitar(`totp:${s.usuario.id}`, 6, 300))) return false;
  const [u] = await sql`select totp_cifrado, totp_ultimo from usuarios where id=${s.usuario.id}`;
  const passo = u?.totp_cifrado ? conferirTotp(decifrar(u.totp_cifrado), codigo, u.totp_ultimo) : null; if (!passo) return false;
  if (!(await sql`update usuarios set totp_ultimo=${passo} where id=${s.usuario.id} and totp_ultimo < ${passo} returning id`).length) return false;
  await sql`update sessoes set mfa_ok=true where token_hash=${s.hash}`; await auditar(s.usuario, "login com segundo fator");
  return true;
}
export async function sair() { const s = await lerSessao(); if (s) await sql`delete from sessoes where token_hash=${s.hash}`; (await cookies()).delete(COOKIE); }

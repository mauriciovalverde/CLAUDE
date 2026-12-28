import { sql } from "./db";
import { config, segredo, SITE } from "./config";
import { token } from "./cripto";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export async function enviarEmail(para: string, assunto: string, html: string, cab: Record<string, string> = {}) {
  const k = await segredo("RESEND_API_KEY"), { remetente } = await config("newsletter");
  if (!k || !remetente) throw new Error("Envio de e-mail não configurado (Resend e remetente)");
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${k}`, "content-type": "application/json" }, body: JSON.stringify({ from: remetente, to: [para], subject: assunto, html, headers: cab }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Resend: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}
export async function emailPronto() { return !!(await segredo("RESEND_API_KEY")) && !!(await config("newsletter")).remetente; }
/** Inscrição com confirmação por e-mail (duplo aceite). */
export async function inscrever(email: string) {
  const t = token(24);
  const [a] = await sql`insert into assinantes (email, token) values (${email}, ${t}) on conflict (email) do update set status=case when assinantes.status='ativo' then 'ativo' else 'pendente' end, consentimento_em=now() returning status, token`;
  if (a!.status === "ativo") return;
  const link = `${SITE()}/newsletter/confirmar/?t=${a!.token}`;
  await enviarEmail(email, "Confirme sua inscrição no Fator Político", `<p>Confirme que você quer receber a newsletter do Fator Político:</p><p><a href="${link}">Confirmar inscrição</a></p><p>Se não foi você, ignore este e-mail.</p>`);
}
export async function montarEdicao(patrocinador = "") {
  const m = await sql`select m.titulo, m.subtitulo, m.slug, c.slug cat, d.conteudo from materias m join categorias c on c.id=m.categoria_id left join distribuicoes d on d.materia_id=m.id and d.canal='newsletter' where m.status='publicada' and m.publicada_em > now()-interval '24 hours' order by (select count(*) from visitas v where v.materia_id=m.id) desc, m.publicada_em desc limit 8`;
  if (!m.length) throw new Error("Nenhuma matéria publicada nas últimas 24 horas");
  const html = `<div style="max-width:600px;margin:auto;font-family:Georgia,serif;color:#111"><a href="${SITE()}/?utm_source=newsletter&utm_medium=email" style="display:block;background:#0b0b0c;color:#fff"><img src="${SITE()}/logo-email.png" width="300" height="125" alt="Fator Político" style="display:block;border:0;color:#fff;font:bold 26px/125px Arial,sans-serif;text-align:center" /></a>${patrocinador ? `<p style="font:13px Arial">Oferecimento: ${esc(patrocinador)}</p>` : ""}${m.map((x) => `<h2 style="font:bold 19px Arial"><a style="color:#111" href="${SITE()}/${x.cat}/${x.slug}/?utm_source=newsletter&utm_medium=email">${esc(x.titulo)}</a></h2><p style="font-size:16px;line-height:1.5">${esc(x.conteudo && !x.conteudo.startsWith(x.titulo) ? x.conteudo : x.subtitulo)}</p>`).join("")}<p style="font:12px Arial;color:#555">Você recebe este e-mail porque confirmou a inscrição. <a href="{{cancelar}}">Cancelar</a></p></div>`;
  const [l] = await sql`insert into newsletters (assunto,html,patrocinador) values (${m[0]!.titulo},${html},${patrocinador}) returning id`;
  return l!.id as number;
}
export async function enviarEdicao(id: number) {
  const [n] = await sql`update newsletters set status='enviando' where id=${id} and status in ('rascunho','falhou') returning *`; if (!n) return;
  let ok = 0, ruim = 0, ultimo = "";
  for (const a of await sql`select email, token from assinantes where status='ativo'`) {
    const sair = `${SITE()}/newsletter/cancelar/?t=${a.token}`;
    try { await enviarEmail(a.email, n.assunto, n.html.replaceAll("{{cancelar}}", sair), { "List-Unsubscribe": `<${sair}>` }); ok++; } catch (e) { ruim++; ultimo = (e as Error).message; if (!ok && ruim >= 3) break; }
    await new Promise((r) => setTimeout(r, 550)); // limite padrão do Resend: 2 por segundo
  }
  await sql`update newsletters set status=${ok ? "enviada" : "falhou"}, enviado_em=now(), enviados=${ok}, falhas=${ruim}, erro=${ultimo || (ok ? null : "Nenhum assinante confirmado")} where id=${id}`;
}

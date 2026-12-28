import { createHmac } from "node:crypto";
import { sql } from "./db";
import { config, segredo, SITE } from "./config";
import { validarUrl } from "./rede";
import { enfileirar } from "./fila";

/** Canais com envio por API oficial. Os demais ficam prontos para copiar no painel. */
export const CANAIS_API: Record<string, string> = { telegram: "Telegram", facebook: "Página do Facebook", webhook: "Webhook (Rede Comunica Brasil e outros sistemas)" };
export const CANAIS_TEXTO: Record<string, string> = { whatsapp: "WhatsApp", telegram: "Telegram", x: "X", instagram: "Instagram", facebook: "Facebook", reels: "Roteiro para Reels", shorts: "Roteiro para Shorts", thumbnail: "Sugestão de thumbnail", newsletter: "Newsletter", push: "Notificação", apresentador: "Resumo para apresentador" };
const ok = async (r: Response, quem: string) => { if (!r.ok) throw new Error(`${quem}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`); };

export async function enviar(materiaId: number, canal: string) {
  const c = await config("distribuicao");
  const [m] = await sql`select m.id, m.titulo, m.subtitulo, m.publicada_em, m.slug, c.slug cat, c.nome categoria, i.variantes from materias m join categorias c on c.id=m.categoria_id left join imagens i on i.id=m.imagem_id where m.id=${materiaId} and m.status='publicada'`;
  if (!m) throw new Error("A matéria não está publicada");
  const link = `${SITE()}/${m.cat}/${m.slug}/`;
  if (canal === "webhook") await sql`insert into distribuicoes (materia_id,canal,conteudo) values (${materiaId},'webhook',${link}) on conflict do nothing`;
  // Marca antes de enviar: se o processo cair no meio, fica "enviando" para conferência, em vez de postar duas vezes.
  const [d] = await sql`update distribuicoes set status='enviando', erro=null where materia_id=${materiaId} and canal=${canal} and status in ('pronto','falhou') returning conteudo`;
  if (!d) return;
  try {
    if (canal === "telegram") {
      const t = await segredo("TELEGRAM_BOT_TOKEN"); if (!t || !c.telegram_chat) throw new Error("Configure o bot e o chat do Telegram");
      await ok(await fetch(`https://api.telegram.org/bot${t}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: c.telegram_chat, text: d.conteudo.replace(/\*/g, "") }), signal: AbortSignal.timeout(20_000) }), "Telegram");
    } else if (canal === "facebook") {
      const t = await segredo("FACEBOOK_PAGE_TOKEN"); if (!t || !/^\d+$/.test(c.facebook_pagina)) throw new Error("Configure o token e o número da página do Facebook");
      await ok(await fetch(`https://graph.facebook.com/${c.facebook_pagina}/feed`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ message: d.conteudo.replace(link, "").trim(), link, access_token: t }), signal: AbortSignal.timeout(20_000) }), "Facebook");
    } else if (canal === "webhook") {
      const s = await segredo("WEBHOOK_SEGREDO"); if (!s || !c.webhook_url) throw new Error("Configure o endereço e a assinatura do webhook");
      const u = await validarUrl(c.webhook_url), corpo = JSON.stringify({ evento: "materia_publicada", id: m.id, titulo: m.titulo, subtitulo: m.subtitulo, categoria: m.categoria, link, publicada_em: m.publicada_em, imagem: m.variantes?.og ? `${SITE()}/midia/${m.variantes.og}` : null });
      await ok(await fetch(u, { method: "POST", redirect: "error", headers: { "content-type": "application/json", "x-fator-assinatura": `sha256=${createHmac("sha256", s).update(corpo).digest("hex")}` }, body: corpo, signal: AbortSignal.timeout(20_000) }), "Webhook");
    } else throw new Error("Canal sem envio automático: copie o texto no painel");
    await sql`update distribuicoes set status='enviado', enviado_em=now() where materia_id=${materiaId} and canal=${canal}`;
  } catch (e) { await sql`update distribuicoes set status='falhou', erro=${String((e as Error).message).replace(/bot\d+:[\w-]+/g, "bot***").slice(0, 400)} where materia_id=${materiaId} and canal=${canal}`; }
}
export async function distribuirAutomatico(materiaId: number) {
  const c = await config("distribuicao"), p = await config("publicacao");
  if (!c.automatica || p.parada) return;
  for (const canal of Object.keys(CANAIS_API)) if (c.canais[canal]) await enfileirar("enviar", { materia: materiaId, canal }, { chave: `env-${materiaId}-${canal}`, max: 1 });
}

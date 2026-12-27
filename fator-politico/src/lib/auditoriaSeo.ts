import * as cheerio from "cheerio";
import { sql } from "./db";
import { sobreposicao } from "./texto";
import { mdParaTexto } from "./html";
import { buscarEducado, ErroRede } from "./rede";

type Achado = [tipo: string, materia: number | null, detalhe: string, gravidade: "alta" | "media" | "baixa"];
/** Varredura do site publicado. Só relata: nenhuma URL ou data muda sozinha. */
export async function auditarSeo(checarExternos = false) {
  const a: Achado[] = [];
  const m = await sql`select m.*, c.slug cat, i.bytes, i.largura, i.arquivo from materias m join categorias c on c.id=m.categoria_id left join imagens i on i.id=m.imagem_id where m.status='publicada' order by publicada_em desc limit 3000`;
  const por = (campo: string, rot: string) => { const g = new Map<string, any[]>(); for (const x of m) { const k = String(x[campo] ?? "").trim().toLowerCase(); if (k) g.set(k, [...(g.get(k) ?? []), x]); } for (const [, l] of g) if (l.length > 1) for (const x of l) a.push([rot, x.id, `Igual a ${l.filter((y) => y !== x).map((y) => `“${y.titulo}”`).join(", ")}`, "alta"]); };
  por("titulo", "Título duplicado"); por("titulo_seo", "Título SEO duplicado"); por("meta_descricao", "Descrição duplicada"); por("palavra_chave", "Canibalização de palavra-chave");
  const urls = new Set(m.map((x) => `/${x.cat}/${x.slug}/`)), fixas = new Set<string>();
  for (const x of await sql`select '/'||slug||'/' u from categorias where ativo union select '/'||tipo||'/'||slug||'/' from entidades union select '/autor/'||slug||'/' from autores`) fixas.add(x.u);
  const redir = new Set((await sql`select de from redirecionamentos`).map((r) => r.de)), apontadas = new Set<string>(), externos = new Map<string, number>();
  for (const x of m) {
    const $ = cheerio.load(x.corpo_html);
    $("a[href]").each((_, e) => { const h = $(e).attr("href")!; if (h.startsWith("/")) { const p = h.split(/[?#]/)[0]!; apontadas.add(p); if (!urls.has(p) && !fixas.has(p) && !p.startsWith("/midia/") && p !== "/") a.push([redir.has(p) ? "Link interno redirecionado" : "Link quebrado", x.id, p, redir.has(p) ? "baixa" : "alta"]); } else if (/^https?:/.test(h)) externos.set(h, x.id); });
    $("img").each((_, e) => { if (!$(e).attr("alt")) a.push(["Imagem sem texto alternativo", x.id, $(e).attr("src") ?? "", "media"]); });
    if (x.bytes > 1_500_000) a.push(["Imagem grande", x.id, `${x.arquivo}: ${(x.bytes / 1e6).toFixed(1)} MB no original`, "baixa"]);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(x.slug) || x.slug.length > 90) a.push(["URL incorreta", x.id, x.slug, "media"]);
    if (!x.meta_descricao) a.push(["Sem meta description", x.id, "", "media"]);
    if (!x.titulo || !x.publicada_em || !x.autor_id || +x.publicada_em > Date.now() || (x.atualizada_em && +x.atualizada_em < +x.publicada_em)) a.push(["Dados estruturados inválidos", x.id, "Título, autor ou datas inconsistentes", "alta"]);
  }
  const semEnt = await sql`select m.id, m.slug, c.slug cat from materias m join categorias c on c.id=m.categoria_id where m.status='publicada' and m.publicada_em < now()-interval '30 days' and not exists (select 1 from materia_tags where materia_id=m.id) and not exists (select 1 from materia_entidades where materia_id=m.id)`;
  for (const x of semEnt) if (!apontadas.has(`/${x.cat}/${x.slug}/`)) a.push(["Página órfã", x.id, "Sem tag, sem assunto e sem link interno apontando para ela", "media"]);
  const rec = m.slice(0, 200).map((x) => ({ id: x.id, titulo: x.titulo, t: mdParaTexto(x.corpo_md) }));
  for (let i = 0; i < rec.length; i++) for (let j = i + 1; j < rec.length; j++) if (Math.abs(rec[i]!.t.length - rec[j]!.t.length) < rec[i]!.t.length && sobreposicao(rec[i]!.t, rec[j]!.t) > 0.4) a.push(["Conteúdo duplicado", rec[i]!.id, `Muito parecida com “${rec[j]!.titulo}”`, "alta"]);
  if (checarExternos) for (const [u, id] of [...externos].slice(0, 60)) try { await buscarEducado(u, { limite: 3_000_000, tempo: 10_000 }); } catch (e) { if ([404, 410].includes((e as ErroRede).http ?? 0)) a.push(["Link externo quebrado", id, u, "media"]); }
  await sql.begin(async (tx) => { await tx`delete from verificacoes_seo`; for (const [tipo, id, detalhe, g] of a) await tx`insert into verificacoes_seo (tipo,materia_id,detalhe,gravidade) values (${tipo},${id},${detalhe.slice(0, 500)},${g})`; });
  return a.length;
}

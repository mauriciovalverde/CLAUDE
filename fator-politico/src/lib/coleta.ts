import { XMLParser } from "fast-xml-parser";
import * as cheerio from "cheerio";
import { sql } from "./db";
import { buscarEducado, ErroRede } from "./rede";
import { cortar, normalizar } from "./texto";
import { sha256 } from "./cripto";
import { alertar } from "./registro";

export type Fonte = { id: number; nome: string; site: string; url: string; categoria: string; metodo: string; tipo: string; permissao: string; intervalo_min: number; prioridade: number; concorrente: boolean; ativo: boolean; seletor_texto: string; etag: string | null; modificado_em: string | null; falhas_seguidas: number; licenca: string; observacao: string; modo: string | null };
export type Achado = { url: string; titulo: string; resumo: string; publicado: Date; estimada: boolean };

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", processEntities: { enabled: true, maxTotalExpansions: 100_000 } as never, htmlEntities: true, isArray: (n) => ["item", "entry", "url", "link"].includes(n), parseTagValue: false, trimValues: true });
const txt = (v: unknown): string => v == null ? "" : typeof v === "object" ? txt((v as Record<string, unknown>)["#text"] ?? (v as Record<string, unknown>)["__cdata"] ?? "") : String(v);
/** Alguns feeds oficiais trazem o ano no endereço: {ano} vira o ano corrente. */
const comAno = (u: string) => u.replaceAll("{ano}", String(new Date().getFullYear()));
export const semHtml = (s: string) => cheerio.load(`<x>${s}</x>`).text().replace(/\s+/g, " ").trim();

const MESES: Record<string, string> = { fev: "Feb", abr: "Apr", mai: "May", ago: "Aug", set: "Sep", out: "Oct", dez: "Dec", jan: "Jan", mar: "Mar", jun: "Jun", jul: "Jul", nov: "Nov" };
export function lerData(s: string): Date | null {
  s = s.trim(); if (!s) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}:\d{2})(?::\d{2})?)?$/.exec(s);
  if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T${br[4] ?? "00:00"}:00-03:00`);
  s = s.replace(/^[\p{L}]{3,}\.?,\s*/u, "").replace(/(\d{1,2}) (\p{L}{3})\p{L}* (\d{4})/u, (_, d, m, a) => `${d} ${MESES[m.toLowerCase()] ?? m} ${a}`);
  // O Brasil não tem mais horário de verão; feeds antigos ainda carimbam -0200 com hora de Brasília.
  s = s.replace(/-0200$/, "-0300");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += "-03:00";
  const d = new Date(s);
  return Number.isNaN(+d) ? null : d;
}
function data(s: string, agora = Date.now()) {
  const d = lerData(s);
  return !d || +d > agora + 10 * 60_000 ? { publicado: new Date(agora), estimada: true } : { publicado: d, estimada: false };
}

export function interpretar(metodo: string, corpo: string, base: string): Achado[] {
  const r: Achado[] = [];
  const add = (url: string, titulo: string, resumo: string, quando: string) => {
    titulo = semHtml(titulo); if (!url || !titulo) return;
    let u: URL; try { u = new URL(url.trim(), base); } catch { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    for (const p of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|cmpid)/.test(p)) u.searchParams.delete(p);
    u.hash = "";
    r.push({ url: u.href, titulo: titulo.slice(0, 400), resumo: cortar(semHtml(resumo), 600), ...data(quando) });
  };
  if (metodo === "rss") {
    let d: any; try { d = xml.parse(corpo); } catch (e) { throw new ErroRede(`XML inválido: ${(e as Error).message}`); }
    const itens = d.rss?.channel?.item ?? d["rdf:RDF"]?.item ?? d.feed?.entry;
    if (!itens && !d.rss?.channel && !d.feed) throw new ErroRede("O endereço não devolveu um feed RSS ou Atom");
    for (const i of itens ?? []) {
      const l = (i.link ?? []) as unknown[];
      const alt = l.find((x) => typeof x === "object" && ((x as any)["@rel"] ?? "alternate") === "alternate") as any;
      add(txt(l.find((x) => typeof x === "string")) || alt?.["@href"] || txt(l[0]) || txt(i.guid), txt(i.title), txt(i.description) || txt(i.summary) || txt(i.content), txt(i.pubDate) || txt(i["dc:date"]) || txt(i.published) || txt(i.updated));
    }
  } else if (metodo === "sitemap") {
    const d: any = xml.parse(corpo);
    if (!d.urlset) throw new ErroRede("O endereço não devolveu um sitemap de notícias");
    for (const u of d.urlset.url ?? []) { const n = u["news:news"]; if (n) add(txt(u.loc), txt(n["news:title"]), "", txt(n["news:publication_date"]) || txt(u.lastmod)); }
  } else if (metodo === "api_ibge") {
    for (const i of JSON.parse(corpo).items ?? []) add(i.link, i.titulo, i.introducao ?? "", i.data_publicacao ?? "");
  } else if (metodo === "api_camara_votacoes") {
    for (const v of JSON.parse(corpo).dados ?? []) {
      if (/reda[cç][aã]o final/i.test(v.descricao ?? "") || !/\d/.test(v.descricao ?? "")) continue; // etapa burocrática ou registro sem número: não é pauta
      const obj = v.proposicaoObjeto ? ` (${v.proposicaoObjeto})` : "";
      add(`https://dadosabertos.camara.leg.br/api/v2/votacoes/${encodeURIComponent(v.id)}`, `Câmara, ${v.siglaOrgao}: ${cortar(v.descricao ?? "votação registrada", 220)}${obj}`, `${v.descricao ?? ""} Registro ${v.id}, órgão ${v.siglaOrgao}.`, v.dataHoraRegistro ?? v.data ?? "");
    }
  } else throw new ErroRede("Fonte de cadastro manual: não tem coleta automática");
  return r;
}

/** Texto principal de uma página, só para fontes cuja licença permite o uso integral. */
export function extrairTexto(html: string, seletor = "") {
  const $ = cheerio.load(html);
  $("script,style,noscript,nav,header,footer,aside,form,figure,iframe,button,.share,.compartilhar,[class*=relacionad],[class*=leia-mais],[class*=newsletter]").remove();
  let melhor = "";
  const colher = (el: cheerio.Cheerio<any>) => el.find("p,h2,h3,li,blockquote").map((_, e) => $(e).text().replace(/\s+/g, " ").trim()).get().filter((t) => t.length > 25).join("\n");
  if (seletor) $(seletor).each((_, e) => { const t = colher($(e)); if (t.length > melhor.length) melhor = t; });
  if (!melhor) for (const s of ["[itemprop=articleBody]", "article", "[class*=conteudo-noticia]", "[class*=js-article]", "#content-core", "#textoNoticia", "main", "body"]) { $(s).each((_, e) => { const t = colher($(e)); if (t.length > melhor.length) melhor = t; }); if (melhor.length > 400) break; }
  return melhor.slice(0, 30_000);
}

const mesmoSite = (a: string, b: string) => { const h = (u: string) => new URL(u).hostname.split(".").slice(-3).join("."); return h(a) === h(b) || new URL(a).hostname.endsWith(new URL(b).hostname.replace(/^www\d*\./, "")); };
export async function garantirTexto(itemId: number) {
  const [i] = await sql`select i.id, i.url, i.texto, f.permissao, f.site, f.seletor_texto, f.metodo from itens i join fontes f on f.id=i.fonte_id where i.id=${itemId}`;
  if (!i || i.texto || i.permissao !== "texto_integral" || i.metodo === "api_camara_votacoes" || !mesmoSite(i.url, i.site)) return i?.texto ?? "";
  const { texto } = await buscarEducado(i.url);
  const t = extrairTexto(texto, i.seletor_texto);
  await sql`update itens set texto=${t} where id=${itemId}`;
  return t;
}

export async function testarFonte(f: Pick<Fonte, "url" | "metodo">) {
  const t0 = Date.now(), { texto, status } = await buscarEducado(comAno(f.url), { cabecalhos: { accept: "application/rss+xml, application/atom+xml, application/xml, application/json;q=0.9, */*;q=0.5" } });
  const itens = interpretar(f.metodo, texto, f.url);
  return { ok: itens.length > 0, http: status, ms: Date.now() - t0, lidos: itens.length, amostra: itens.slice(0, 5).map((i) => ({ titulo: i.titulo, url: i.url, publicado: i.publicado.toISOString() })) };
}

const RETRATACAO = /\b(correcao|corrigid[ao]|errata|retrata(?:cao|mos|-se)|erramos|nota de esclarecimento)\b/;
export async function coletar(fonteId: number) {
  const [f] = await sql<Fonte[]>`select * from fontes where id=${fonteId}`;
  if (!f || f.metodo === "manual") return { novos: 0, lidos: 0 };
  const t0 = Date.now();
  try {
    const cab: Record<string, string> = {};
    if (f.etag) cab["if-none-match"] = f.etag; if (f.modificado_em) cab["if-modified-since"] = f.modificado_em;
    const res = await buscarEducado(comAno(f.url), { cabecalhos: cab });
    const lista = res.status === 304 ? [] : interpretar(f.metodo, res.texto, f.url);
    let novos = 0;
    for (const a of lista) {
      if (+a.publicado < Date.now() - 7 * 86_400_000) continue;
      const ass = sha256(normalizar(a.titulo));
      const [ant] = await sql`select id, titulo, assinatura from itens where url=${a.url}`;
      if (!ant) {
        const x = await sql`insert into itens (fonte_id,url,titulo,resumo,publicado_em,data_estimada,assinatura) values (${f.id},${a.url},${a.titulo},${a.resumo},${a.publicado},${a.estimada},${ass}) on conflict (url) do nothing returning id`;
        novos += x.length;
      } else if (ant.assinatura !== ass) {
        const retr = RETRATACAO.test(normalizar(a.titulo + " " + a.resumo));
        await sql`update itens set titulo_anterior=titulo, titulo=${a.titulo}, resumo=${a.resumo}, assinatura=${ass}, alterado_em=now(), retratacao=${retr}, texto='' where id=${ant.id}`;
        await marcarAfetadas(ant.id as number, f.nome, ant.titulo as string, a.titulo, retr);
      }
    }
    await sql.begin(async (tx) => {
      await tx`update fontes set etag=${res.r.headers.get("etag") ?? f.etag}, modificado_em=${res.r.headers.get("last-modified") ?? f.modificado_em}, ultima_verificacao=now(), ultimo_ok=true, ultimo_erro=null, falhas_seguidas=0, total_itens=total_itens+${novos}, proxima_verificacao=now()+${f.intervalo_min}*interval '1 minute' where id=${f.id}`;
      await tx`insert into fonte_verificacoes (fonte_id,ok,http,novos,lidos,ms) values (${f.id},true,${res.status},${novos},${lista.length},${Date.now() - t0})`;
    });
    return { novos, lidos: lista.length };
  } catch (e) {
    const er = e as ErroRede, falhas = f.falhas_seguidas + 1;
    // Recuo exponencial até 6 h; Retry-After do site prevalece quando for maior.
    const espera = Math.max(Math.min(f.intervalo_min * 2 ** Math.min(falhas, 8), 360) * 60, er.esperar ?? 0);
    await sql`update fontes set ultima_verificacao=now(), ultimo_ok=false, ultimo_erro=${er.message.slice(0, 500)}, falhas_seguidas=${falhas}, proxima_verificacao=now()+${espera}*interval '1 second' where id=${f.id}`;
    await sql`insert into fonte_verificacoes (fonte_id,ok,http,ms,erro) values (${f.id},false,${er.http ?? null},${Date.now() - t0},${er.message.slice(0, 500)})`;
    if (falhas === 5) await alertar("fonte", `${f.nome} falhou 5 vezes seguidas`, { detalhe: er.message, link: `/admin/fontes/${f.id}/`, chave: `fonte-${f.id}-${new Date().toISOString().slice(0, 10)}` });
    return { novos: 0, lidos: 0, erro: er.message };
  }
}

/** Fonte mudou ou se retratou: aponta as nossas matérias que se apoiam nela. */
export async function marcarAfetadas(itemId: number, fonte: string, antes: string, depois: string, retratacao: boolean) {
  const aviso = `${fonte} ${retratacao ? "publicou correção ou retratação" : "alterou o título"}: “${antes}” → “${depois}”`;
  const m = await sql`update materias set alerta_fonte=${aviso} where id in (select materia_id from materia_fontes where item_id=${itemId}) and status <> 'excluida' returning id, titulo`;
  for (const x of m) await alertar(retratacao ? "retratacao" : "fonte_alterada", `Rever: ${x.titulo}`, { detalhe: aviso, link: `/admin/materias/${x.id}/`, chave: `alt-${itemId}-${x.id}-${sha256(depois).slice(0, 8)}` });
  return m.length;
}

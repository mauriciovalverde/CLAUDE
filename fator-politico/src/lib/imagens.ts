import { abrirHtml } from "./html";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { sql, json } from "./db";
import { sha256 } from "./cripto";
import { slugNome } from "./texto";
import { buscarEducado, ErroRede } from "./rede";

const r2 = () => process.env.R2_ENDPOINT && process.env.R2_BUCKET ? new S3Client({ region: "auto", endpoint: process.env.R2_ENDPOINT, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "" } }) : null;
export const DIR = () => path.resolve(/*turbopackIgnore: true*/ process.env.DIR_MIDIA ?? "./dados/midia");
const TIPOS: Record<string, string> = { webp: "image/webp", avif: "image/avif", jpg: "image/jpeg" };
async function gravar(nome: string, b: Buffer) {
  const c = r2();
  if (c) await c.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: nome, Body: b, ContentType: TIPOS[nome.split(".").pop()!], CacheControl: "public, max-age=31536000, immutable" }));
  else { await mkdir(DIR(), { recursive: true }); await writeFile(path.join(/*turbopackIgnore: true*/ DIR(), nome), b); }
}
export async function lerMidia(nome: string): Promise<{ b: Buffer; tipo: string } | null> {
  if (!/^[a-z0-9][a-z0-9-]*\.(webp|avif|jpg)$/.test(nome)) return null;
  const tipo = TIPOS[nome.split(".").pop()!]!, c = r2();
  try { return c ? { b: Buffer.from(await (await c.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: nome }))).Body!.transformToByteArray()), tipo } : { b: await readFile(path.join(/*turbopackIgnore: true*/ DIR(), nome)), tipo }; } catch { return null; }
}

/** Impressão visual de 64 bits: acha a mesma foto com outro tamanho ou compressão. */
export async function dhash(b: Buffer) {
  const p = await sharp(b).rotate().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer(); let h = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h = (h << 1n) | (p[y * 9 + x]! > p[y * 9 + x + 1]! ? 1n : 0n);
  return h.toString(16).padStart(16, "0");
}
export const distancia = (a: string, b: string) => (BigInt("0x" + a) ^ BigInt("0x" + b)).toString(2).replace(/0/g, "").length;

export const LARGURAS = [480, 800, 1200], PROPORCOES = { "16x9": 16 / 9, "4x3": 4 / 3, "1x1": 1 } as const;
export type DadosImagem = { titulo: string; alt: string; legenda?: string; credito: string; origem?: string; origem_url?: string | null; licenca: string; restricoes?: string; autorizada: boolean; ilustracao_ia?: boolean; personalidades?: string[]; acontecimento?: string; categoria_id?: number | null };
export class ImagemRepetida extends Error { constructor(public id: number, titulo: string) { super(`Esta imagem já está na biblioteca: ${titulo}`); } }
export async function guardarImagem(b: Buffer, d: DadosImagem, usuario: number | null, aceitarParecida = false) {
  const meta = await sharp(b, { limitInputPixels: 80_000_000 }).metadata().catch(() => null);
  if (!meta?.width || !meta.height || !["jpeg", "png", "webp", "avif", "heif", "tiff"].includes(meta.format ?? "")) throw new Error("Envie JPG, PNG, WebP ou AVIF");
  const sha = sha256(b), h = await dhash(b);
  for (const i of await sql`select id, titulo, sha256, dhash from imagens`) if (i.sha256 === sha || (!aceitarParecida && i.dhash && distancia(i.dhash, h) <= 4)) throw new ImagemRepetida(i.id, i.titulo);
  const base = `${slugNome(d.titulo).slice(0, 60).replace(/-$/, "") || "imagem"}-${sha.slice(0, 8)}`, variantes: Record<string, string> = {};
  const orig = await sharp(b).rotate().resize({ width: 2400, withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  await gravar(`${base}.jpg`, orig.data);
  // O recorte procura a região de maior interesse; larguras maiores que o original não são inventadas.
  for (const [nome, prop] of Object.entries(PROPORCOES)) for (const w of LARGURAS) {
    const maxW = Math.min(orig.info.width, Math.floor(orig.info.height * prop)); if (w > maxW && w !== LARGURAS[0]) continue;
    const lw = Math.min(w, maxW), p = sharp(orig.data).resize(lw, Math.round(lw / prop), { fit: "cover", position: sharp.strategy.attention });
    for (const f of ["webp", "avif"] as const) { const n = `${base}-${nome}-${w}.${f}`; await gravar(n, await p.clone()[f]({ quality: f === "webp" ? 78 : 52 }).toBuffer()); variantes[`${nome}-${w}-${f}`] = n; }
    if (nome === "16x9" && (w === 1200 || !variantes.og)) { const n = `${base}-og-${w}.jpg`; await gravar(n, await p.clone().jpeg({ quality: 82, mozjpeg: true }).toBuffer()); variantes.og = n; }
  }
  const [l] = await sql`insert into imagens ${sql({ arquivo: `${base}.jpg`, largura: orig.info.width, altura: orig.info.height, bytes: orig.data.length, variantes: json(variantes) as never, dhash: h, sha256: sha, titulo: d.titulo, alt: d.alt, legenda: d.legenda ?? "", credito: d.credito, origem: d.origem ?? "", origem_url: d.origem_url ?? null, licenca: d.licenca, restricoes: d.restricoes ?? "", autorizada: d.autorizada, ilustracao_ia: d.ilustracao_ia ?? false, personalidades: d.personalidades ?? [], acontecimento: d.acontecimento ?? "", categoria_id: d.categoria_id ?? null, criado_por: usuario })} returning id`;
  return l!.id as number;
}

export type Commons = { titulo: string; pagina: string; url: string; largura: number; credito: string; licenca: string; restricoes: string };
const LIVRE = /^(cc0|cc[- ]by(?:-sa)?[- ]\d|public domain|pd|domínio público|attribution)/i;
/** Lê licença e autoria na página pública do arquivo. A busca por API não é usada: o robots.txt da Wikimedia a veda a robôs. */
export function lerPaginaCommons(html: string, pagina: string): Commons {
  const $ = abrirHtml(html), sem = (s = "") => s.replace(/\s+/g, " ").trim(); let ld: any = {};
  $('script[type="application/ld+json"]').each((_, e) => { try { const j = JSON.parse($(e).text()); if (j["@type"] === "ImageObject") ld = j; } catch { /* outro bloco */ } });
  const licencas = $(".licensetpl_short").map((_, e) => sem($(e).text())).get(), licenca = licencas.find((l) => LIVRE.test(l)) ?? "";
  if (!licenca) throw new Error(licencas.length ? `A licença desta imagem (${licencas[0]}) não permite uso comercial` : "A página não informa uma licença que permita o uso");
  const url = String(ld.contentUrl ?? $(".fullMedia a").attr("href") ?? "").split("?")[0]!; if (!/^https:\/\/upload\.wikimedia\.org\/.+\.(jpe?g|png|webp)$/i.test(url)) throw new Error("A página não é de uma foto em JPG, PNG ou WebP");
  const autor = $("#fileinfotpl_aut, .fileinfotpl_aut").first().next("td").clone(); autor.find("style,script,.licensetpl,table").remove();
  return { titulo: sem(String(ld.name ?? $("h1").text().replace(/^(File|Ficheiro|Arquivo):|\.\w+$/g, ""))).slice(0, 160), pagina, url, largura: parseInt(String(ld.width ?? "0")) || 0, credito: sem(autor.text()).slice(0, 120) || "autor não informado", licenca, restricoes: $("[class*=personality], .restriction-personality").length ? "Direitos de personalidade: confira antes de usar" : "" };
}
export async function buscarNoCommons(link: string): Promise<Commons> {
  const m = decodeURI(link).match(/^https:\/\/commons\.(?:m\.)?wikimedia\.org\/wiki\/((?:File|Ficheiro|Arquivo):[^?#]+)$/); if (!m) throw new Error("Cole o link da página da imagem, como https://commons.wikimedia.org/wiki/File:…");
  const pagina = `https://commons.wikimedia.org/wiki/${encodeURI(m[1]!)}`; return lerPaginaCommons((await buscarEducado(pagina)).texto, pagina);
}
export async function baixarImagem(url: string) {
  if (!/^https:\/\/upload\.wikimedia\.org\//.test(url)) throw new ErroRede("Origem não permitida");
  const { AGENTE } = await import("./rede"); const r = await fetch(url, { headers: { "user-agent": AGENTE() }, signal: AbortSignal.timeout(60_000) });
  if (r.status === 429) { const m = Math.ceil((Number(r.headers.get("retry-after")) || 600) / 60); await r.body?.cancel(); throw new ErroRede(`A Wikimedia limitou os downloads deste servidor. Tente de novo em ${m} min, ou baixe a foto no seu aparelho e envie pelo formulário acima.`, 429); }
  if (!r.ok) throw new ErroRede(`A Wikimedia respondeu HTTP ${r.status}`, r.status);
  if (Number(r.headers.get("content-length") ?? 0) > 40_000_000) throw new ErroRede("Imagem grande demais");
  return Buffer.from(await r.arrayBuffer());
}

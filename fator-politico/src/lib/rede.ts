import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import robotsParser from "robots-parser";
import { SITE } from "./config";

export const AGENTE = () => `FatorPoliticoBot/1.0 (+${SITE()}/robo/)`;
export class ErroRede extends Error { constructor(m: string, public http?: number, public esperar?: number) { super(m); } }

function privado(ip: string) {
  let v = ip.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  // IPv4 dentro de IPv6: a URL normaliza ::ffff:127.0.0.1 para ::ffff:7f00:1.
  const m = v.match(/^(?:::ffff:|::|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (m) { const x = parseInt(m[1]!, 16), y = parseInt(m[2]!, 16); v = `${x >> 8}.${x & 255}.${y >> 8}.${y & 255}`; }
  if (isIP(v) === 4) { const [a, b, c] = v.split(".").map(Number) as [number, number, number]; return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) || (a === 198 && (b === 18 || b === 19)); }
  return v === "::" || v === "::1" || /^(f[cd]|fe[89a-f]|ff|2002:)/.test(v);
}
/** Barra endereços internos: um cadastro de fonte não pode virar porta de entrada para a rede do servidor. */
export async function validarUrl(bruta: string) {
  let u: URL;
  try { u = new URL(bruta); } catch { throw new ErroRede("Endereço inválido"); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new ErroRede("Só são aceitos endereços http(s) públicos");
  if (u.port && !["80", "443"].includes(u.port)) throw new ErroRede("Porta não permitida");
  const h = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(h) ? privado(h) : h === "localhost" || !h.includes(".") || /\.(local|internal|localhost)$/.test(h)) throw new ErroRede("Endereço interno não permitido");
  if (!isIP(h)) {
    const ips = await lookup(h, { all: true }).catch(() => null);
    // Atrás de proxy de saída o DNS local pode não resolver; aí quem resolve é o proxy.
    if (!ips && !process.env.HTTPS_PROXY) throw new ErroRede("Domínio não encontrado");
    if (ips?.some((i) => privado(i.address))) throw new ErroRede("Endereço interno não permitido");
  }
  return u;
}

export async function buscar(url: string, o: { cabecalhos?: Record<string, string>; limite?: number; tempo?: number } = {}) {
  let atual = url;
  for (let i = 0; i < 6; i++) {
    const u = await validarUrl(atual);
    let r: Response;
    try { r = await fetch(u, { redirect: "manual", headers: { "user-agent": AGENTE(), accept: "*/*", ...o.cabecalhos }, signal: AbortSignal.timeout(o.tempo ?? 20_000) }); }
    catch (e) { throw new ErroRede(`Sem resposta: ${(e as Error).name === "TimeoutError" ? "tempo esgotado" : ((e as Error & { cause?: Error }).cause?.message ?? (e as Error).message)}`); }
    if ([301, 302, 303, 307, 308].includes(r.status)) { const l = r.headers.get("location"); await r.body?.cancel(); if (!l) throw new ErroRede("Redirecionamento sem destino"); atual = new URL(l, u).href; continue; }
    if (r.status === 304) return { status: 304, texto: "", url: atual, r };
    if (!r.ok) {
      await r.body?.cancel();
      const ra = r.headers.get("retry-after");
      const espera = ra ? (Number(ra) || Math.max(0, (Date.parse(ra) - Date.now()) / 1000)) : undefined;
      throw new ErroRede(r.status === 401 || r.status === 403 ? `HTTP ${r.status}: o site recusa acesso automatizado` : `HTTP ${r.status}`, r.status, espera);
    }
    const partes: Uint8Array[] = []; let total = 0;
    for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { total += p.length; if (total > (o.limite ?? 8_000_000)) throw new ErroRede("Resposta grande demais"); partes.push(p); }
    const b = Buffer.concat(partes);
    const cs = /charset=["']?([\w-]+)/i.exec(r.headers.get("content-type") ?? "")?.[1] ?? /encoding=["']([\w-]+)/.exec(b.subarray(0, 200).toString("latin1"))?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(b.subarray(0, 2000).toString("latin1"))?.[1] ?? "utf-8";
    let texto: string; try { texto = new TextDecoder(cs).decode(b); } catch { texto = b.toString("utf8"); }
    return { status: r.status, texto, url: atual, r };
  }
  throw new ErroRede("Redirecionamentos demais");
}

const cache = new Map<string, { ate: number; p: Promise<{ permite: (u: string) => boolean; atraso: number; falha?: string }> }>();
/** robots.txt conforme a RFC 9309: 4xx libera; 5xx ou sem resposta bloqueia até conseguir ler. */
export function robots(url: string): Promise<{ permite: (u: string) => boolean; atraso: number; falha?: string }> {
  const origem = new URL(url).origin, c = cache.get(origem);
  if (c && c.ate > Date.now()) return c.p;
  const p = buscar(`${origem}/robots.txt`, { limite: 500_000, tempo: 10_000 }).then(
    ({ texto }) => { const r = robotsParser(`${origem}/robots.txt`, texto); return { permite: (u: string) => r.isAllowed(u, "FatorPoliticoBot") !== false, atraso: r.getCrawlDelay("FatorPoliticoBot") ?? 0 }; },
    (e: ErroRede) => { const ok = !!e.http && e.http < 500 && e.http !== 429; if (!ok) cache.delete(origem); return { permite: () => ok, atraso: 0, ...(ok ? {} : { falha: e.message }) }; });
  cache.set(origem, { ate: Date.now() + 3_600_000, p });
  return p;
}
const ultima = new Map<string, number>();
/** Uma requisição por vez a cada domínio, com pausa mínima de 1 s ou o Crawl-delay do site. */
export async function buscarEducado(url: string, o: Parameters<typeof buscar>[1] = {}) {
  await validarUrl(url);
  const rb = await robots(url);
  if (rb.falha) throw new ErroRede(`Não foi possível ler o robots.txt do site (${rb.falha}). Por segurança, a coleta espera.`);
  if (!rb.permite(url)) throw new ErroRede("Bloqueado pelo robots.txt do site");
  const h = new URL(url).host, agora = Date.now(), vez = Math.max(agora, (ultima.get(h) ?? 0) + Math.max(1, Math.min(rb.atraso, 60)) * 1000);
  ultima.set(h, vez);
  if (vez > agora) await new Promise((ok) => setTimeout(ok, vez - agora));
  return buscar(url, o);
}

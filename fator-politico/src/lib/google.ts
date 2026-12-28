import { createSign } from "node:crypto";
import { sql, json } from "./db";
import { config, segredo } from "./config";

/** Token de conta de serviço (JWT RS256), sem SDK. Escopos só de leitura. */
export async function tokenGoogle(escopo: string) {
  const bruto = await segredo("GOOGLE_CONTA_SERVICO"); if (!bruto) throw new Error("Conta de serviço Google não configurada");
  const c = JSON.parse(bruto) as { client_email: string; private_key: string }, b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url"), t = Math.floor(Date.now() / 1000);
  const base = `${b({ alg: "RS256", typ: "JWT" })}.${b({ iss: c.client_email, scope: escopo, aud: "https://oauth2.googleapis.com/token", iat: t, exp: t + 3600 })}`;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${base}.${createSign("RSA-SHA256").update(base).sign(c.private_key, "base64url")}` }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Google OAuth: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return ((await r.json()) as { access_token: string }).access_token;
}
async function api(url: string, tk: string, corpo?: unknown) {
  const r = await fetch(url, { method: corpo ? "POST" : "GET", headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Google: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<any>;
}
const dia = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const guardar = (fonte: string, d: string, dim: string, chave: string, dados: unknown) => sql`insert into metricas_externas (fonte,dia,dimensao,chave,dados) values (${fonte},${d},${dim},${chave.slice(0, 500)},${json(dados)}) on conflict (fonte,dia,dimensao,chave) do update set dados=excluded.dados, coletado_em=now()`;

export async function sincronizarGsc() {
  const { gsc_site } = await config("google"); if (!gsc_site) throw new Error("Propriedade do Search Console não configurada");
  const tk = await tokenGoogle("https://www.googleapis.com/auth/webmasters.readonly"), base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gsc_site)}/searchAnalytics/query`; let n = 0;
  for (const [fonte, type, dim, nome] of [["gsc", "web", "query", "consulta"], ["gsc", "web", "page", "pagina"], ["discover", "discover", "page", "pagina"], ["googlenews", "googleNews", "page", "pagina"]] as const) {
    const r = await api(base, tk, { startDate: dia(4), endDate: dia(1), dimensions: ["date", dim], type, rowLimit: 5000, dataState: "all" });
    for (const l of r.rows ?? []) { await guardar(fonte, l.keys[0], nome, l.keys[1], { cliques: l.clicks, impressoes: l.impressions, ctr: l.ctr, posicao: l.position ?? null }); n++; }
  }
  return n;
}
export async function sincronizarGa4() {
  const { ga4_propriedade } = await config("google"); if (!/^\d+$/.test(ga4_propriedade)) throw new Error("Propriedade do GA4 não configurada (só números)");
  const tk = await tokenGoogle("https://www.googleapis.com/auth/analytics.readonly"), u = `https://analyticsdata.googleapis.com/v1beta/properties/${ga4_propriedade}`;
  const r = await api(`${u}:runReport`, tk, { dateRanges: [{ startDate: "7daysAgo", endDate: "today" }], dimensions: [{ name: "date" }, { name: "sessionDefaultChannelGroup" }], metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "averageSessionDuration" }], limit: "1000" });
  for (const l of r.rows ?? []) { const d = l.dimensionValues[0].value; await guardar("ga4", `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, "canal", l.dimensionValues[1].value, { usuarios: +l.metricValues[0].value, visualizacoes: +l.metricValues[1].value, duracao: +l.metricValues[2].value }); }
  return (r.rows ?? []).length;
}
/** Consulta oficial de indexação (URL Inspection API: só leitura, 2.000 por dia). Não pede indexação. */
export async function inspecionar(url: string) {
  const { gsc_site } = await config("google"), tk = await tokenGoogle("https://www.googleapis.com/auth/webmasters.readonly");
  const r = await api("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", tk, { inspectionUrl: url, siteUrl: gsc_site, languageCode: "pt-BR" }), i = r.inspectionResult?.indexStatusResult ?? {};
  return { veredito: i.verdict as string, cobertura: i.coverageState as string, ultimo: i.lastCrawlTime as string | undefined };
}

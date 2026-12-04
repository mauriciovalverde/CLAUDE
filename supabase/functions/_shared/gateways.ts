// Canais de envio do SOS – Invasão de Terra.
// Push (FCM/APNs) é o único canal ativo. SMS, WhatsApp e Cell Broadcast ficam desativados até existir integração
// contratada/institucional. Nenhum destes gateways simula uma integração real.
import { CELL_BROADCAST_NAO_CONFIGURADO, classificarApns, classificarFcm, mensagemFcm, payloadApns, cabecalhosApns, type AlertaEnvio, type Preferencias, type Resultado } from "./sos-core.ts";

type Fetch = typeof fetch;

// ================================================================== Cell Broadcast (interface para integração oficial futura)
export type CellBroadcastAlerta = { id: string; titulo: string; mensagem: string; centro: { lat: number; lng: number }; raio_m: number; severidade: string };
export type CellBroadcastResposta = { ok: boolean; configurado: boolean; mensagem: string; id_externo?: string; status?: string };

export interface CellBroadcastGateway {
  validateCredentials(): Promise<CellBroadcastResposta>;
  createRegionalAlert(a: CellBroadcastAlerta): Promise<CellBroadcastResposta>;
  sendAlert(idExterno: string): Promise<CellBroadcastResposta>;
  cancelAlert(idExterno: string, motivo: string): Promise<CellBroadcastResposta>;
  getDeliveryStatus(idExterno: string): Promise<CellBroadcastResposta>;
}

/** Padrão: desativado. Só deve ser substituído por uma implementação oficial (Defesa Civil/Anatel/operadoras)
 *  com credenciais e autorização institucional cadastradas. */
export class CellBroadcastNaoConfigurado implements CellBroadcastGateway {
  private r(): Promise<CellBroadcastResposta> { return Promise.resolve({ ok: false, configurado: false, mensagem: CELL_BROADCAST_NAO_CONFIGURADO }); }
  validateCredentials() { return this.r(); }
  createRegionalAlert(_a: CellBroadcastAlerta) { return this.r(); }
  sendAlert(_id: string) { return this.r(); }
  cancelAlert(_id: string, _m: string) { return this.r(); }
  getDeliveryStatus(_id: string) { return this.r(); }
}
export function cellBroadcastGateway(cfg: { habilitado?: boolean; autorizacao_institucional?: string | null; credenciais_cadastradas?: boolean }): CellBroadcastGateway {
  // Ainda não existe implementação oficial. Mesmo habilitado na configuração, continua desativado até alguém
  // escrever o adaptador do órgão/operadora — nunca fingimos que a mensagem foi para as operadoras.
  void cfg;
  return new CellBroadcastNaoConfigurado();
}
export const SMS_NAO_CONFIGURADO = "SMS não configurado: nenhum provedor contratado.";
export const WHATSAPP_NAO_CONFIGURADO = "WhatsApp não configurado: falta a integração oficial (WhatsApp Business Platform).";

// ================================================================== utilidades de assinatura (WebCrypto: Deno e Node 20+)
const enc = new TextEncoder();
export function b64url(dados: ArrayBuffer | Uint8Array | string) {
  const bytes = typeof dados === "string" ? enc.encode(dados) : dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function pemParaDer(pem: string) {
  const b = atob(pem.replace(/-----[^-]+-----/g, "").replace(/\\n/g, "").replace(/\s+/g, ""));
  const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u.buffer;
}
export async function jwtRS256(claims: Record<string, unknown>, pemPkcs8: string) {
  const chave = await crypto.subtle.importKey("pkcs8", pemParaDer(pemPkcs8), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const corpo = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  return `${corpo}.${b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, enc.encode(corpo)))}`;
}
export async function jwtES256(claims: Record<string, unknown>, pemPkcs8: string, kid: string) {
  const chave = await crypto.subtle.importKey("pkcs8", pemParaDer(pemPkcs8), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const corpo = `${b64url(JSON.stringify({ alg: "ES256", kid }))}.${b64url(JSON.stringify(claims))}`;
  return `${corpo}.${b64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, enc.encode(corpo)))}`;
}

// ================================================================== FCM HTTP v1
export type ContaServico = { project_id: string; client_email: string; private_key: string; token_uri?: string };
export class FcmSender {
  private tokenCache: { valor: string; expira: number } | null = null;
  private conta: ContaServico; private f: Fetch;
  constructor(conta: ContaServico, f: Fetch = fetch) { this.conta = conta; this.f = f; }
  async accessToken() {
    if (this.tokenCache && this.tokenCache.expira > Date.now() + 60_000) return this.tokenCache.valor;
    const agora = Math.floor(Date.now() / 1000);
    const uri = this.conta.token_uri ?? "https://oauth2.googleapis.com/token";
    const jwt = await jwtRS256({ iss: this.conta.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: uri, iat: agora, exp: agora + 3600 }, this.conta.private_key);
    const r = await this.f(uri, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${jwt}` });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`FCM: falha ao autenticar a conta de serviço (${r.status}).`);
    this.tokenCache = { valor: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return j.access_token as string;
  }
  async enviar(token: string, a: AlertaEnvio, pref?: Preferencias): Promise<Resultado> {
    const url = `https://fcm.googleapis.com/v1/projects/${this.conta.project_id}/messages:send`;
    const r = await this.f(url, { method: "POST", headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json" }, body: JSON.stringify(mensagemFcm(token, a, pref)) });
    return classificarFcm(r.status, await r.json().catch(() => ({})));
  }
}

// ================================================================== APNs (token .p8)
export type ConfigApns = { keyP8: string; keyId: string; teamId: string; bundleId: string; producao: boolean; criticalAutorizado: boolean };
export class ApnsSender {
  private jwtCache: { valor: string; criado: number } | null = null;
  private c: ConfigApns; private f: Fetch;
  constructor(c: ConfigApns, f: Fetch = fetch) { this.c = c; this.f = f; }
  private async jwt() {
    // A Apple aceita o mesmo token por até 1 hora; renovamos a cada 50 minutos.
    if (this.jwtCache && Date.now() - this.jwtCache.criado < 50 * 60_000) return this.jwtCache.valor;
    const v = await jwtES256({ iss: this.c.teamId, iat: Math.floor(Date.now() / 1000) }, this.c.keyP8, this.c.keyId);
    this.jwtCache = { valor: v, criado: Date.now() };
    return v;
  }
  async enviar(token: string, a: AlertaEnvio, pref?: Preferencias): Promise<Resultado> {
    const host = this.c.producao ? "https://api.push.apple.com" : "https://api.sandbox.push.apple.com";
    const r = await this.f(`${host}/3/device/${token}`, {
      method: "POST",
      headers: { authorization: `bearer ${await this.jwt()}`, ...cabecalhosApns(this.c.bundleId), "content-type": "application/json" },
      body: JSON.stringify(payloadApns(a, { criticalAutorizado: this.c.criticalAutorizado, pref })),
    });
    const corpo = r.status === 200 ? {} : await r.json().catch(() => ({}));
    return classificarApns(r.status, corpo, r.headers.get("apns-id"));
  }
}

// ================================================================== envio com nova tentativa
export type Envio = { delivery_id: string; platform: "android" | "ios" | "web"; token: string; pref: Preferencias };
export type Senders = { fcm?: { enviar: FcmSender["enviar"] } | null; apns?: { enviar: ApnsSender["enviar"] } | null };
export async function enviarUm(s: Senders, e: Envio, a: AlertaEnvio, espera = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<Resultado> {
  const sender = e.platform === "android" ? s.fcm : e.platform === "ios" ? s.apns : null;
  if (!sender) return { status: "falhou", tokenInvalido: false, repetir: false, erro: e.platform === "web" ? "Navegador sem push nativo" : `Credenciais de push ${e.platform === "ios" ? "APNs" : "FCM"} não configuradas no servidor` };
  let ultimo: Resultado = { status: "falhou", tokenInvalido: false, repetir: false, erro: "sem tentativa" };
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try { ultimo = await sender.enviar(e.token, { ...a, delivery_id: e.delivery_id }, e.pref); }
    catch (err) { ultimo = { status: "falhou", tokenInvalido: false, repetir: true, erro: String((err as Error)?.message ?? err).slice(0, 300) }; }
    if (!ultimo.repetir) return ultimo;
    await espera(400 * 2 ** tentativa);
  }
  return ultimo;
}
/** Executa tarefas com limite de concorrência. */
export async function emLotes<T, R>(itens: T[], limite: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, async () => { while (i < itens.length) { const k = i++; out[k] = await fn(itens[k]); } }));
  return out;
}

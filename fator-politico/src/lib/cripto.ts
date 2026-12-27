import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const chave = () => {
  const c = process.env.APP_CHAVE;
  if (!c || c.length < 32) throw new Error("APP_CHAVE ausente ou curta (gere com: openssl rand -base64 32)");
  return createHash("sha256").update(c).digest();
};

export function cifrar(texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), dados]).toString("base64");
}
export function decifrar(b64: string) {
  const b = Buffer.from(b64, "base64");
  const d = createDecipheriv("aes-256-gcm", chave(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export const hmac = (s: string) => createHmac("sha256", chave()).update(s).digest("hex");
export const token = (n = 32) => randomBytes(n).toString("base64url");
export const iguais = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest(), y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

const derivar = (senha: string, sal: Buffer) =>
  new Promise<Buffer>((ok, erro) => scrypt(senha.normalize("NFKC"), sal, 64, { N: 1 << 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? erro(e) : ok(k))));
export async function criarHashSenha(senha: string) {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString("base64")}$${(await derivar(senha, sal)).toString("base64")}`;
}
export async function conferirSenha(senha: string, hash: string) {
  const [, sal, k] = hash.split("$");
  if (!sal || !k) return false;
  return timingSafeEqual(await derivar(senha, Buffer.from(sal, "base64")), Buffer.from(k, "base64"));
}

// ── TOTP (RFC 6238): SHA-1, 6 dígitos, 30 s, o que os aplicativos autenticadores esperam ──
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function gerarSegredoTotp() {
  return Array.from(randomBytes(32), (b) => B32[b & 31]).join("");
}
function deBase32(s: string) {
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}
export function codigoTotp(segredo: string, passo: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(passo));
  const h = createHmac("sha1", deBase32(segredo)).update(msg).digest();
  const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Devolve o passo aceito (para impedir reuso do mesmo código) ou null. */
export function conferirTotp(segredo: string, codigo: string, ultimoPasso = 0, agora = Date.now()) {
  const atual = Math.floor(agora / 30_000);
  for (const p of [atual, atual - 1, atual + 1]) if (p > ultimoPasso && iguais(codigoTotp(segredo, p), codigo.replace(/\D/g, ""))) return p;
  return null;
}

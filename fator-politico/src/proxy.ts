import { NextResponse, type NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { memoria } from "@/lib/memoria";
import { SITE } from "@/lib/config";

export async function proxy(req: NextRequest) {
  const p = req.nextUrl.pathname, admin = p.startsWith("/admin") || p.startsWith("/entrar");
  if (!admin && req.method === "GET" && p.split("/").length >= 3) {
    const mapa = await memoria("redir", 30, async () => new Map((await sql`select de, para from redirecionamentos`).map((r) => [r.de as string, r.para as string]))).catch(() => new Map<string, string>());
    const para = mapa.get(p.endsWith("/") ? p : p + "/");
    // O Next exige endereço absoluto aqui; usa o domínio oficial, não o cabeçalho Host, que o visitante controla.
    if (para) return NextResponse.redirect(new URL(para + req.nextUrl.search, SITE()), 301);
  }
  const nonce = btoa(crypto.randomUUID()), dev = process.env.NODE_ENV === "development";
  const google = admin ? "" : " https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google";
  const csp = [`default-src 'self'`, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: https://i.ytimg.com https://upload.wikimedia.org${google}`, `font-src 'self'`, `connect-src 'self'${google}`, `frame-src https://www.youtube-nocookie.com${google}`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`].join("; ");
  const h = new Headers(req.headers); h.set("x-nonce", nonce); h.set("content-security-policy", csp);
  const r = NextResponse.next({ request: { headers: h } });
  r.headers.set("content-security-policy", csp);
  // O HTML público é igual para todos: a borda guarda por 60 s e serve a cópia antiga enquanto renova.
  if (!admin && req.method === "GET" && !p.startsWith("/api") && !p.startsWith("/newsletter") && !p.startsWith("/busca")) r.headers.set("cloudflare-cdn-cache-control", "public, max-age=60, stale-while-revalidate=600, stale-if-error=86400");
  return r;
}
export const config = { matcher: ["/((?!_next/static|_next/image|midia/|favicon.ico|icone.svg).*)"] };

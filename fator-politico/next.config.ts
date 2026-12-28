import type { NextConfig } from "next";
// Só no ambiente de teste do Codespaces, cujo proxy troca a origem do navegador. Em produção fica vazio.
const extra = [process.env.ORIGEM_EXTRA, process.env.ORIGEM_EXTRA && process.env.SITE_URL].filter(Boolean).map((u) => new URL(u!).host);
const c: NextConfig = {
  trailingSlash: true, poweredByHeader: false, output: "standalone",
  serverExternalPackages: ["sharp", "postgres"],
  experimental: { globalNotFound: true, serverActions: { bodySizeLimit: "25mb", ...(extra.length ? { allowedOrigins: extra } : {}) } },
  outputFileTracingIncludes: { "/**": ["./db/**"] },
  // O repositório tem outros projetos com lockfile próprio na raiz.
  turbopack: { root: import.meta.dirname }, outputFileTracingRoot: import.meta.dirname,
  async headers() {
    return [{ source: "/:p*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }, { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] },
      { source: "/admin/:p*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "private, no-store" }] }];
  },
};
export default c;

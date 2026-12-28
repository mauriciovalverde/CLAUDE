import { SITE } from "@/lib/config";
export const dynamic = "force-dynamic";
export const GET = () => new Response(`User-agent: *
Disallow: /admin/
Disallow: /entrar/
Disallow: /api/
Disallow: /busca/

Sitemap: ${SITE()}/sitemap-index.xml
Sitemap: ${SITE()}/news-sitemap.xml
`, { headers: { "content-type": "text/plain; charset=utf-8" } });

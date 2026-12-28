// Confere um site no ar. Uso: node scripts/fumaca.mjs https://fatorpolitico.com.br
const B = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, ""); let falhas = 0;
const ver = (nome, ok, extra = "") => { console.log(ok ? "ok  " : "ERRO", nome, ok ? "" : extra); if (!ok) falhas++; };
const g = async (u) => { const r = await fetch(B + u, { redirect: "manual" }); return { s: r.status, h: r.headers, t: await r.text() }; };
const inicio = await g("/");
ver("página inicial", inicio.s === 200 && /<h1/.test(inicio.t), inicio.s);
ver("política de segurança de conteúdo", /default-src 'self'/.test(inicio.h.get("content-security-policy") ?? ""));
ver("não anuncia a tecnologia", !inicio.h.get("x-powered-by"));
for (const u of ["/politica/", "/quem-somos/", "/politica-editorial/", "/politica-de-privacidade/", "/contato/"]) { const r = await g(u); ver(u, r.s === 200 && /rel="canonical"/.test(r.t), r.s); }
for (const [u, re] of [["/robots.txt", /Sitemap:/], ["/sitemap-index.xml", /<sitemapindex/], ["/sitemap.xml", /<urlset/], ["/news-sitemap.xml", /schemas\/sitemap-news/], ["/rss.xml", /<rss/]]) { const r = await g(u); ver(u, r.s === 200 && re.test(r.t), r.s); }
ver("página inexistente responde 404", (await g("/nao-existe/pagina-nenhuma/")).s === 404);
const adm = await g("/admin/"); ver("painel exige acesso", [302, 303, 307, 308].includes(adm.s) && /entrar/.test(adm.h.get("location") ?? ""), adm.s);
ver("painel fora do Google", /noindex/.test(adm.h.get("x-robots-tag") ?? ""));
const s = await g("/api/saude/"); ver("banco respondendo", JSON.parse(s.t).banco === true); if (process.argv.includes("--worker")) ver("worker respondendo", JSON.parse(s.t).worker === true);
process.exit(falhas ? 1 : 0);

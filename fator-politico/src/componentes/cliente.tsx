"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const guardado = <T,>(k: string, p: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return p; } };
const mandar = (o: object) => { const b = JSON.stringify(o); if (!navigator.sendBeacon?.("/api/a/", b)) void fetch("/api/a/", { method: "POST", body: b, keepalive: true }); };

/** Medição própria, sem cookie nem identificador no aparelho. */
export function Medicao({ materia }: { materia?: number }) {
  const caminho = usePathname();
  useEffect(() => {
    const id = crypto.randomUUID(), q = new URLSearchParams(location.search); let seg = 0, rol = 0, env = -1;
    mandar({ t: "v", id, c: caminho, m: materia, r: document.referrer, u: q.get("utm_source") });
    const rolar = () => { const h = document.documentElement; rol = Math.max(rol, Math.min(100, Math.round(((h.scrollTop + innerHeight) / Math.max(1, h.scrollHeight)) * 100))); };
    const rel = setInterval(() => { if (!document.hidden) { seg++; if (seg === 10 || seg % 30 === 0) sair(); } }, 1000);
    const sair = () => { if (seg !== env) { env = seg; mandar({ t: "s", id, s: seg, p: rol }); } };
    addEventListener("scroll", rolar, { passive: true }); rolar(); const vis = () => { if (document.hidden) sair(); }; document.addEventListener("visibilitychange", vis);
    const vistos = new Set<string>(), io = new IntersectionObserver((es) => es.forEach((e) => { const d = ((e.target as Element).closest("[data-anuncio],[data-manchete]") as HTMLElement).dataset; const k = d.anuncio ? `a${d.anuncio}` : `m${d.manchete}`; if (e.isIntersecting && !vistos.has(k)) { vistos.add(k); mandar(d.anuncio ? { t: "a", id: +d.anuncio } : { t: "mi", id: +d.manchete! }); } }), { threshold: 0.5 });
    document.querySelectorAll("[data-anuncio],[data-manchete]").forEach((e) => io.observe(e.querySelector("h1") ?? e)); // na manchete conta o título: o bloco com foto pode não caber na tela
    const clique = (e: MouseEvent) => { const m = (e.target as Element).closest("[data-manchete]"); if (m && (e.target as Element).closest("a")) mandar({ t: "mc", id: +(m as HTMLElement).dataset.manchete! }); };
    document.addEventListener("click", clique);
    return () => { sair(); clearInterval(rel); io.disconnect(); removeEventListener("scroll", rolar); document.removeEventListener("visibilitychange", vis); document.removeEventListener("click", clique); };
  }, [caminho, materia]);
  useEffect(() => { void import("web-vitals").then(({ onLCP, onINP, onCLS }) => { const f = (m: { name: string; value: number }) => mandar({ t: "w", n: m.name, x: m.value, c: location.pathname }); onLCP(f); onINP(f); onCLS(f); }); }, []);
  return null;
}

/** GA4 e AdSense só carregam depois do aceite. Sem eles configurados, não há o que consentir e o aviso não aparece. */
export function Consentimento({ ga4, adsense }: { ga4: string; adsense: string }) {
  const [v, setV] = useState<string | null>("?");
  useEffect(() => { setV(guardado<string | null>("fp_consentimento", null)); const f = () => { localStorage.removeItem("fp_consentimento"); setV(null); }; addEventListener("fp:consentimento", f); return () => removeEventListener("fp:consentimento", f); }, []);
  useEffect(() => {
    if (v !== "sim") return;
    const s = (src: string) => { const e = document.createElement("script"); e.async = true; e.src = src; e.crossOrigin = src.includes("syndication") ? "anonymous" : null; document.head.append(e); };
    const w = window as unknown as { dataLayer: unknown[]; adsbygoogle: unknown[] };
    if (ga4) { w.dataLayer ??= []; const g = function () { w.dataLayer.push(arguments); } as (...x: unknown[]) => void; g("js", new Date()); g("config", ga4); s(`https://www.googletagmanager.com/gtag/js?id=${ga4}`); }
    if (adsense) { s(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsense}`); document.querySelectorAll("ins.adsbygoogle").forEach(() => (w.adsbygoogle ??= []).push({})); }
  }, [v, ga4, adsense]);
  if (v !== null || (!ga4 && !adsense)) return null;
  const e = (x: string) => { localStorage.setItem("fp_consentimento", JSON.stringify(x)); setV(x); };
  return <div className="lgpd" role="region" aria-label="Privacidade"><div><p>Com sua permissão, usamos cookies do Google para medir audiência e exibir anúncios. O site funciona igual se você recusar. <a href="/politica-de-privacidade/"><u>Política de privacidade</u></a></p><button className="bt s" onClick={() => e("nao")}>Recusar</button><button className="bt" onClick={() => e("sim")}>Aceitar</button></div></div>;
}
export const ReverConsentimento = () => <button className="lk" style={{ background: "none", border: 0, color: "inherit", padding: 0, cursor: "pointer" }} onClick={() => dispatchEvent(new Event("fp:consentimento"))}>Preferências de cookies</button>;

export function Compartilhar({ titulo, link }: { titulo: string; link: string }) {
  const [ok, setOk] = useState(false), [nat, setNat] = useState(false); useEffect(() => setNat(!!navigator.share), []);
  const t = encodeURIComponent(titulo), l = encodeURIComponent(link), p = { target: "_blank", rel: "noopener" };
  return <div className="comp" aria-label="Compartilhar"><a {...p} href={`https://api.whatsapp.com/send?text=${t}%20${l}`}>WhatsApp</a><a {...p} href={`https://www.facebook.com/sharer/sharer.php?u=${l}`}>Facebook</a><a {...p} href={`https://twitter.com/intent/tweet?text=${t}&url=${l}`}>X</a><a {...p} href={`https://t.me/share/url?url=${l}&text=${t}`}>Telegram</a><button onClick={async () => { await navigator.clipboard.writeText(link); setOk(true); setTimeout(() => setOk(false), 2000); }}>{ok ? "Link copiado" : "Copiar link"}</button>{nat && <button onClick={() => void navigator.share({ title: titulo, url: link }).catch(() => {})}>Mais opções</button>}</div>;
}
/** O acompanhamento fica só no aparelho do leitor; nada é enviado ao servidor. */
export function Acompanhar({ nome, caminho }: { nome: string; caminho: string }) {
  const [s, setS] = useState(false); useEffect(() => setS(guardado<{ c: string }[]>("fp_assuntos", []).some((x) => x.c === caminho)), [caminho]);
  return <button className="bt s" aria-pressed={s} onClick={() => { const l = guardado<{ n: string; c: string }[]>("fp_assuntos", []).filter((x) => x.c !== caminho); if (!s) l.push({ n: nome, c: caminho }); localStorage.setItem("fp_assuntos", JSON.stringify(l)); setS(!s); }}>{s ? `Acompanhando ${nome}` : `Acompanhar ${nome}`}</button>;
}
export function MeusAssuntos() {
  const [l, setL] = useState<{ n: string; c: string; m?: { titulo: string; url: string; publicada_em: string }[] }[] | null>(null);
  useEffect(() => { const s = guardado<{ n: string; c: string }[]>("fp_assuntos", []); setL(s); void Promise.all(s.map(async (x) => ({ ...x, m: (await fetch(`/api/v1/materias/?assunto=${encodeURIComponent(x.c)}&n=5`).then((r) => r.json()).catch(() => ({ materias: [] }))).materias }))).then(setL); }, []);
  if (!l) return <p>Carregando…</p>; if (!l.length) return <p>Você ainda não acompanha nenhum assunto. Abra uma página de assunto ou de personagem e toque em “Acompanhar”. A lista fica guardada só neste aparelho.</p>;
  return <>{l.map((x) => <section className="bloco" key={x.c}><header><h2><a href={x.c}>{x.n}</a></h2></header><ul className="fio">{x.m?.map((m) => <li key={m.url}><time>{new Date(m.publicada_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</time><a href={m.url}>{m.titulo}</a></li>)}</ul></section>)}</>;
}
export function Formulario({ rota, extra, campos, botao, ok }: { rota: string; extra?: Record<string, unknown>; campos: "email" | "mensagem" | "denuncia"; botao: string; ok: string }) {
  const [e, setE] = useState<{ ok?: boolean; m?: string; indo?: boolean }>({}), ini = useRef(0); useEffect(() => { ini.current = Date.now(); }, []);
  if (e.ok) return <p role="status"><strong>{e.m}</strong></p>;
  return <form className="f" onSubmit={async (ev) => { ev.preventDefault(); setE({ indo: true }); const d = Object.fromEntries(new FormData(ev.currentTarget)); try { const r = await fetch(rota, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...d, ...extra, tempo: Date.now() - ini.current }) }), j = await r.json(); setE(r.ok ? { ok: true, m: j.mensagem ?? ok } : { m: j.erro ?? "Não foi possível enviar. Tente de novo." }); } catch { setE({ m: "Sem conexão. Tente de novo." }); } }}>
    <div className="mel" aria-hidden="true"><label>Site<input name="site" tabIndex={-1} autoComplete="off" /></label></div>
    {campos !== "email" && <label>Nome{campos === "denuncia" && " (opcional)"}<input name="nome" required={campos === "mensagem"} maxLength={120} autoComplete="name" /></label>}
    <label>E-mail{campos === "denuncia" && " (opcional)"}<input type="email" name="email" required={campos !== "denuncia"} maxLength={200} autoComplete="email" /></label>
    {campos !== "email" && <label>Mensagem<textarea name="texto" required minLength={15} maxLength={8000} rows={7} /></label>}
    <label className="lin"><input type="checkbox" name="aceite" required /><span>Li a <a href="/politica-de-privacidade/"><u>política de privacidade</u></a> e concordo com o uso destes dados para {campos === "email" ? "receber a newsletter" : "responder a este contato"}.</span></label>
    {e.m && <p role="alert" className="aviso">{e.m}</p>}<div><button className="bt" disabled={e.indo}>{e.indo ? "Enviando…" : botao}</button></div></form>;
}

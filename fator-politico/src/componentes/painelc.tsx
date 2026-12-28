"use client";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/componentes/logo";
import type { Resposta } from "@/lib/acao";
type Acao = (fd: FormData) => Promise<Resposta>;

/** Envia sem recarregar: em caso de erro, nada do que foi digitado se perde. */
export function Form({ acao, children, className = "f", confirma, limpar }: { acao: Acao; children: ReactNode; className?: string; confirma?: string; limpar?: boolean }) {
  const [r, setR] = useState<Resposta>({}), [indo, ir] = useTransition(), rt = useRouter();
  return <form className={className} aria-busy={indo} onSubmit={(e) => {
    e.preventDefault(); if (indo) return; const f = e.currentTarget, b = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null, c = b?.dataset.confirma ?? confirma; if (c && !confirm(c)) return;
    const fd = new FormData(f, b); setR({});
    ir(async () => { try { const x = await acao(fd); setR(x ?? {}); if (x?.ok) { if (limpar) f.reset(); if (x.ir) rt.push(x.ir); else rt.refresh(); } } catch { setR({ erro: "Sem resposta do servidor. Confira a conexão e tente de novo." }); } });
  }}><fieldset disabled={indo} style={{ display: "contents" }}>{children}</fieldset>{(r.ok || r.erro) && <p className={`av ${r.erro ? "er" : "ok"}`} role={r.erro ? "alert" : "status"}>{r.erro ?? r.ok}</p>}{indo && <span className="m" role="status">Aguarde…</span>}</form>;
}
export function Casca({ menu, children }: { menu: { g: string; l: [string, string, number?][] }[]; children: ReactNode }) {
  const [a, setA] = useState(false), p = usePathname(); useEffect(() => setA(false), [p]);
  const lista = menu.flatMap((g) => g.l.map(([h]) => h)), atual = lista.filter((h) => h !== "/admin/" ? p.startsWith(h) : p === h).sort((x, y) => y.length - x.length)[0];
  return <div className={`pn${a ? " ab-m" : ""}`}><div className="top"><Logo fundo="escuro" /><button onClick={() => setA(!a)} aria-expanded={a}>{a ? "Fechar" : "Menu"}</button></div>
    <nav className="lat" aria-label="Painel"><a className="mk" href="/admin/"><Logo fundo="escuro" /></a>{menu.map((g) => <section key={g.g}><h2>{g.g}</h2><ul>{g.l.map(([h, n, q]) => <li key={h}><a href={h} aria-current={h === atual ? "page" : undefined}>{n}{!!q && <b>{q}</b>}</a></li>)}</ul></section>)}</nav>
    <main className="ct">{children}</main></div>;
}
/** Renova os dados da tela sozinha, sem perder rolagem; pausa quando a aba está escondida. */
export function AutoAtualizar({ s }: { s: number }) {
  const rt = useRouter(), [h, setH] = useState("");
  useEffect(() => { setH(new Date().toLocaleTimeString("pt-BR")); const t = setInterval(() => { if (document.hidden || document.activeElement?.matches("input,textarea,select")) return; rt.refresh(); setH(new Date().toLocaleTimeString("pt-BR")); }, s * 1000); return () => clearInterval(t); }, [rt, s]);
  return <span className="m">Atualiza a cada {s} s{h && `, última às ${h}`}</span>;
}
export function Copiar({ texto, children = "Copiar" }: { texto: string; children?: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="bt s p" onClick={async () => { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1800); }}>{ok ? "Copiado" : children}</button>;
}
export function Contado({ nome, valor, rotulo, min, max, area }: { nome: string; valor: string; rotulo: string; min: number; max: number; area?: boolean }) {
  const [n, setN] = useState(valor.length), p = { name: nome, defaultValue: valor, onChange: (e: { currentTarget: { value: string } }) => setN(e.currentTarget.value.length) };
  return <label>{rotulo}{area ? <textarea {...p} rows={3} /> : <input {...p} />}<small style={n && (n < min || n > max) ? { color: "#930b13" } : undefined}>{n} letras. Faixa indicada: {min} a {max}.</small></label>;
}

type Cart = { id: number; titulo: string; info: string };
/** Arrastar no computador; no celular e pelo teclado, os botões fazem o mesmo. */
export function MontarCapa({ acao, inicial, banco }: { acao: Acao; inicial: { manchete: Cart[]; secundarias: Cart[] }; banco: Cart[] }) {
  const [z, setZ] = useState(inicial), [msg, setMsg] = useState<Resposta>({}), [mudou, setMudou] = useState(false), pego = useRef<Cart | null>(null), [arr, setArr] = useState<number | null>(null), [q, setQ] = useState("");
  const usados = [...z.manchete, ...z.secundarias].map((c) => c.id), livres = banco.filter((c) => !usados.includes(c.id) && c.titulo.toLowerCase().includes(q.toLowerCase()));
  const por = (c: Cart, onde: "manchete" | "secundarias" | null, pos = 99) => { setMudou(true); setZ((v) => { const m = v.manchete.filter((x) => x.id !== c.id), s = v.secundarias.filter((x) => x.id !== c.id); if (onde === "manchete") { const sai = m[0]; return { manchete: [c], secundarias: sai ? [sai, ...s].slice(0, 5) : s }; } if (onde) s.splice(Math.min(pos, s.length), 0, c); return { manchete: m, secundarias: s.slice(0, 5) }; }); };
  const solta = (onde: "manchete" | "secundarias" | null, pos?: number) => ({ onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); if (pego.current) por(pego.current, onde, pos); pego.current = null; setArr(null); } });
  const cartao = (c: Cart, onde: "manchete" | "secundarias" | null, i = 0) => <div key={c.id} className={`cart${arr === c.id ? " arr" : ""}`} draggable onDragStart={() => { pego.current = c; setArr(c.id); }} onDragEnd={() => setArr(null)} {...(onde === "secundarias" ? solta(onde, i) : {})}><span className="pg" aria-hidden="true">⠿</span><div><h3>{c.titulo}</h3><p className="m">{c.info}</p></div><div className="lin">{onde !== "manchete" && <button type="button" className="bt s p" onClick={() => por(c, "manchete")}>Manchete</button>}{onde === null && <button type="button" className="bt s p" onClick={() => por(c, "secundarias")}>Destaque</button>}{onde === "secundarias" && <><button type="button" className="bt s p" aria-label="Subir" disabled={!i} onClick={() => por(c, onde, i - 1)}>↑</button><button type="button" className="bt s p" aria-label="Descer" disabled={i === z.secundarias.length - 1} onClick={() => por(c, onde, i + 1)}>↓</button></>}{onde && <button type="button" className="bt s p" onClick={() => por(c, null)}>Tirar</button>}</div></div>;
  return <div className="d2" style={{ gridTemplateColumns: undefined }}><div><section className="cx"><h2>Manchete</h2><div className="solta" {...solta("manchete")}>{z.manchete.map((c) => cartao(c, "manchete"))}{!z.manchete.length && <p className="m">Arraste uma matéria para cá.</p>}</div></section><section className="cx"><h2>Destaques (até 5)</h2><div className="solta" {...solta("secundarias")}>{z.secundarias.map((c, i) => cartao(c, "secundarias", i))}{!z.secundarias.length && <p className="m">Arraste matérias para cá.</p>}</div></section>
    <div className="lin"><button className="bt v" disabled={!mudou} onClick={async () => { const fd = new FormData(); fd.set("manchete", z.manchete.map((c) => c.id).join()); fd.set("secundarias", z.secundarias.map((c) => c.id).join()); const r = await acao(fd); setMsg(r); if (r.ok) setMudou(false); }}>Publicar capa</button>{(msg.ok || msg.erro) && <span role="status" className={`av ${msg.erro ? "er" : "ok"}`} style={{ margin: 0 }}>{msg.erro ?? msg.ok}</span>}{mudou && <span className="m">Há mudanças ainda não publicadas.</span>}</div></div>
    <section className="cx"><h2>Matérias publicadas</h2><input type="search" placeholder="Filtrar" aria-label="Filtrar matérias" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} /><div style={{ display: "grid", gap: 8, maxHeight: 620, overflow: "auto" }} {...solta(null)}>{livres.slice(0, 40).map((c) => cartao(c, null))}{!livres.length && <p className="m">Nenhuma matéria disponível.</p>}</div></section></div>;
}

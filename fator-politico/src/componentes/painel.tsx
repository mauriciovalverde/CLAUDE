import Link from "next/link";
import type { ReactNode } from "react";
import type { Resposta } from "@/lib/acao";
import { Form } from "./painelc";
export const Titulo = ({ t, d, children }: { t: string; d?: ReactNode; children?: ReactNode }) => <header className="cab"><div><h1>{t}</h1>{d && <p>{d}</p>}</div>{children && <div className="lin">{children}</div>}</header>;
export const Caixa = ({ t, children, id }: { t?: ReactNode; children: ReactNode; id?: string }) => <section className="cx" id={id}>{t && <h2>{t}</h2>}{children}</section>;
export const Et = ({ c = "", children }: { c?: "" | "ok" | "al" | "er"; children: ReactNode }) => <span className={`et ${c}`}>{children}</span>;
export const Num = ({ r, v, s, href }: { r: string; v: ReactNode; s?: ReactNode; href?: string }) => { const c = <><span>{r}</span><strong>{v}</strong>{s && <small>{s}</small>}</>; return href ? <Link href={href}>{c}</Link> : <div>{c}</div>; };
/** Na tela pequena cada linha vira um bloco; data-r repete o nome da coluna. */
export function Tabela({ cols, linhas, vazio = "Nada por aqui ainda." }: { cols: (string | [string, "n"])[]; linhas: { k: string | number; c: ReactNode[] }[]; vazio?: string }) {
  if (!linhas.length) return <p className="m">{vazio}</p>; const h = cols.map((c) => (typeof c === "string" ? [c, ""] : c) as [string, string]);
  return <div className="tw"><table><thead><tr>{h.map(([n, c], i) => <th key={i} className={c}>{n}</th>)}</tr></thead><tbody>{linhas.map((l) => <tr key={l.k}>{l.c.map((x, i) => <td key={i} className={h[i]?.[1]} data-r={i && h[i]?.[0] ? h[i]![0] : undefined}>{x}</td>)}</tr>)}</tbody></table></div>;
}
export const Cp = ({ r, n, v, d, ...p }: { r: string; n: string; v?: string | number | null; d?: ReactNode } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "defaultValue">) => <label>{r}<input name={n} defaultValue={v ?? ""} {...p} />{d && <small>{d}</small>}</label>;
export const Tx = ({ r, n, v, d, ...p }: { r: string; n: string; v?: string | null; d?: ReactNode } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <label>{r}<textarea name={n} defaultValue={v ?? ""} {...p} />{d && <small>{d}</small>}</label>;
export const Sel = ({ r, n, v, op, d, vazio }: { r: string; n: string; v?: string | number | null; op: [string | number, string][]; d?: ReactNode; vazio?: string }) => <label>{r}<select name={n} defaultValue={v ?? ""}>{vazio !== undefined && <option value="">{vazio}</option>}{op.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{d && <small>{d}</small>}</label>;
export const Ck = ({ r, n, v }: { r: ReactNode; n: string; v?: boolean }) => <label className="ck"><input type="checkbox" name={n} defaultChecked={v} /><span>{r}</span></label>;
export const Oc = ({ d }: { d: Record<string, string | number> }) => <>{Object.entries(d).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
export const Botao = ({ acao, d = {}, children, c = "s p", confirma }: { acao: (fd: FormData) => Promise<Resposta>; d?: Record<string, string | number>; children: ReactNode; c?: string; confirma?: string }) => <Form acao={acao} className="lin" confirma={confirma}><Oc d={d} /><button className={`bt ${c}`}>{children}</button></Form>;
export const Abas = ({ l, a }: { l: [string, string, string?][]; a: string }) => <nav className="ab" aria-label="Seções">{l.map(([k, t, h]) => <Link key={k} href={h ?? `?v=${k}`} aria-current={k === a ? "page" : undefined}>{t}</Link>)}</nav>;
export const Barra = ({ p, al }: { p: number; al?: boolean }) => <div className="barra" role="img" aria-label={`${Math.round(p)}%`}><i className={al ? "al" : ""} style={{ width: `${Math.max(0, Math.min(100, p))}%` }} /></div>;
export const usd = (n: number) => `US$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: n && n < 0.1 ? 4 : 2 })}`;
export const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const MODOS: [string, string][] = [["manual", "Manual"], ["semi", "Semiautomático"], ["automatico", "Automático"]];

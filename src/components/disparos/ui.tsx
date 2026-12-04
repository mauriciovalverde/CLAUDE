import { createContext, useContext, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, X, type LucideIcon } from "lucide-react";
import { Card, Chip, inputCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import type { Opcoes } from "@/lib/disparos";

/** Nível de acesso do usuário na Central (1 leitura, 2 editor, 3 disparo) + dados comuns. */
export type CtxCentral = { nivel: number; dono: boolean; conectado: boolean; fuso: string; moeda: string; precos: Record<string, number>; ir: (secao: string, extra?: Record<string, string>) => void; recarregarStatus: () => void };
export const Central = createContext<CtxCentral | null>(null);
export function useCentral() {
  const c = useContext(Central);
  if (!c) throw new Error("useCentral fora da Central");
  return c;
}

export function Kpi({ icon: I, valor, rotulo, tom = "text-primary", sub }: { icon: LucideIcon; valor: ReactNode; rotulo: string; tom?: string; sub?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <I className={cn("h-5 w-5", tom)} aria-hidden="true" />
      <span className="font-display text-2xl font-extrabold sm:text-3xl">{valor}</span>
      <span className="text-sm text-muted-foreground">{rotulo}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </Card>
  );
}

/** Escolha múltipla com busca: chips do que foi escolhido + lista para acrescentar. */
export function MultiEscolha({ id, rotulo, opcoes, valor, onChange, vazio = "Nenhuma opção ainda" }: {
  id: string; rotulo: string; opcoes: { v: string; l?: string; n?: number }[]; valor: string[]; onChange: (v: string[]) => void; vazio?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [q, setQ] = useState("");
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const lista = opcoes.filter((o) => !valor.includes(o.v) && norm(o.l ?? o.v).includes(norm(q))).slice(0, 60);
  const rot = (v: string) => opcoes.find((o) => o.v === v)?.l ?? v;
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-l`} className="text-sm font-semibold text-navy">{rotulo}</span>
      <div className="flex flex-wrap items-center gap-1.5" aria-labelledby={`${id}-l`}>
        {valor.map((v) => (
          <button key={v} type="button" onClick={() => onChange(valor.filter((x) => x !== v))} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-primary-soft px-3 text-sm font-semibold text-primary" aria-label={`Remover ${rot(v)}`}>
            {rot(v)} <X className="h-3.5 w-3.5" />
          </button>
        ))}
        <button type="button" onClick={() => setAberto(!aberto)} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-border px-3 text-sm font-semibold text-navy" aria-expanded={aberto}>
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </button>
      </div>
      {aberto && (
        <div className="rounded-2xl border border-border bg-card p-2 shadow-sm">
          <input autoFocus className={cn(inputCls, "min-h-10")} placeholder="Procurar…" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Procurar em ${rotulo}`} />
          <ul className="mt-1 max-h-56 overflow-y-auto">
            {lista.length === 0 && <li className="p-2 text-sm text-muted-foreground">{opcoes.length ? "Nada encontrado" : vazio}</li>}
            {lista.map((o) => (
              <li key={o.v}>
                <button type="button" onClick={() => { onChange([...valor, o.v]); setQ(""); }} className="flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-sm hover:bg-muted">
                  <span>{o.l ?? o.v}</span>{o.n !== undefined && <span className="text-xs text-muted-foreground">{o.n}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Paginacao({ pagina, total, porPagina, onChange }: { pagina: number; total: number; porPagina: number; onChange: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-2 text-sm">
      <button className="tap grid min-w-11 place-items-center rounded-full border border-border bg-card disabled:opacity-40" disabled={pagina <= 0} onClick={() => onChange(pagina - 1)} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></button>
      <span>Página {pagina + 1} de {paginas}</span>
      <button className="tap grid min-w-11 place-items-center rounded-full border border-border bg-card disabled:opacity-40" disabled={pagina >= paginas - 1} onClick={() => onChange(pagina + 1)} aria-label="Próxima página"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

/** Caixa de seleção grande (toque fácil no celular). */
export function Marca({ marcado, parcial, onChange, rotulo }: { marcado: boolean; parcial?: boolean; onChange: () => void; rotulo: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={parcial ? "mixed" : marcado} aria-label={rotulo} onClick={onChange}
      className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition", marcado || parcial ? "border-primary bg-primary text-white" : "border-border bg-card")}>
      {marcado ? <Check className="h-4 w-4" /> : parcial ? <span className="h-0.5 w-3 rounded bg-white" /> : null}
    </button>
  );
}

/** Balão no estilo do WhatsApp para a prévia da mensagem. */
export function BolhaWhatsApp({ cabecalho, texto, rodape, botoes, midia }: { cabecalho?: string | null; texto: string; rodape?: string | null; botoes?: string[]; midia?: { tipo: string; url?: string | null; nome?: string | null } | null }) {
  return (
    <div className="rounded-2xl bg-[#E5DDD5] p-4 dark:bg-[#0B141A]">
      <div className="max-w-sm rounded-xl rounded-tl-none bg-white p-2.5 text-[15px] shadow-sm dark:bg-[#202C33] dark:text-white">
        {midia && midia.tipo !== "nenhuma" && midia.tipo !== "nenhum" && (
          midia.tipo === "imagem" && midia.url
            ? <img src={midia.url} alt="Imagem anexada" className="mb-2 max-h-56 w-full rounded-lg object-cover" />
            : <div className="mb-2 grid h-24 place-items-center rounded-lg bg-black/5 text-sm text-muted-foreground">{midia.tipo === "video" ? "🎬 Vídeo" : midia.tipo === "documento" ? `📄 ${midia.nome || "Documento"}` : "🖼️ Imagem"}{!midia.url && " (anexe o arquivo)"}</div>
        )}
        {cabecalho && <p className="mb-1 font-bold">{cabecalho}</p>}
        <p className="whitespace-pre-wrap break-words">{texto || <span className="text-muted-foreground">Sua mensagem aparece aqui…</span>}</p>
        {rodape && <p className="mt-1 text-xs text-gray-500">{rodape}</p>}
        <p className="mt-1 text-right text-[11px] text-gray-500">12:00 ✓✓</p>
      </div>
      {!!botoes?.length && (
        <div className="mt-1 flex max-w-sm flex-col gap-1">
          {botoes.map((b) => <div key={b} className="rounded-xl bg-white py-2 text-center text-sm font-semibold text-[#00A5F4] shadow-sm dark:bg-[#202C33]">{b}</div>)}
        </div>
      )}
    </div>
  );
}

export function SemPermissao({ precisa }: { precisa: string }) {
  return <Chip tom="amber">Requer nível “{precisa}”</Chip>;
}

export type { Opcoes };

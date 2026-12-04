import { useState } from "react";
import { Filter, Search, X } from "lucide-react";
import { Btn, inputCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { CONSENT, filtrosAtivos, type Consent, type Filtros, type Opcoes } from "@/lib/disparos";
import { MultiEscolha } from "./ui";

/** Filtros inteligentes combinados: cidade + bairro + categoria + etiquetas + grupos + origem + consentimento. */
export function FiltrosPainel({ valor, onChange, opcoes, abertoInicial = false, ocultarBusca = false }: {
  valor: Filtros; onChange: (f: Filtros) => void; opcoes: Opcoes | null; abertoInicial?: boolean; ocultarBusca?: boolean;
}) {
  const [aberto, setAberto] = useState(abertoInicial);
  const set = (p: Partial<Filtros>) => onChange({ ...valor, ...p });
  const n = Object.entries(valor).filter(([k, v]) => k !== "busca" && k !== "etiquetas_modo" && (Array.isArray(v) ? v.length : !!v)).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {!ocultarBusca && (
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Pesquisar por nome, telefone, cidade, bairro ou etiqueta</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <input className={cn(inputCls, "pl-11")} placeholder="Nome, telefone, cidade, bairro ou etiqueta" value={valor.busca ?? ""} onChange={(e) => set({ busca: e.target.value })} />
          </label>
        )}
        <Btn v={n ? "soft" : "outline"} onClick={() => setAberto(!aberto)} aria-expanded={aberto}><Filter className="h-4 w-4" /> Filtros{n ? ` (${n})` : ""}</Btn>
        {filtrosAtivos(valor) && <Btn v="ghost" onClick={() => onChange({})}><X className="h-4 w-4" /> Limpar</Btn>}
      </div>
      {aberto && (
        <div className="grid gap-4 rounded-2xl border border-border bg-muted/40 p-4 md:grid-cols-2">
          <MultiEscolha id="f-cid" rotulo="Cidades" opcoes={opcoes?.cidades ?? []} valor={valor.cidades ?? []} onChange={(v) => set({ cidades: v })} />
          <MultiEscolha id="f-bai" rotulo="Bairros" opcoes={opcoes?.bairros ?? []} valor={valor.bairros ?? []} onChange={(v) => set({ bairros: v })} />
          <MultiEscolha id="f-cat" rotulo="Categorias" opcoes={opcoes?.categorias ?? []} valor={valor.categorias ?? []} onChange={(v) => set({ categorias: v })} />
          <div className="flex flex-col gap-2">
            <MultiEscolha id="f-eti" rotulo="Etiquetas" opcoes={opcoes?.etiquetas ?? []} valor={valor.etiquetas ?? []} onChange={(v) => set({ etiquetas: v })} />
            {(valor.etiquetas?.length ?? 0) > 1 && (
              <div className="flex gap-3 text-sm" role="radiogroup" aria-label="Combinação de etiquetas">
                <label className="flex items-center gap-1.5"><input type="radio" checked={valor.etiquetas_modo !== "todas"} onChange={() => set({ etiquetas_modo: "qualquer" })} /> Qualquer uma</label>
                <label className="flex items-center gap-1.5"><input type="radio" checked={valor.etiquetas_modo === "todas"} onChange={() => set({ etiquetas_modo: "todas" })} /> Todas</label>
              </div>
            )}
          </div>
          <MultiEscolha id="f-gru" rotulo="Grupos de disparo" opcoes={(opcoes?.grupos ?? []).map((g) => ({ v: g.id, l: g.nome, n: g.n }))} valor={valor.grupos ?? []} onChange={(v) => set({ grupos: v })} vazio="Nenhum grupo criado" />
          <MultiEscolha id="f-ori" rotulo="Origem do cadastro" opcoes={opcoes?.origens ?? []} valor={valor.origens ?? []} onChange={(v) => set({ origens: v })} />
          <MultiEscolha id="f-con" rotulo="Situação do consentimento" opcoes={(Object.keys(CONSENT) as Consent[]).map((k) => ({ v: k, l: CONSENT[k].l }))} valor={valor.consentimento ?? []} onChange={(v) => set({ consentimento: v as Consent[] })} />
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy">Cadastrado de<input type="date" className={inputCls} value={valor.criado_de ?? ""} onChange={(e) => set({ criado_de: e.target.value || undefined })} /></label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy">até<input type="date" className={inputCls} value={valor.criado_ate ?? ""} onChange={(e) => set({ criado_ate: e.target.value || undefined })} /></label>
          </div>
          <div className="flex flex-col gap-2 text-sm md:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!valor.somente_elegiveis} onChange={(e) => set({ somente_elegiveis: e.target.checked })} /> Somente quem autorizou receber mensagens</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!valor.sem_grupo} onChange={(e) => set({ sem_grupo: e.target.checked })} /> Somente contatos que não estão em nenhum grupo</label>
          </div>
        </div>
      )}
    </div>
  );
}

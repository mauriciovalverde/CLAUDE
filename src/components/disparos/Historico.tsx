import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, History, Pause, Pencil, Play, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Card, Carregando, Chip, Vazio, inputCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { fDataHora } from "@/lib/br";
import { STATUS_CAMPANHA, STATUS_DEST, db, exportarCSV, exportarExcel, fDataHoraFuso, fMoeda, pct, rpc, waApi, type Campanha, type Tabela } from "@/lib/disparos";
import { telefoneBonito } from "@/lib/disparos-import";
import { ERROS_CONHECIDOS } from "../../../supabase/functions/_shared/wa-core.ts";
import { Paginacao, useCentral } from "./ui";

export type Linha = {
  id: string; nome: string; status: Campanha["status"]; tipo: string; criada_em: string; agendada_para: string | null; iniciada_em: string | null; concluida_em: string | null;
  modelo: string | null; moeda: string; custo_estimado: number | null; custo_efetivo: number | null;
  solicitadas: number; bloqueadas: number; canceladas: number; pendentes: number; enviadas: number; entregues: number; lidas: number; respondidas: number; falhas: number;
};

export function Historico({ campanhaId }: { campanhaId?: string }) {
  const { ir } = useCentral();
  const [lista, setLista] = useState<Linha[] | null>(null);
  const [status, setStatus] = useState("");
  const [busca, setBusca] = useState("");
  useEffect(() => { if (!campanhaId) rpc<Linha[]>("wa_relatorio_campanhas", { _de: null, _ate: null }).then(setLista).catch((e) => toast.error(e.message)); }, [campanhaId]);
  if (campanhaId) return <Detalhe id={campanhaId} />;
  const vis = (lista ?? []).filter((l) => (!status || l.status === status) && (!busca || l.nome.toLowerCase().includes(busca.toLowerCase())));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input className={cn(inputCls, "min-w-0 flex-1")} placeholder="Procurar campanha" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Procurar campanha" />
        <select className={cn(inputCls, "w-auto")} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação">
          <option value="">Todas as situações</option>{Object.entries(STATUS_CAMPANHA).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}
        </select>
      </div>
      {!lista ? <Carregando /> : vis.length === 0 ? <Vazio icon={History} titulo="Nenhuma campanha" texto="As campanhas criadas aparecem aqui com o resultado de cada envio." /> : vis.map((l) => (
        <button key={l.id} onClick={() => (l.status === "rascunho" ? ir("nova", { campanha: l.id }) : ir("historico", { campanha: l.id }))} className="card-soft flex flex-col gap-2 p-4 text-left transition hover:border-primary">
          <div className="flex flex-wrap items-center gap-2"><b>{l.nome}</b><Chip tom={STATUS_CAMPANHA[l.status].tom}>{STATUS_CAMPANHA[l.status].l}</Chip>{l.modelo && <Chip tom="navy">{l.modelo}</Chip>}</div>
          <p className="text-xs text-muted-foreground">Criada em {fDataHora(l.criada_em)}{l.agendada_para ? ` · agendada para ${fDataHora(l.agendada_para)}` : ""}</p>
          {l.status !== "rascunho" && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span>{l.solicitadas} solicitadas</span><span>{l.enviadas} enviadas</span><span>{l.entregues} entregues</span><span>{l.lidas} lidas</span>
              <span>{l.respondidas} respostas</span>{l.falhas > 0 && <span className="text-emergency">{l.falhas} falhas</span>}{l.pendentes > 0 && <span className="text-warning">{l.pendentes} na fila</span>}
            </div>
          )}
          {l.status === "rascunho" && <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><Pencil className="h-4 w-4" /> Continuar editando</span>}
        </button>
      ))}
    </div>
  );
}

const POR_PAGINA = 50;
function Detalhe({ id }: { id: string }) {
  const { nivel, ir } = useCentral();
  const [k, setK] = useState<Campanha | null>(null);
  const [r, setR] = useState<Linha | null>(null);
  const [dest, setDest] = useState<{ linhas: any[]; total: number }>({ linhas: [], total: 0 });
  const [filtro, setFiltro] = useState("");
  const [pagina, setPagina] = useState(0);
  const [erros, setErros] = useState<{ codigo: number; titulo: string; n: number }[]>([]);
  const [aud, setAud] = useState<any[]>([]);
  const [v, setV] = useState(0);
  const recarregar = () => setV((x) => x + 1);

  useEffect(() => {
    db.from("wa_campanhas").select("*").eq("id", id).single().then(({ data }: any) => setK(data));
    rpc<Linha[]>("wa_relatorio_campanhas", { _de: null, _ate: null }).then((l) => setR(l.find((x) => x.id === id) ?? null));
    db.from("wa_destinatarios").select("erro_codigo,erro_titulo").eq("campanha_id", id).not("erro_codigo", "is", null).limit(5000).then(({ data }: any) => {
      const m = new Map<number, { codigo: number; titulo: string; n: number }>();
      (data ?? []).forEach((d: any) => { const x = m.get(d.erro_codigo) ?? { codigo: d.erro_codigo, titulo: d.erro_titulo, n: 0 }; x.n++; m.set(d.erro_codigo, x); });
      setErros([...m.values()].sort((a, b) => b.n - a.n));
    });
    db.from("wa_auditoria").select("*").eq("entidade_id", id).order("created_at", { ascending: false }).then(({ data }: any) => setAud(data ?? []));
  }, [id, v]);
  useEffect(() => {
    let q = db.from("wa_destinatarios").select("*", { count: "exact" }).eq("campanha_id", id).order("nome").range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1);
    if (filtro) q = q.eq("status", filtro);
    q.then(({ data, count }: any) => setDest({ linhas: data ?? [], total: count ?? 0 }));
  }, [id, filtro, pagina, v]);
  // acompanha ao vivo enquanto envia
  useEffect(() => {
    if (!k || !["na_fila", "enviando"].includes(k.status)) return;
    const t = setInterval(recarregar, 15000);
    return () => clearInterval(t);
  }, [k?.status]);

  async function exec(fn: string, args: Record<string, unknown>, ok: string, pergunta?: string) {
    if (pergunta && !confirm(pergunta)) return;
    try { const n = await rpc(fn, args); toast.success(typeof n === "number" ? `${ok}: ${n}` : ok); recarregar(); } catch (e) { toast.error((e as Error).message); }
  }
  async function exportar(tipo: "csv" | "xlsx") {
    const todas: any[] = [];
    for (let p = 0; ; p++) {
      const { data } = await db.from("wa_destinatarios").select("*").eq("campanha_id", id).order("nome").range(p * 1000, p * 1000 + 999);
      todas.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    const f = (x: string | null) => (x ? fDataHora(x) : "");
    const t: Tabela = [["Nome", "Telefone", "Situação", "Motivo / erro", "Código do erro", "Enviada", "Entregue", "Lida", "Respondeu", "Tentativas", "Custo", "Categoria de cobrança", "ID da mensagem"],
      ...todas.map((d) => [d.nome, d.telefone, STATUS_DEST[d.status]?.l ?? d.status, d.motivo, d.erro_codigo, f(d.enviado_em), f(d.entregue_em), f(d.lido_em), f(d.respondido_em), d.tentativas, d.custo, d.categoria_cobranca, d.wamid])];
    const nome = `campanha-${(k?.nome ?? "whatsapp").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    tipo === "csv" ? exportarCSV(nome, t) : await exportarExcel(nome, t);
  }

  if (!k || !r) return <Carregando />;
  const funil: [string, number, string][] = [["Solicitadas", r.solicitadas, "bg-navy"], ["Enviadas", r.enviadas, "bg-primary"], ["Entregues", r.entregues, "bg-[#00C5F2]"], ["Lidas", r.lidas, "bg-success"], ["Responderam", r.respondidas, "bg-coral"], ["Falhas", r.falhas, "bg-emergency"]];
  return (
    <div className="flex flex-col gap-4">
      <Btn v="ghost" className="self-start" onClick={() => ir("historico")}>← Todas as campanhas</Btn>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-xl font-bold">{k.nome}</h2><Chip tom={STATUS_CAMPANHA[k.status].tom}>{STATUS_CAMPANHA[k.status].l}</Chip></div>
        <p className="text-sm text-muted-foreground">
          Criada em {fDataHora(k.created_at)}{k.confirmada_em ? ` · confirmada em ${fDataHora(k.confirmada_em)}` : ""}{k.agendada_para ? ` · agendada para ${fDataHoraFuso(k.agendada_para, k.fuso)} (${k.fuso})` : ""}
          {k.iniciada_em ? ` · início ${fDataHora(k.iniciada_em)}` : ""}{k.concluida_em ? ` · fim ${fDataHora(k.concluida_em)}` : ""}
        </p>
        <p className="text-sm">{r.modelo ? `Modelo: ${r.modelo}` : "Texto livre"} · {k.total_destinatarios} autorizado(s) · {k.total_bloqueados} bloqueado(s) · custo estimado {fMoeda(k.custo_estimado, k.moeda)} · custo apurado {fMoeda(r.custo_efetivo, k.moeda)}</p>
        <div className="flex flex-wrap gap-1.5">
          {nivel >= 3 && ["na_fila", "enviando"].includes(k.status) && <Btn v="soft" className="min-h-10 px-3 text-sm" onClick={async () => { const x = await waApi("processar"); x.erro ? toast.error(x.erro) : toast.message(x.processado ? `Enviadas agora: ${x.enviados}` : x.motivo); recarregar(); }}><RefreshCw className="h-4 w-4" /> Processar fila agora</Btn>}
          {nivel >= 3 && ["na_fila", "enviando", "agendada"].includes(k.status) && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => exec("wa_pausar_campanha", { _id: id, _pausar: true }, "Campanha pausada")}><Pause className="h-4 w-4" /> Pausar</Btn>}
          {nivel >= 3 && k.status === "pausada" && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => exec("wa_pausar_campanha", { _id: id, _pausar: false }, "Campanha retomada")}><Play className="h-4 w-4" /> Retomar</Btn>}
          {nivel >= 3 && ["concluida", "enviando", "pausada"].includes(k.status) && r.falhas > 0 && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => exec("wa_reenviar_falhas", { _id: id }, "Falhas temporárias devolvidas para a fila", "Reenviar só as falhas temporárias (instabilidade ou limite da Meta)? Falhas definitivas, descadastros e envios incertos não são repetidos.")}><RotateCcw className="h-4 w-4" /> Reenviar falhas temporárias</Btn>}
          {nivel >= 3 && ["agendada", "na_fila", "enviando", "pausada"].includes(k.status) && <Btn v="ghost" className="min-h-10 px-3 text-sm text-emergency" onClick={() => exec("wa_cancelar_campanha", { _id: id }, "Campanha cancelada", "Cancelar a campanha? Quem ainda não recebeu não receberá.")}><XCircle className="h-4 w-4" /> Cancelar</Btn>}
          <Btn v="outline" className="min-h-10 px-3 text-sm" onClick={() => exportar("xlsx")}><FileSpreadsheet className="h-4 w-4" /> Excel</Btn>
          <Btn v="outline" className="min-h-10 px-3 text-sm" onClick={() => exportar("csv")}><Download className="h-4 w-4" /> CSV</Btn>
        </div>
      </Card>

      <Card className="flex flex-col gap-2">
        <h3 className="font-display font-bold">Resultado</h3>
        {funil.map(([l, n, cor]) => (
          <div key={l} className="grid grid-cols-[110px_1fr_90px] items-center gap-2 text-sm">
            <span>{l}</span>
            <div className="h-4 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", cor)} style={{ width: `${r.solicitadas ? Math.min(100, (n / r.solicitadas) * 100) : 0}%` }} /></div>
            <span className="text-right font-semibold">{n} <span className="text-xs font-normal text-muted-foreground">{pct(n, r.solicitadas)}</span></span>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">Entregas e leituras dependem do retorno do WhatsApp (webhook); quem desativou a confirmação de leitura não aparece como “lida”. Custo apurado = categoria de cobrança informada pela Meta × tabela de preços das Configurações.</p>
      </Card>

      {erros.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h3 className="font-display font-bold">Motivos das falhas</h3>
          {erros.map((e) => <p key={e.codigo} className="text-sm"><b>{e.n}×</b> {ERROS_CONHECIDOS[e.codigo] ?? e.titulo} <span className="text-xs text-muted-foreground">(código {e.codigo})</span></p>)}
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-bold">Destinatários ({dest.total})</h3><span className="flex-1" />
          <select className={cn(inputCls, "min-h-10 w-auto")} value={filtro} onChange={(e) => { setFiltro(e.target.value); setPagina(0); }} aria-label="Filtrar por situação">
            <option value="">Todas as situações</option>{Object.entries(STATUS_DEST).map(([k2, v2]) => <option key={k2} value={k2}>{v2.l}</option>)}
          </select>
        </div>
        <ul className="flex flex-col divide-y divide-border">
          {dest.linhas.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1"><b>{d.nome}</b> <span className="text-muted-foreground">{telefoneBonito(d.telefone)}</span>{d.motivo && <span className="block text-xs text-muted-foreground">{d.motivo}</span>}</span>
              <Chip tom={STATUS_DEST[d.status]?.tom ?? "navy"}>{STATUS_DEST[d.status]?.l ?? d.status}</Chip>
              <span className="w-full text-xs text-muted-foreground sm:w-auto">{d.lido_em ? `lida ${fDataHora(d.lido_em)}` : d.entregue_em ? `entregue ${fDataHora(d.entregue_em)}` : d.enviado_em ? `enviada ${fDataHora(d.enviado_em)}` : ""}</span>
            </li>
          ))}
        </ul>
        <Paginacao pagina={pagina} total={dest.total} porPagina={POR_PAGINA} onChange={setPagina} />
      </Card>

      {aud.length > 0 && (
        <details className="card-soft p-4 text-sm"><summary className="cursor-pointer font-semibold">Registro de auditoria ({aud.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">{aud.map((a) => <li key={a.id}>{fDataHora(a.created_at)} · {a.acao.replace(/_/g, " ")}{a.detalhes ? ` · ${JSON.stringify(a.detalhes)}` : ""}</li>)}</ul>
        </details>
      )}
      {k.status === "enviando" && <Aviso>A tela atualiza sozinha a cada 15 segundos enquanto a campanha estiver sendo enviada.</Aviso>}
    </div>
  );
}

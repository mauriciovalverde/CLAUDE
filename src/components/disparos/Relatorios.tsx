import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Btn, Card, Carregando, Chip, inputCls } from "@/components/app/kit";
import { fDataHora } from "@/lib/br";
import { STATUS_CAMPANHA, db, exportarCSV, exportarExcel, fMoeda, pct, rpc, type Tabela } from "@/lib/disparos";
import type { Linha } from "./Historico";
import { useCentral } from "./ui";

const hojeMenos = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

export function Relatorios() {
  const { moeda, ir } = useCentral();
  const [de, setDe] = useState(hojeMenos(90));
  const [ate, setAte] = useState(hojeMenos(0));
  const [lista, setLista] = useState<Linha[] | null>(null);
  useEffect(() => { setLista(null); rpc<Linha[]>("wa_relatorio_campanhas", { _de: de || null, _ate: ate || null }).then(setLista).catch((e) => toast.error(e.message)); }, [de, ate]);

  const enviadas = (lista ?? []).filter((l) => l.status !== "rascunho");
  const soma = (k: keyof Linha) => enviadas.reduce((s, l) => s + Number(l[k] ?? 0), 0);
  const tot = { solicitadas: soma("solicitadas"), enviadas: soma("enviadas"), entregues: soma("entregues"), lidas: soma("lidas"), respondidas: soma("respondidas"), falhas: soma("falhas"), bloqueadas: soma("bloqueadas"), estimado: soma("custo_estimado"), efetivo: soma("custo_efetivo") };

  const tabela = (): Tabela => [
    ["Campanha", "Situação", "Criada em", "Agendada para", "Concluída em", "Modelo", "Solicitadas", "Bloqueadas", "Enviadas", "Entregues", "Lidas", "Respostas", "Falhas", "Taxa de entrega", "Taxa de leitura", `Custo estimado (${moeda})`, `Custo apurado (${moeda})`],
    ...enviadas.map((l) => [l.nome, STATUS_CAMPANHA[l.status].l, fDataHora(l.criada_em), l.agendada_para ? fDataHora(l.agendada_para) : "", l.concluida_em ? fDataHora(l.concluida_em) : "", l.modelo ?? "Texto livre",
      l.solicitadas, l.bloqueadas, l.enviadas, l.entregues, l.lidas, l.respondidas, l.falhas, pct(l.entregues, l.enviadas), pct(l.lidas, l.entregues), l.custo_estimado ?? 0, l.custo_efetivo ?? 0]),
  ];
  async function descadastros(tipo: "csv" | "xlsx") {
    const { data } = await db.from("wa_consentimentos").select("created_at,situacao,origem,canal,contato:wa_contatos(nome,telefone,cidade)").eq("situacao", "revogado").gte("created_at", de).lte("created_at", ate + "T23:59:59").order("created_at", { ascending: false }).limit(10000);
    const t: Tabela = [["Data", "Nome", "Telefone", "Cidade", "Como saiu", "Canal"], ...(data ?? []).map((r: any) => [fDataHora(r.created_at), r.contato?.nome, r.contato?.telefone, r.contato?.cidade, r.origem, r.canal])];
    tipo === "csv" ? exportarCSV("descadastros", t) : await exportarExcel("descadastros", t);
  }
  async function auditoria(tipo: "csv" | "xlsx") {
    const { data } = await db.from("wa_auditoria").select("*").gte("created_at", de).lte("created_at", ate + "T23:59:59").order("created_at", { ascending: false }).limit(10000);
    const { data: p } = await db.from("perfis").select("id,nome_chamada,email");
    const nome = (u: string) => (p ?? []).find((x: any) => x.id === u)?.nome_chamada ?? (p ?? []).find((x: any) => x.id === u)?.email ?? u ?? "Sistema";
    const t: Tabela = [["Data", "Pessoa", "Ação", "Item", "Detalhes"], ...(data ?? []).map((a: any) => [fDataHora(a.created_at), nome(a.usuario_id), a.acao, `${a.entidade ?? ""} ${a.entidade_id ?? ""}`.trim(), a.detalhes ? JSON.stringify(a.detalhes) : ""])];
    tipo === "csv" ? exportarCSV("auditoria-disparos", t) : await exportarExcel("auditoria-disparos", t);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-sm font-semibold text-navy">De<input type="date" className={inputCls} value={de} onChange={(e) => setDe(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-navy">Até<input type="date" className={inputCls} value={ate} onChange={(e) => setAte(e.target.value)} /></label>
        <span className="flex-1" />
        <Btn v="outline" onClick={() => exportarExcel("relatorio-campanhas", tabela())}><FileSpreadsheet className="h-4 w-4" /> Excel</Btn>
        <Btn v="outline" onClick={() => exportarCSV("relatorio-campanhas", tabela())}><Download className="h-4 w-4" /> CSV</Btn>
      </Card>
      {!lista ? <Carregando /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([["Solicitadas", tot.solicitadas], ["Entregues", `${tot.entregues} (${pct(tot.entregues, tot.enviadas)})`], ["Lidas", `${tot.lidas} (${pct(tot.lidas, tot.entregues)})`], ["Respostas", tot.respondidas], ["Falhas", tot.falhas], ["Bloqueadas (sem autorização)", tot.bloqueadas], ["Custo estimado", fMoeda(tot.estimado, moeda)], ["Custo apurado", fMoeda(tot.efetivo, moeda)]] as [string, string | number][]).map(([l, v]) => (
              <Card key={l} className="p-4"><b className="font-display text-xl">{v}</b><div className="text-sm text-muted-foreground">{l}</div></Card>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Campanha</th><th className="p-3">Situação</th><th className="p-3 text-right">Solicit.</th><th className="p-3 text-right">Entregues</th><th className="p-3 text-right">Lidas</th><th className="p-3 text-right">Respostas</th><th className="p-3 text-right">Falhas</th><th className="p-3 text-right">Custo</th></tr></thead>
              <tbody>
                {enviadas.map((l) => (
                  <tr key={l.id} className="cursor-pointer border-t border-border hover:bg-muted/40" onClick={() => ir("historico", { campanha: l.id })}>
                    <td className="p-3"><b>{l.nome}</b><div className="text-xs text-muted-foreground">{fDataHora(l.criada_em)}</div></td>
                    <td className="p-3"><Chip tom={STATUS_CAMPANHA[l.status].tom}>{STATUS_CAMPANHA[l.status].l}</Chip></td>
                    <td className="p-3 text-right">{l.solicitadas}</td><td className="p-3 text-right">{l.entregues} <span className="text-xs text-muted-foreground">{pct(l.entregues, l.enviadas)}</span></td>
                    <td className="p-3 text-right">{l.lidas}</td><td className="p-3 text-right">{l.respondidas}</td><td className="p-3 text-right">{l.falhas}</td>
                    <td className="p-3 text-right">{fMoeda(l.custo_efetivo ?? l.custo_estimado, l.moeda)}</td>
                  </tr>
                ))}
                {enviadas.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Nenhuma campanha no período.</td></tr>}
              </tbody>
            </table>
          </div>
          <Card className="flex flex-wrap items-center gap-2 p-4">
            <b className="flex-1">Outros relatórios do período</b>
            <Btn v="soft" className="min-h-10" onClick={() => descadastros("xlsx")}>Descadastros (Excel)</Btn>
            <Btn v="soft" className="min-h-10" onClick={() => descadastros("csv")}>Descadastros (CSV)</Btn>
            <Btn v="soft" className="min-h-10" onClick={() => auditoria("xlsx")}>Auditoria (Excel)</Btn>
            <Btn v="soft" className="min-h-10" onClick={() => auditoria("csv")}>Auditoria (CSV)</Btn>
          </Card>
          <p className="text-xs text-muted-foreground">“Custo apurado” usa a categoria de cobrança informada pelo WhatsApp em cada mensagem e a tabela de preços das Configurações; o valor oficial é o da fatura da Meta.</p>
        </>
      )}
    </div>
  );
}

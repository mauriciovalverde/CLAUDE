import { useEffect, useMemo, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Pause, Play, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Btn, Campo, Card, Carregando, Chip, Modal, Vazio, inputCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { FUSOS, STATUS_CAMPANHA, db, fDataHoraFuso, isoParaLocal, localParaISO, rpc, type Campanha } from "@/lib/disparos";
import { useCentral } from "./ui";

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const diaNoFuso = (iso: string, fuso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** Calendário das campanhas futuras: cancelar, reagendar, pausar. */
export function Agendadas() {
  const { nivel, fuso, ir } = useCentral();
  const [lista, setLista] = useState<Campanha[] | null>(null);
  const [mes, setMes] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [dia, setDia] = useState<string | null>(null);
  const [reagendar, setReagendar] = useState<Campanha | null>(null);
  const carregar = () => db.from("wa_campanhas").select("*").in("status", ["agendada", "na_fila", "enviando", "pausada"]).order("agendada_para", { ascending: true, nullsFirst: true }).then(({ data }: any) => setLista(data ?? []));
  useEffect(() => { carregar(); }, []);

  const porDia = useMemo(() => {
    const m: Record<string, Campanha[]> = {};
    (lista ?? []).forEach((k) => { if (k.agendada_para) (m[diaNoFuso(k.agendada_para, k.fuso)] ??= []).push(k); });
    return m;
  }, [lista]);
  const celulas = useMemo(() => {
    const ini = new Date(mes); ini.setDate(1 - ini.getDay());
    return Array.from({ length: 42 }, (_v, i) => { const d = new Date(ini); d.setDate(ini.getDate() + i); return d; });
  }, [mes]);
  const chave = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = chave(new Date());

  async function cancelar(k: Campanha) {
    if (!confirm(`Cancelar "${k.nome}"? Quem ainda não recebeu não receberá.`)) return;
    try { await rpc("wa_cancelar_campanha", { _id: k.id }); toast.success("Campanha cancelada."); carregar(); } catch (e) { toast.error((e as Error).message); }
  }
  async function pausar(k: Campanha, p: boolean) {
    try { await rpc("wa_pausar_campanha", { _id: k.id, _pausar: p }); toast.success(p ? "Campanha pausada." : "Campanha retomada."); carregar(); } catch (e) { toast.error((e as Error).message); }
  }
  const visiveis = (lista ?? []).filter((k) => !dia || (k.agendada_para && diaNoFuso(k.agendada_para, k.fuso) === dia));

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-3 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <button className="tap grid min-w-11 place-items-center rounded-full hover:bg-muted" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft className="h-5 w-5" /></button>
          <b className="font-display text-lg">{((t) => t.charAt(0).toUpperCase() + t.slice(1))(mes.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }))}</b>
          <button className="tap grid min-w-11 place-items-center rounded-full hover:bg-muted" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">{DIAS.map((d) => <span key={d}>{d}</span>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {celulas.map((d) => {
            const c = chave(d), ks = porDia[c] ?? [];
            return (
              <button key={c} onClick={() => setDia(dia === c ? null : c)} aria-pressed={dia === c} aria-label={`${d.toLocaleDateString("pt-BR")}${ks.length ? `, ${ks.length} campanha(s)` : ""}`}
                className={cn("flex min-h-12 flex-col items-center justify-start rounded-xl p-1 text-sm sm:min-h-20", d.getMonth() !== mes.getMonth() && "opacity-40", dia === c ? "bg-primary text-white" : c === hoje ? "bg-primary-soft" : "hover:bg-muted")}>
                <span className="font-semibold">{d.getDate()}</span>
                {ks.length > 0 && <span className={cn("mt-0.5 rounded-full px-1.5 text-[10px] font-bold sm:hidden", dia === c ? "bg-white text-primary" : "bg-primary text-white")}>{ks.length}</span>}
                <span className="hidden w-full flex-col gap-0.5 sm:flex">{ks.slice(0, 2).map((k) => <span key={k.id} className={cn("truncate rounded px-1 text-left text-[10px] font-semibold", dia === c ? "bg-white/20" : "bg-primary-soft text-primary")}>{k.nome}</span>)}{ks.length > 2 && <span className="text-[10px]">+{ks.length - 2}</span>}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Horários no fuso de cada campanha (padrão: {fuso}).</p>
      </Card>

      <div className="flex items-center gap-2"><h3 className="font-display text-lg font-bold">{dia ? `Campanhas em ${new Date(dia + "T12:00").toLocaleDateString("pt-BR")}` : "Próximas e em andamento"}</h3>{dia && <Btn v="ghost" className="min-h-9" onClick={() => setDia(null)}>Ver todas</Btn>}</div>
      {!lista ? <Carregando /> : visiveis.length === 0 ? <Vazio icon={CalendarClock} titulo="Nada programado" texto="Campanhas agendadas aparecem aqui e no calendário." /> : visiveis.map((k) => (
        <Card key={k.id} className="flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center gap-2"><b>{k.nome}</b><Chip tom={STATUS_CAMPANHA[k.status].tom}>{STATUS_CAMPANHA[k.status].l}</Chip></div>
          <p className="text-sm text-muted-foreground">{k.agendada_para ? `${fDataHoraFuso(k.agendada_para, k.fuso)} (${k.fuso})` : "Envio imediato"} · {k.total_destinatarios} destinatário(s)</p>
          <div className="flex flex-wrap gap-1.5">
            <Btn v="soft" className="min-h-10 px-3 text-sm" onClick={() => ir("historico", { campanha: k.id })}>Acompanhar</Btn>
            {nivel >= 3 && <>
              {(k.status === "agendada" || k.status === "pausada" || (k.status === "na_fila" && !k.iniciada_em)) && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => setReagendar(k)}><CalendarClock className="h-4 w-4" /> Reagendar</Btn>}
              {k.status === "pausada" ? <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => pausar(k, false)}><Play className="h-4 w-4" /> Retomar</Btn>
                : <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => pausar(k, true)}><Pause className="h-4 w-4" /> Pausar</Btn>}
              <Btn v="ghost" className="min-h-10 px-3 text-sm text-emergency" onClick={() => cancelar(k)}><XCircle className="h-4 w-4" /> Cancelar</Btn>
            </>}
          </div>
        </Card>
      ))}
      {reagendar && <Reagendar k={reagendar} onFechar={() => setReagendar(null)} onFeito={() => { setReagendar(null); carregar(); }} />}
    </div>
  );
}

export function Reagendar({ k, onFechar, onFeito }: { k: Campanha; onFechar: () => void; onFeito: () => void }) {
  const [fuso, setFuso] = useState(k.fuso);
  const [valor, setValor] = useState(k.agendada_para ? isoParaLocal(k.agendada_para, k.fuso) : "");
  async function salvar() {
    if (!valor) return toast.error("Escolha data e hora.");
    try { await rpc("wa_reagendar_campanha", { _id: k.id, _quando: localParaISO(valor, fuso) }); toast.success("Campanha reagendada."); onFeito(); }
    catch (e) { toast.error((e as Error).message); }
  }
  return (
    <Modal titulo={`Reagendar: ${k.nome}`} onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <Campo id="r-d" label="Nova data e hora" obrigatorio><input id="r-d" type="datetime-local" className={inputCls} value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo id="r-f" label="Fuso horário" obrigatorio><select id="r-f" className={inputCls} value={fuso} onChange={(e) => setFuso(e.target.value)}>{FUSOS.map((f) => <option key={f}>{f}</option>)}</select></Campo>
        <div className="flex gap-2"><Btn onClick={salvar}>Salvar</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn></div>
      </div>
    </Modal>
  );
}

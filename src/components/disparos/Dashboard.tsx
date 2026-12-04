import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CalendarClock, CheckCheck, Eye, FolderKanban, Megaphone, MessageCircleReply, Send, ShieldCheck, UserMinus, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Btn, Card, Carregando, Chip } from "@/components/app/kit";
import { fDataHora } from "@/lib/br";
import { STATUS_CAMPANHA, fMoeda, pct, rpc } from "@/lib/disparos";
import type { Linha } from "./Historico";
import { Kpi, useCentral } from "./ui";

type Stats = {
  contatos: number; autorizados: number; pendentes: number; descadastrados: number; negados: number; grupos: number; modelos_aprovados: number;
  campanhas: Record<string, number> | null; descadastros_30d: number; conectado: boolean;
  mensagens: { solicitadas: number; enviadas: number; entregues: number; lidas: number; respondidas: number; falhas: number; bloqueadas: number; custo: number };
  por_dia: { dia: string; enviadas: number; entregues: number; lidas: number; falhas: number }[];
};

export function Dashboard() {
  const { ir, moeda, nivel } = useCentral();
  const [s, setS] = useState<Stats | null>(null);
  const [ult, setUlt] = useState<Linha[]>([]);
  useEffect(() => {
    rpc<Stats>("wa_stats_central").then(setS).catch((e) => toast.error(e.message));
    rpc<Linha[]>("wa_relatorio_campanhas", { _de: null, _ate: null }).then((l) => setUlt(l.slice(0, 6))).catch(() => {});
  }, []);
  if (!s) return <Carregando />;
  const c = s.campanhas ?? {};
  const m = s.mensagens;
  return (
    <div className="flex flex-col gap-5">
      {nivel >= 2 && (
        <button onClick={() => ir("nova")} className="flex items-center gap-4 rounded-3xl bg-gradient-to-r from-navy to-primary p-5 text-left text-white shadow-float">
          <Megaphone className="h-10 w-10 shrink-0" />
          <span className="flex-1"><b className="block font-display text-2xl">NOVA CAMPANHA</b><span className="text-sm text-white/85">Escolha grupos ou filtros, a mensagem e quando enviar.</span></span>
        </button>
      )}
      <section aria-label="Contatos e listas" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Users} valor={s.contatos} rotulo="Contatos cadastrados" sub={`${s.autorizados} autorizados · ${s.pendentes} sem consentimento`} />
        <Kpi icon={FolderKanban} valor={s.grupos} rotulo="Grupos de disparo" tom="text-coral" />
        <Kpi icon={ShieldCheck} valor={s.autorizados} rotulo="Podem receber" tom="text-success" sub={pct(s.autorizados, s.contatos)} />
        <Kpi icon={UserMinus} valor={s.descadastrados} rotulo="Descadastrados" tom="text-emergency" sub={`${s.descadastros_30d} nos últimos 30 dias`} />
      </section>
      <section aria-label="Campanhas" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Megaphone} valor={Object.values(c).reduce((a, b) => a + b, 0)} rotulo="Campanhas criadas" sub={`${c.rascunho ?? 0} rascunho(s)`} />
        <Kpi icon={CalendarClock} valor={c.agendada ?? 0} rotulo="Agendadas" tom="text-primary" sub={`${(c.na_fila ?? 0) + (c.enviando ?? 0)} enviando agora`} />
        <Kpi icon={CheckCheck} valor={c.concluida ?? 0} rotulo="Concluídas" tom="text-success" />
        <Kpi icon={XCircle} valor={c.cancelada ?? 0} rotulo="Canceladas" tom="text-muted-foreground" />
      </section>
      <section aria-label="Mensagens" className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={Send} valor={m.enviadas} rotulo="Enviadas" sub={`${m.solicitadas} solicitadas`} />
        <Kpi icon={CheckCheck} valor={m.entregues} rotulo="Entregues" tom="text-primary" sub={pct(m.entregues, m.enviadas)} />
        <Kpi icon={Eye} valor={m.lidas} rotulo="Lidas" tom="text-success" sub={pct(m.lidas, m.entregues)} />
        <Kpi icon={MessageCircleReply} valor={m.respondidas} rotulo="Respondidas" tom="text-coral" />
        <Kpi icon={AlertTriangle} valor={m.falhas} rotulo="Falhas" tom="text-emergency" />
        <Kpi icon={ShieldCheck} valor={m.bloqueadas} rotulo="Bloqueadas sem autorização" tom="text-warning" sub={`custo apurado ${fMoeda(m.custo, moeda)}`} />
      </section>
      <Card>
        <h3 className="mb-2 font-display font-bold">Últimos 30 dias</h3>
        {s.por_dia.length ? (
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={s.por_dia.map((d) => ({ ...d, dia: new Date(d.dia + "T12:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="dia" fontSize={12} /><YAxis allowDecimals={false} fontSize={12} width={36} /><Tooltip /><Legend />
                <Line type="monotone" dataKey="enviadas" name="Enviadas" stroke="#0868D0" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="entregues" name="Entregues" stroke="#00C5F2" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="lidas" name="Lidas" stroke="#008A4C" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="falhas" name="Falhas" stroke="#D1252E" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="text-sm text-muted-foreground">Ainda não houve envios.</p>}
      </Card>
      <Card className="flex flex-col gap-2">
        <div className="flex items-center"><h3 className="flex-1 font-display font-bold">Histórico de campanhas</h3><Btn v="ghost" className="min-h-10" onClick={() => ir("historico")}>Ver tudo</Btn></div>
        {ult.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma campanha ainda.</p> : ult.map((l) => (
          <button key={l.id} onClick={() => ir(l.status === "rascunho" ? "nova" : "historico", { campanha: l.id })} className="flex flex-wrap items-center gap-2 rounded-xl p-2 text-left text-sm hover:bg-muted">
            <b className="min-w-0 flex-1">{l.nome}</b><Chip tom={STATUS_CAMPANHA[l.status].tom}>{STATUS_CAMPANHA[l.status].l}</Chip>
            <span className="w-full text-xs text-muted-foreground sm:w-auto">{fDataHora(l.criada_em)} · {l.enviadas}/{l.solicitadas} enviadas · {l.lidas} lidas</span>
          </button>
        ))}
      </Card>
    </div>
  );
}

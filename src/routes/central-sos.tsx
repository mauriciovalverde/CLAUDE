import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Activity, Eye, FileClock, Map as MapIcon, Phone, Radio, Settings, ShieldAlert, Siren, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app/AppShell";
import { Aviso, Btn, Campo, Card, Carregando, Chip, Modal, PageHeader, Vazio, inputCls, textareaCls } from "@/components/app/kit";
import { MapaRaio } from "@/components/sos/MapaRaio";
import { EmitirAlerta } from "@/components/sos/EmitirAlerta";
import { useAuth } from "@/lib/auth";
import { db, useQuery } from "@/lib/dados";
import { digits, fDataHora } from "@/lib/br";
import { cn } from "@/lib/utils";
import { PRIORIDADES, STATUS_ALERTA, STATUS_SOS, chamarPush, distanciaM, posicaoAtual, rpc, urlAnexo, type NivelSos } from "@/lib/sos";

export const Route = createFileRoute("/central-sos")({
  validateSearch: (s: Record<string, unknown>) => ({ aba: typeof s.aba === "string" ? s.aba : undefined, id: typeof s.id === "string" ? s.id : undefined }) as { aba?: string; id?: string },
  head: () => ({ meta: [{ title: "Central SOS · AMPARO" }] }),
  component: () => <AppShell><Central /></AppShell>,
});

const ABAS = [
  { k: "ocorrencias", l: "Ocorrências", I: Siren, super: false }, { k: "alertas", l: "Alertas emitidos", I: Radio, super: false },
  { k: "diagnostico", l: "Diagnóstico", I: Activity, super: false }, { k: "admins", l: "Administradores", I: Users, super: true },
  { k: "canais", l: "Canais e modo", I: Settings, super: true }, { k: "auditoria", l: "Auditoria", I: FileClock, super: true },
] as const;
const SN: Record<string, string> = { sim: "Sim", nao: "Não", nao_sei: "Não sei" };

function Central() {
  const { ready, user } = useAuth();
  const nav = useNavigate();
  const { aba = "ocorrencias", id } = Route.useSearch();
  const [nivel, setNivel] = useState<NivelSos | null>(null);
  useEffect(() => { if (ready && user) rpc<NivelSos>("sos_meu_nivel").then(setNivel).catch(() => setNivel("usuario")); }, [ready, user]);
  useEffect(() => { if (nivel === "usuario") { db.rpc("registrar_tentativa_negada", { _recurso: "central_sos" }).then(() => {}); } }, [nivel]);
  if (!nivel) return <Carregando />;
  if (nivel === "usuario") return <Vazio icon={ShieldAlert} titulo="Acesso restrito" texto="A Central SOS é só para administradores autorizados."><Btn v="ghost" onClick={() => nav({ to: "/inicio" })}>Voltar</Btn></Vazio>;
  const abas = ABAS.filter((a) => !a.super || nivel === "superadmin");
  const atual = abas.find((a) => a.k === aba)?.k ?? "ocorrencias";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Central" highlight="SOS" subtitle={nivel === "superadmin" ? "Superadministrador: ocorrências, alertas, administradores, canais e auditoria." : "Analise os pedidos de ajuda e emita alertas regionais."} />
      <nav aria-label="Seções da Central SOS" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {abas.map(({ k, l, I }) => <Link key={k} to="/central-sos" search={{ aba: k }} className={cn("tap inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold", atual === k ? "border-emergency bg-emergency text-white" : "border-border bg-card text-navy")}><I className="h-4 w-4" /> {l}</Link>)}
      </nav>
      {atual === "ocorrencias" && <Ocorrencias abrir={id} />}
      {atual === "alertas" && <Alertas />}
      {atual === "diagnostico" && <Diagnostico />}
      {atual === "admins" && <Administradores />}
      {atual === "canais" && <Canais />}
      {atual === "auditoria" && <Auditoria />}
    </div>
  );
}

// ======================================================================= Ocorrências
function Ocorrencias({ abrir }: { abrir?: string }) {
  const [filtro, setFiltro] = useState("abertas");
  const lista = useQuery<any[]>(() => rpc("sos_admin_listar", { _filtro: filtro }), [filtro]);
  const diag = useQuery<any>(() => rpc("sos_admin_diagnostico"), []);
  const [sel, setSel] = useState<string | null>(abrir ?? null);
  const [eu, setEu] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => { posicaoAtual(8000).then((p) => p && setEu(p)); }, []);
  // Tempo real: SOS novo chega com som na Central aberta.
  useEffect(() => {
    const ch = supabase.channel("central-sos").on("postgres_changes", { event: "*", schema: "public", table: "sos_incidents" }, (ev: any) => {
      lista.recarregar();
      if (ev.eventType === "INSERT") {
        toast.error(ev.new?.immediate_life_risk ? "Novo SOS com RISCO À VIDA" : "Novo SOS para verificar", { duration: 10000 });
        try { new Audio(`${import.meta.env.BASE_URL}sos_alert.wav`).play().catch(() => {}); navigator.vibrate?.([300, 100, 300]); } catch { /* sem áudio */ }
      }
    }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const comLocal = (lista.data ?? []).filter((o) => o.latitude != null);
  const pontos = useMemo(() => comLocal.map((o) => ({ id: o.id, lat: o.latitude, lng: o.longitude, cor: o.status === "PENDENTE_DE_VERIFICACAO" ? "#E92E35" : "#0868D0", titulo: `${o.codigo} · ${o.rotulo}` })), [lista.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const atual = (lista.data ?? []).find((o) => o.id === sel);
  return (
    <div className="flex flex-col gap-4">
      {diag.data?.modo === "teste" && <Aviso tom="amber"><b>Modo de teste ativo:</b> alertas regionais não disparam push real. O superadministrador muda em “Canais e modo”.</Aviso>}
      <div className="flex flex-wrap gap-2">{[["pendentes", "Pendentes"], ["abertas", "Abertas"], ["todas", "Todas"]].map(([k, l]) => (
        <button key={k} onClick={() => setFiltro(k)} className={cn("tap rounded-full border px-4 text-sm font-semibold", filtro === k ? "border-primary bg-primary-soft text-primary" : "border-border bg-card text-navy")}>{l}</button>))}</div>
      {comLocal.length > 0 && <MapaRaio centro={{ lat: comLocal[0].latitude, lng: comLocal[0].longitude }} pontos={pontos} altura="h-72" rotulo="Mapa das ocorrências" />}
      {lista.loading && <Carregando />}
      {!lista.loading && !(lista.data ?? []).length && <Vazio icon={Siren} titulo="Nenhuma ocorrência" texto="Quando alguém acionar o SOS, aparece aqui com aviso sonoro." />}
      <ul className="flex flex-col gap-2">{(lista.data ?? []).map((o) => {
        const [st, tom] = STATUS_SOS[o.status] ?? [o.status, "navy"]; const pr = PRIORIDADES.find((p) => p[0] === o.priority);
        const dist = eu && o.latitude != null ? distanciaM(eu.lat, eu.lng, o.latitude, o.longitude) : null;
        return (
          <li key={o.id}><button onClick={() => setSel(o.id)} className={cn("card-soft flex w-full flex-col gap-1 p-4 text-left transition hover:border-emergency", o.status === "PENDENTE_DE_VERIFICACAO" && "border-l-8 border-l-emergency")}>
            <span className="flex flex-wrap items-center gap-2"><b className="font-mono text-navy">{o.codigo}</b><Chip tom={tom}>{st}</Chip>{pr && <Chip tom={pr[2]}>Prioridade {pr[1]}</Chip>}
              {o.immediate_life_risk && <Chip tom="red">Risco à vida</Chip>}{o.mode === "teste" && <Chip>teste</Chip>}{o.alerta_status && <Chip tom="blue">Alerta: {STATUS_ALERTA[o.alerta_status]?.[0] ?? o.alerta_status}</Chip>}</span>
            <span className="font-semibold text-navy">{o.rotulo}</span>
            <span className="line-clamp-2 text-sm text-muted-foreground">{o.description || "Sem descrição"}</span>
            <span className="text-xs text-muted-foreground">{fDataHora(o.created_at)} · {o.approximate_address || (o.latitude != null ? "Localização por GPS" : "Sem localização")}{dist != null ? ` · ${(dist / 1000).toFixed(1)} km de você` : ""} · {o.anexos} anexo(s) · visto {o.visualizacoes}x</span>
          </button></li>);
      })}</ul>
      {atual && <Detalhe o={atual} eu={eu} canais={diag.data?.canais ?? {}} modo={diag.data?.modo ?? "teste"} onFechar={() => setSel(null)} onMudou={lista.recarregar} />}
    </div>
  );
}

function Detalhe({ o, eu, canais, modo, onFechar, onMudou }: { o: any; eu: { lat: number; lng: number } | null; canais: any; modo: string; onFechar: () => void; onMudou: () => void }) {
  const det = useQuery<any>(() => rpc("sos_admin_detalhe", { _incidente: o.id }), [o.id, o.status, o.priority]);
  const [acao, setAcao] = useState<string | null>(null);
  const [just, setJust] = useState(""); const [extra, setExtra] = useState<Record<string, string>>({ region_label: o.region_label ?? "", priority: o.priority, orgao: "" });
  const [denunciante, setDenunciante] = useState<{ nome: string; telefone: string | null } | null>(null);
  const [emitir, setEmitir] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => { (det.data?.anexos ?? []).forEach((a: any) => urlAnexo(a.path).then((u) => u && setUrls((x) => ({ ...x, [a.id]: u })))); }, [det.data?.anexos?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [st, tom] = STATUS_SOS[o.status] ?? [o.status, "navy"];
  const finalizada = ["REJEITADA", "ENCERRADA"].includes(o.status);
  async function executar() {
    try {
      await rpc("sos_admin_acao", { _incidente: o.id, _acao: acao, _justificativa: just, _extra: extra });
      toast.success("Ação registrada."); setAcao(null); setJust(""); onMudou(); det.recarregar();
    } catch (e) { toast.error((e as Error).message); }
  }
  async function verDenunciante() {
    const motivo = window.prompt("Motivo do acesso aos dados do denunciante (fica registrado na auditoria):");
    if (!motivo) return;
    try { setDenunciante(await rpc("sos_admin_denunciante", { _incidente: o.id, _motivo: motivo })); } catch (e) { toast.error((e as Error).message); }
  }
  const ACOES: [string, string, string][] = finalizada ? [] : [
    ...(o.status !== "CONFIRMADA" ? [["confirmar", "Confirmar ocorrência", "danger"] as [string, string, string]] : []),
    ["rejeitar", "Rejeitar", "outline"], ["solicitar_info", "Solicitar mais informações", "outline"], ["prioridade", "Alterar prioridade", "outline"],
    ["encaminhar", "Encaminhar às autoridades", "outline"], ["regiao", "Definir região do alerta", "outline"], ["encerrar", "Encerrar", "ghost"],
  ];
  return (
    <Modal titulo={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{o.codigo}</span><Chip tom={tom}>{st}</Chip></span>} onFechar={onFechar} largura="max-w-3xl">
      <div className="flex flex-col gap-4">
        <h2 className="font-display text-2xl font-extrabold text-navy">{o.rotulo}</h2>
        <div className="flex flex-wrap gap-2">{o.immediate_life_risk && <Chip tom="red">Risco imediato à vida</Chip>}<Chip>Armas: {SN[o.weapons_reported]}</Chip><Chip>Feridos: {SN[o.injured_people]}</Chip>{o.people_count != null && <Chip>~{o.people_count} pessoas</Chip>}</div>
        <p className="text-sm text-muted-foreground">{fDataHora(o.created_at)} · {o.location_source === "gps" ? `GPS (precisão ${Math.round(o.location_accuracy ?? 0)} m)` : o.location_source === "manual" ? "Localização informada manualmente" : "Sem localização"}
          {eu && o.latitude != null ? ` · ${(distanciaM(eu.lat, eu.lng, o.latitude, o.longitude) / 1000).toFixed(1)} km de você` : ""}</p>
        {o.latitude != null && <MapaRaio centro={{ lat: o.latitude, lng: o.longitude }} altura="h-56" rotulo="Localização aproximada da ocorrência" />}
        {o.approximate_address && <p><b>Referência:</b> {o.approximate_address}</p>}
        <p className="whitespace-pre-line rounded-2xl bg-muted p-3">{o.description || "Sem descrição."}{det.data?.notes ? `\n\nObservações: ${det.data.notes}` : ""}</p>
        {(det.data?.anexos ?? []).length > 0 && <div className="grid gap-2 sm:grid-cols-2">{det.data.anexos.map((a: any) => !urls[a.id] ? <div key={a.id} className="h-32 animate-pulse rounded-2xl bg-muted" /> :
          a.kind === "foto" ? <a key={a.id} href={urls[a.id]} target="_blank" rel="noopener"><img src={urls[a.id]} alt="Foto anexada" className="max-h-64 w-full rounded-2xl object-cover" /></a>
          : a.kind === "video" ? <video key={a.id} src={urls[a.id]} controls className="w-full rounded-2xl" /> : <audio key={a.id} src={urls[a.id]} controls className="w-full" />)}</div>}

        <Card className="flex flex-col gap-2 bg-muted">
          <b className="text-navy">Denunciante</b>
          {!det.data?.pode_ver_denunciante ? <p className="text-sm">Identidade protegida. Só administradores autorizados veem nome e telefone.</p>
            : denunciante ? <div className="flex flex-wrap items-center gap-2"><span>{denunciante.nome}</span>{denunciante.telefone && <>
                <span className="font-mono">{denunciante.telefone}</span>
                <a href={`tel:${digits(denunciante.telefone)}`} onClick={() => rpc("sos_admin_acao", { _incidente: o.id, _acao: "ligacao", _justificativa: "Ligação para o denunciante" }).catch(() => {})} className="tap inline-flex items-center gap-1 rounded-full bg-success px-4 font-bold text-white"><Phone className="h-4 w-4" /> Ligar para o denunciante</a></>}</div>
            : <Btn v="outline" onClick={verDenunciante}><Eye className="h-4 w-4" /> Ver dados do denunciante</Btn>}
          <p className="text-xs text-muted-foreground">Nunca divulgue nome, telefone ou localização exata do denunciante.</p>
        </Card>

        {o.status === "CONFIRMADA" && <Btn v="danger" className="min-h-14 text-lg" onClick={() => setEmitir(true)} disabled={!!o.alerta_status && !["CANCELADO", "EXPIRADO"].includes(o.alerta_status)}>
          <Radio className="h-5 w-5" /> {o.alerta_status && !["CANCELADO", "EXPIRADO"].includes(o.alerta_status) ? "Alerta regional já emitido" : "Emitir alerta regional"}</Btn>}

        {ACOES.length > 0 && <div className="flex flex-wrap gap-2">{ACOES.map(([k, l, v]) => <Btn key={k} v={v as any} className="min-h-10" onClick={() => setAcao(k)}>{l}</Btn>)}</div>}
        {acao && (
          <div className="flex flex-col gap-3 rounded-2xl border-2 border-primary p-4">
            <b className="text-navy">{ACOES.find((a) => a[0] === acao)?.[1]}</b>
            {(acao === "confirmar" || acao === "regiao") && <Campo id="rl" label="Região aproximada (aparece no alerta)" dica="Município ou comunidade — nunca endereço exato."><input id="rl" className={inputCls} value={extra.region_label} maxLength={120} onChange={(e) => setExtra({ ...extra, region_label: e.target.value })} /></Campo>}
            {acao === "prioridade" && <select className={inputCls} value={extra.priority} onChange={(e) => setExtra({ ...extra, priority: e.target.value })} aria-label="Prioridade">{PRIORIDADES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
            {acao === "encaminhar" && <Campo id="org" label="Autoridade / órgão" obrigatorio><input id="org" className={inputCls} value={extra.orgao} placeholder="Ex.: Polícia Militar 190, Delegacia, Defesa Civil" onChange={(e) => setExtra({ ...extra, orgao: e.target.value })} /></Campo>}
            <Campo id="j" label={acao === "solicitar_info" ? "O que você precisa saber (o denunciante verá)" : "Justificativa"} obrigatorio><textarea id="j" className={textareaCls} value={just} maxLength={1000} onChange={(e) => setJust(e.target.value)} /></Campo>
            <div className="flex gap-2"><Btn disabled={just.trim().length < 5} onClick={executar}>Registrar</Btn><Btn v="ghost" onClick={() => setAcao(null)}>Cancelar</Btn></div>
          </div>
        )}
        {det.data?.forwarded_to && <Aviso tom="blue">Encaminhada a: {det.data.forwarded_to}</Aviso>}
        <details className="rounded-2xl bg-muted p-3"><summary className="cursor-pointer font-semibold text-navy">Histórico ({(det.data?.historico ?? []).length})</summary>
          <ol className="mt-2 flex flex-col gap-1 text-sm">{(det.data?.historico ?? []).map((h: any, i: number) => <li key={i}><span className="text-xs text-muted-foreground">{fDataHora(h.em)} · {h.por}{h.publico ? "" : " · interno"}</span><br />{h.text}</li>)}</ol></details>
        <details className="rounded-2xl bg-muted p-3"><summary className="cursor-pointer font-semibold text-navy">Quem visualizou ({(det.data?.visualizacoes ?? []).length})</summary>
          <ul className="mt-2 text-sm">{(det.data?.visualizacoes ?? []).map((v: any, i: number) => <li key={i}>{v.por} · {fDataHora(v.em)}</li>)}</ul></details>
      </div>
      {emitir && <EmitirAlerta inc={o} canais={canais} modo={modo} onFechar={() => setEmitir(false)} onEmitido={() => { onMudou(); det.recarregar(); }} />}
    </Modal>
  );
}

// ======================================================================= Alertas emitidos
function Alertas() {
  const lista = useQuery<any[]>(() => rpc("sos_admin_alertas"), []);
  useEffect(() => {
    const ch = supabase.channel("central-entregas").on("postgres_changes", { event: "UPDATE", schema: "public", table: "alert_deliveries" }, () => lista.recarregar()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (lista.loading) return <Carregando />;
  if (!(lista.data ?? []).length) return <Vazio icon={Radio} titulo="Nenhum alerta emitido" />;
  return (
    <ul className="flex flex-col gap-3">{(lista.data ?? []).map((a) => {
      const r = a.resumo ?? {}; const [st, tom] = STATUS_ALERTA[a.status] ?? [a.status, "navy"];
      return (
        <li key={a.id}><Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2"><b className="flex-1 text-navy">{a.title} · {a.region_label}</b><Chip tom={tom}>{st}</Chip>{a.mode === "teste" && <Chip tom="amber">teste</Chip>}</div>
          <p className="text-xs text-muted-foreground">{fDataHora(a.sent_at ?? a.created_at)} · raio {(a.radius_meters / 1000).toLocaleString("pt-BR")} km · gravidade {a.severity} · estimativa {a.estimated_count ?? "–"}</p>
          <ul className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
            <Kpi n={r.usuarios} l="usuários" /><Kpi n={r.enviado} l="enviados" /><Kpi n={r.entregue} l="entregues" /><Kpi n={r.aberto} l="abertos" /><Kpi n={r.falhou} l="falharam" tom="red" /><Kpi n={r.sem_push} l="sem push" />
          </ul>
          <p className="text-xs text-muted-foreground">{r.seguros ?? 0} pessoa(s) marcaram “Estou seguro”.{r.teste_simulado ? ` ${r.teste_simulado} entrega(s) simulada(s) no modo teste.` : ""}{r.pendente ? ` ${r.pendente} pendente(s).` : ""}</p>
          {(r.erros ?? []).length > 0 && <Aviso tom="red">Erros: {(r.erros as string[]).join(" · ")}</Aviso>}
          {Object.values(a.channel_notes ?? {}).map((n: any) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
          {["ENVIANDO", "ENVIADO"].includes(a.status) && <div className="flex flex-wrap gap-2">
            {(r.pendente ?? 0) > 0 && <Btn v="soft" className="min-h-10" onClick={async () => { try { await chamarPush({ acao: "enviar_alerta", alert_id: a.id }); lista.recarregar(); } catch (e) { toast.error((e as Error).message); } }}>Reenviar pendentes</Btn>}
            <Btn v="outline" className="min-h-10" onClick={async () => {
              const m = window.prompt("Nova mensagem do alerta:", a.message); if (!m) return; const mot = window.prompt("Motivo da atualização:"); if (!mot) return;
              try { await rpc("sos_atualizar_alerta", { _alerta: a.id, _mensagem: m, _motivo: mot }); await chamarPush({ acao: "atualizar_alerta", alert_id: a.id }).catch(() => {}); toast.success("Alerta atualizado."); lista.recarregar(); } catch (e) { toast.error((e as Error).message); }
            }}>Atualizar alerta</Btn>
            <Btn v="danger" className="min-h-10" onClick={async () => {
              const mot = window.prompt("Motivo do cancelamento (obrigatório):"); if (!mot) return;
              try { await rpc("sos_cancelar_alerta", { _alerta: a.id, _motivo: mot }); await chamarPush({ acao: "cancelar_alerta", alert_id: a.id }).catch(() => {}); toast.success("Alerta cancelado."); lista.recarregar(); } catch (e) { toast.error((e as Error).message); }
            }}>Cancelar alerta</Btn>
          </div>}
          {a.cancellation_reason && <p className="text-sm">Cancelado: {a.cancellation_reason}</p>}
        </Card></li>);
    })}</ul>
  );
}
const Kpi = ({ n, l, tom }: { n?: number; l: string; tom?: string }) => <li className="rounded-2xl bg-muted p-2"><b className={cn("block font-display text-xl", tom === "red" && n ? "text-emergency" : "text-navy")}>{n ?? 0}</b><span className="text-[11px]">{l}</span></li>;

// ======================================================================= Diagnóstico
function Diagnostico() {
  const d = useQuery<any>(() => rpc("sos_admin_diagnostico"), []);
  if (d.loading || !d.data) return <Carregando />;
  const x = d.data;
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
        <Kpi n={x.alcancaveis} l="usuários alcançáveis agora (estimativa)" /><Kpi n={x.sem_permissao} l="sem permissão de notificação" tom="red" /><Kpi n={x.sem_localizacao_recente} l="sem localização recente" tom="red" />
        <Kpi n={x.tokens_invalidos} l="tokens inválidos" tom="red" /><Kpi n={x.falhas_7_dias} l="falhas de envio (7 dias)" tom="red" /><Kpi n={x.usuarios_com_aparelho} l="usuários com aparelho" />
      </ul>
      <p className="text-xs text-muted-foreground">Alcançável = push autorizado + localização autorizada das últimas horas + alertas ligados. Nem todos os celulares da região usam o app.</p>
      <Lista titulo="Usuários sem permissão de notificação" itens={x.lista_sem_permissao} f={(i) => `${i.codigo} · ${i.plataforma} · ${i.permissao} · visto ${fDataHora(i.visto)}`} />
      <Lista titulo="Tokens inválidos (removidos)" itens={x.lista_tokens_invalidos} f={(i) => `${i.codigo} · ${i.plataforma} · ${i.motivo} · ${fDataHora(i.em)}`} />
      <Lista titulo="Falhas no envio" itens={x.lista_falhas} f={(i) => `${fDataHora(i.em)} · ${i.erro}`} />
    </div>
  );
}
function Lista({ titulo, itens, f }: { titulo: string; itens: any[]; f: (i: any) => string }) {
  return <details className="card-soft p-4"><summary className="cursor-pointer font-semibold text-navy">{titulo} ({itens?.length ?? 0})</summary>
    <ul className="mt-2 flex flex-col gap-1 text-sm">{(itens ?? []).map((i, k) => <li key={k} className="font-mono text-xs">{f(i)}</li>)}</ul></details>;
}

// ======================================================================= Superadministrador
function Administradores() {
  const l = useQuery<any[]>(() => rpc("sos_super_operadores"), []);
  const [f, setF] = useState({ email: "", nivel: "admin", ver: false, ativo: true });
  const salvar = async (v = f) => { try { await rpc("sos_super_definir_operador", { _email: v.email, _nivel: v.nivel, _ver_denunciante: v.ver, _ativo: v.ativo }); toast.success("Salvo."); l.recarregar(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <b className="text-navy">Adicionar ou alterar administrador</b>
        <Campo id="em" label="E-mail da conta" obrigatorio><input id="em" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        <select className={inputCls} value={f.nivel} onChange={(e) => setF({ ...f, nivel: e.target.value })} aria-label="Nível"><option value="admin">Administrador</option><option value="superadmin">Superadministrador</option></select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.ver} onChange={(e) => setF({ ...f, ver: e.target.checked })} /> Pode ver dados do denunciante</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Ativo</label>
        <Btn onClick={() => salvar()} disabled={!f.email.includes("@")}>Salvar</Btn>
      </Card>
      <ul className="flex flex-col gap-2">{(l.data ?? []).map((o) => (
        <li key={o.user_id} className="card-soft flex flex-wrap items-center gap-2 p-3"><b className="flex-1 text-navy">{o.nome ?? o.email} <span className="text-xs font-normal text-muted-foreground">{o.email}</span></b>
          <Chip tom={o.nivel === "superadmin" ? "red" : "blue"}>{o.nivel}</Chip>{o.pode_ver_denunciante && <Chip>vê denunciante</Chip>}{!o.ativo && <Chip tom="navy">inativo</Chip>}
          <Btn v="ghost" className="min-h-10" onClick={() => salvar({ email: o.email, nivel: o.nivel, ver: o.pode_ver_denunciante, ativo: !o.ativo })}>{o.ativo ? "Desativar" : "Ativar"}</Btn></li>
      ))}</ul>
      <p className="text-xs text-muted-foreground">Quem tem o papel “admin” do AMPARO já é superadministrador da Central SOS.</p>
    </div>
  );
}

function Canais() {
  const c = useQuery<Record<string, any>>(async () => Object.fromEntries(((await db.from("sos_config").select("chave,valor")).data ?? []).map((x: any) => [x.chave, x.valor])), []);
  const set = async (chave: string, valor: unknown, confirmar?: string) => {
    if (confirmar && !window.confirm(confirmar)) return;
    try { await rpc("sos_super_config", { _chave: chave, _valor: valor }); toast.success("Configuração salva."); c.recarregar(); } catch (e) { toast.error((e as Error).message); }
  };
  if (!c.data) return <Carregando />;
  const v = c.data;
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <b className="text-navy">Modo</b>
        <div className="flex gap-2">
          <Btn v={v.modo === "teste" ? "primary" : "outline"} onClick={() => set("modo", "teste")}>Teste (demonstração, sem push real)</Btn>
          <Btn v={v.modo === "real" ? "danger" : "outline"} onClick={() => set("modo", "real", "Ativar o modo REAL? Alertas confirmados passarão a disparar push para os celulares.")}>Real</Btn>
        </div>
      </Card>
      <Card className="flex flex-col gap-3">
        <b className="text-navy">Canais</b>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={v.push_android?.habilitado !== false} onChange={(e) => set("push_android", { ...v.push_android, habilitado: e.target.checked })} /> Push Android (Firebase Cloud Messaging)</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={v.push_ios?.habilitado !== false} onChange={(e) => set("push_ios", { ...v.push_ios, habilitado: e.target.checked })} /> Push iPhone (APNs)</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!v.push_ios?.critical_alerts_autorizado} onChange={(e) => set("push_ios", { ...v.push_ios, critical_alerts_autorizado: e.target.checked }, e.target.checked ? "Só marque se a Apple aprovou o entitlement Critical Alerts para o app AMPARO. Confirmar?" : undefined)} /> A Apple autorizou Critical Alerts para este app</label>
        <p className="text-sm">SMS: <Chip>{v.sms?.habilitado ? "ativo" : "não configurado"}</Chip> · WhatsApp: <Chip>{v.whatsapp?.habilitado ? "ativo" : "não configurado"}</Chip></p>
        <Aviso tom="amber">Cell Broadcast: desativado. Exige integração institucional (Defesa Civil/Anatel/operadoras) e credenciais. Enquanto isso, o alerta vai somente aos usuários do aplicativo.</Aviso>
        <Campo id="h" label="Localização vale por (horas)"><input id="h" type="number" min={1} max={168} className={inputCls} defaultValue={Number(v.localizacao_max_horas ?? 24)} onBlur={(e) => set("localizacao_max_horas", Number(e.target.value))} /></Campo>
      </Card>
      <Card className="flex flex-col gap-2"><b className="text-navy">LGPD · retenção</b>
        <p className="text-sm">Rejeitadas: {v.retencao_dias?.rejeitadas} dias · Ocorrências: {v.retencao_dias?.ocorrencias} dias · Localizações: {v.retencao_dias?.localizacoes} dias · Entregas: {v.retencao_dias?.entregas} dias.</p>
        <Btn v="outline" onClick={async () => { try { const r = await rpc("sos_aplicar_retencao"); toast.success(`Retenção aplicada: ${JSON.stringify(r)}`); } catch (e) { toast.error((e as Error).message); } }}>Aplicar retenção agora</Btn></Card>
    </div>
  );
}

function Auditoria() {
  const [tipo, setTipo] = useState("");
  const l = useQuery<any[]>(async () => {
    let q = db.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200);
    if (tipo) q = q.eq("entity_type", tipo);
    return (await q).data ?? [];
  }, [tipo]);
  return (
    <div className="flex flex-col gap-3">
      <select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Filtrar por entidade">
        <option value="">Tudo</option><option value="sos_incidents">Ocorrências</option><option value="regional_alerts">Alertas</option><option value="sos_operadores">Administradores</option><option value="sos_config">Configurações</option></select>
      <ul className="flex flex-col gap-1">{(l.data ?? []).map((x) => (
        <li key={x.id} className="card-soft p-3 text-xs"><b className="text-navy">{x.action}</b> · {x.entity_type} {x.entity_id ? `· ${String(x.entity_id).slice(0, 8)}` : ""} · {fDataHora(x.created_at)} · ator {x.actor_id ? String(x.actor_id).slice(0, 8) : "sistema"}{x.ip_address ? ` · IP ${x.ip_address}` : ""}
          {(x.new_value || x.previous_value) && <details><summary className="cursor-pointer">valores</summary><pre className="whitespace-pre-wrap">{JSON.stringify({ antes: x.previous_value, depois: x.new_value }, null, 1)}</pre></details>}</li>
      ))}</ul>
      <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapIcon className="h-3 w-3" /> Os últimos 200 registros. Todas as ações administrativas e acessos ao denunciante ficam aqui.</p>
    </div>
  );
}

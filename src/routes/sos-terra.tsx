import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { BellRing, Camera, CheckCircle2, Mic, Phone, Send, Settings, Video, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/AppShell";
import { Aviso, Btn, Campo, Card, Chip, Modal, PageHeader, btn, inputCls, textareaCls } from "@/components/app/kit";
import { SosBotao } from "@/components/sos/SosBotao";
import { useAuth } from "@/lib/auth";
import { useQuery } from "@/lib/dados";
import { fDataHora } from "@/lib/br";
import { cn } from "@/lib/utils";
import {
  MSG_RECEBIDO, SIM_NAO_NS, STATUS_SOS, chamarPush, enviarAnexo, filaLer, filaSalvar, novaChave, posicaoAtual, reenviarFila, rpc, statusConexao, validarAnexo,
} from "@/lib/sos";

export const Route = createFileRoute("/sos-terra")({
  validateSearch: (s: Record<string, unknown>) => ({ acionar: s.acionar === "1" ? "1" : undefined }) as { acionar?: "1" },
  head: () => ({ meta: [{ title: "SOS – Invasão de terra · AMPARO" }] }),
  component: () => <AppShell><SosTerra /></AppShell>,
});

type Form = {
  description: string; people_count: string; weapons_reported: string; injured_people: string; immediate_life_risk: boolean | null;
  notes: string; manual: boolean; approximate_address: string; arquivos: File[];
};
const VAZIO: Form = { description: "", people_count: "", weapons_reported: "nao_sei", injured_people: "nao_sei", immediate_life_risk: null, notes: "", manual: false, approximate_address: "", arquivos: [] };

function SosTerra() {
  const { user, familia } = useAuth();
  const [etapa, setEtapa] = useState<"inicio" | "confirmar" | "enviado">("inicio");
  const [f, setF] = useState<Form>(VAZIO);
  const [gps, setGps] = useState<{ lat: number; lng: number; acc: number } | null | "buscando">(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const chave = useRef<string>("");
  const minhas = useQuery<any[]>(() => rpc("sos_minhas_ocorrencias"), [etapa]);
  const { acionar: veioAcionado } = Route.useSearch();
  useEffect(() => { if (veioAcionado) acionar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reenviarFila().then((n) => { if (n) { toast.success(`${n} pedido(s) guardado(s) sem internet foram enviados.`); minhas.recarregar(); } }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function acionar() {
    chave.current = novaChave();
    setF(VAZIO); setEtapa("confirmar"); setGps("buscando");
    setGps(await posicaoAtual());
  }

  async function enviar(risco: boolean | null) {
    if (enviando) return;   // toque duplo
    setEnviando(true);
    const p = gps && gps !== "buscando" ? gps : null;
    const cidade = [familia?.cidade, familia?.uf].filter(Boolean).join("/");
    const d = {
      idempotency_key: chave.current, type: "possivel_invasao_de_terra",
      description: f.description.trim(), latitude: f.manual ? null : p?.lat ?? null, longitude: f.manual ? null : p?.lng ?? null, location_accuracy: f.manual ? null : p?.acc ?? null,
      location_source: f.manual || !p ? "manual" : "gps",
      approximate_address: [f.approximate_address.trim(), !f.approximate_address.trim() && cidade ? `Cadastro: ${cidade}` : ""].filter(Boolean).join(" ") || null,
      people_count: f.people_count ? Number(f.people_count) : null, weapons_reported: f.weapons_reported, injured_people: f.injured_people,
      immediate_life_risk: (risco ?? f.immediate_life_risk) === true, notes: f.notes.trim(), connection_status: statusConexao(),
    };
    try {
      const r = await rpc<{ id: string }>("sos_criar_incidente", { _d: d });
      chamarPush({ acao: "novo_sos", incident_id: r.id }).catch(() => { /* o sino e a Central SOS já avisam os administradores */ });
      for (const [i, arq] of f.arquivos.entries()) {
        setProgresso(`Enviando arquivo ${i + 1} de ${f.arquivos.length}…`);
        try { await enviarAnexo(user!.id, r.id, arq, (pct) => setProgresso(`Enviando arquivo ${i + 1} de ${f.arquivos.length}: ${pct}%`)); }
        catch (e) { toast.error(`${arq.name}: ${(e as Error).message} O pedido de ajuda já foi enviado.`); }
      }
      setOffline(false); setEtapa("enviado");
    } catch (e) {
      const msg = (e as Error).message;
      if (/já enviou vários pedidos|Entre na sua conta/i.test(msg)) toast.error(msg);
      else {
        // Sem internet ou falha do servidor: o pedido fica guardado no aparelho e é reenviado (mesma chave = sem duplicar).
        filaSalvar([...filaLer().filter((x) => x.idempotency_key !== d.idempotency_key), d]);
        setOffline(true); setEtapa("enviado");
      }
    } finally { setEnviando(false); setProgresso(null); }
  }

  if (!user) return null;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="SOS" highlight="Invasão de terra" subtitle="Peça ajuda se você estiver em perigo por uma possível invasão de terra. A administração verifica e, se confirmar, avisa quem está perto." back={{ to: "/sos", label: "Emergências" }}
        right={<Link to="/alertas-config" className={cn(btn.base, btn.outline, "min-h-10")}><Settings className="h-4 w-4" /> Alertas</Link>} />

      {etapa === "enviado" ? (
        <Card className="flex flex-col items-center gap-4 border-emergency text-center">
          {offline ? <WifiOff className="h-12 w-12 text-warning" /> : <CheckCircle2 className="h-12 w-12 text-success" />}
          <p className="text-lg font-bold text-navy" role="status">{offline ? "Não conseguimos enviar agora. Guardamos seu pedido neste aparelho e vamos reenviar automaticamente." : MSG_RECEBIDO}</p>
          {offline && <p className="font-semibold">Se houver risco imediato à vida, ligue para o 190.</p>}
          <a href="tel:190" className={cn(btn.base, btn.danger, "text-lg")}><Phone className="h-5 w-5" /> Ligar para o 190</a>
          <Btn v="ghost" onClick={() => setEtapa("inicio")}>Voltar</Btn>
        </Card>
      ) : (
        <Card className="flex flex-col items-center gap-5 py-8">
          <SosBotao onAcionar={acionar} />
          <a href="tel:190" className={cn(btn.base, btn.outline)}><Phone className="h-4 w-4" /> Risco à vida agora? Ligue 190</a>
          <p className="max-w-md text-center text-xs text-muted-foreground">Seu nome, telefone e localização exata nunca aparecem para outros usuários. Só administradores autorizados veem esses dados, e cada acesso fica registrado.</p>
        </Card>
      )}

      {etapa === "confirmar" && (
        <Modal titulo={<span className="flex items-center gap-2 text-emergency"><BellRing className="h-5 w-5" /> Pedido de ajuda</span>} onFechar={() => !enviando && setEtapa("inicio")} largura="max-w-2xl">
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl bg-emergency-soft p-4">
              <p className="font-display text-lg font-bold text-navy">Há risco imediato à vida?</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button disabled={enviando} onClick={() => { setF({ ...f, immediate_life_risk: true }); enviar(true); }} className={cn(btn.base, btn.danger, "min-h-14 text-lg")}>SIM · enviar já</button>
                <button disabled={enviando} onClick={() => setF({ ...f, immediate_life_risk: false })} className={cn(btn.base, f.immediate_life_risk === false ? btn.primary : btn.outline, "min-h-14 text-lg")}>Não</button>
              </div>
              <p className="mt-2 text-xs">Com risco à vida o pedido sai na hora, sem exigir mais nada. Ligue também para o 190.</p>
            </div>

            <p className="text-sm"><b>Tipo:</b> possível invasão de terra · <b>Localização:</b>{" "}
              {f.manual ? "informada por você" : gps === "buscando" ? "buscando GPS…" : gps ? `GPS com precisão de ${Math.round(gps.acc)} m` : "GPS indisponível — descreva o local abaixo"}</p>

            <Campo id="d" label="Descrição do fato"><textarea id="d" className={textareaCls} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="O que está acontecendo, desde quando, o que você viu" /></Campo>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.manual} onChange={(e) => setF({ ...f, manual: e.target.checked })} /> Informar a localização manualmente (em vez do GPS)</label>
            <Campo id="end" label={f.manual || !gps ? "Local (endereço, comunidade ou referência)" : "Referência do local"}><input id="end" className={inputCls} maxLength={300} value={f.approximate_address} onChange={(e) => setF({ ...f, approximate_address: e.target.value })} /></Campo>
            <Campo id="n" label="Número aproximado de pessoas envolvidas"><input id="n" type="number" inputMode="numeric" min={0} max={100000} className={inputCls} value={f.people_count} onChange={(e) => setF({ ...f, people_count: e.target.value })} /></Campo>
            <SimNao titulo="Há armas visíveis?" valor={f.weapons_reported} onChange={(v) => setF({ ...f, weapons_reported: v })} />
            <SimNao titulo="Há pessoas feridas?" valor={f.injured_people} onChange={(v) => setF({ ...f, injured_people: v })} />
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-navy">Anexar foto, vídeo ou áudio <span className="font-normal text-muted-foreground">(opcional)</span></span>
              <div className="flex flex-wrap gap-2">
                {([["image/*", "Foto", Camera, "environment"], ["video/*", "Vídeo", Video, "environment"], ["audio/*", "Áudio", Mic, undefined]] as const).map(([acc, l, I, cap]) => (
                  <label key={l} className={cn(btn.base, btn.outline, "min-h-11 cursor-pointer")}><I className="h-4 w-4" /> {l}
                    <input type="file" accept={acc} {...(cap ? { capture: cap } : {})} className="sr-only" onChange={(e) => {
                      const novos = Array.from(e.target.files ?? []); e.target.value = "";
                      const erro = novos.map(validarAnexo).find(Boolean); if (erro) return toast.error(erro);
                      setF({ ...f, arquivos: [...f.arquivos, ...novos].slice(0, 6) });
                    }} /></label>
                ))}
              </div>
              {f.arquivos.length > 0 && <ul className="flex flex-wrap gap-2">{f.arquivos.map((a, i) => <li key={i}><Chip>{a.name} <button aria-label={`Remover ${a.name}`} onClick={() => setF({ ...f, arquivos: f.arquivos.filter((_, j) => j !== i) })}>✕</button></Chip></li>)}</ul>}
            </div>
            <Campo id="obs" label="Observações adicionais"><textarea id="obs" className={textareaCls} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Campo>
            {progresso && <Aviso tom="blue">{progresso}</Aviso>}
            <div className="flex flex-wrap gap-2">
              <Btn v="danger" disabled={enviando} onClick={() => enviar(null)} className="min-h-14 flex-1 text-lg"><Send className="h-5 w-5" /> {enviando ? "Enviando…" : "Enviar pedido de ajuda"}</Btn>
              <Btn v="ghost" disabled={enviando} onClick={() => setEtapa("inicio")}>Cancelar</Btn>
            </div>
            <p className="text-xs text-muted-foreground">Não se aproxime, não confronte e não persiga ninguém. O AMPARO não substitui a polícia: em caso de violência ligue 190.</p>
          </div>
        </Modal>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Meus pedidos</h2>
        {(minhas.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nenhum pedido enviado.</p>}
        {(minhas.data ?? []).map((o) => <MinhaOcorrencia key={o.id} o={o} onAtualizar={minhas.recarregar} />)}
      </section>
    </div>
  );
}

function SimNao({ titulo, valor, onChange }: { titulo: string; valor: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={titulo}>
      <span className="text-sm font-semibold text-navy">{titulo}</span>
      <div className="flex gap-2">{SIM_NAO_NS.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={valor === k} onClick={() => onChange(k)}
          className={cn("tap rounded-full border px-4 text-sm font-semibold", valor === k ? "border-primary bg-primary-soft text-primary" : "border-border bg-card text-navy")}>{l}</button>
      ))}</div>
    </div>
  );
}

function MinhaOcorrencia({ o, onAtualizar }: { o: any; onAtualizar: () => void }) {
  const [txt, setTxt] = useState("");
  const [st, tom] = STATUS_SOS[o.status] ?? [o.status, "navy"];
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2"><b className="flex-1 text-navy">{o.rotulo}</b><Chip tom={tom}>{st}</Chip>{o.immediate_life_risk && <Chip tom="red">Risco à vida</Chip>}</div>
      <p className="text-xs text-muted-foreground">{fDataHora(o.created_at)} · {o.anexos} anexo(s)</p>
      <ol className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm">{(o.eventos ?? []).map((e: any, i: number) => <li key={i}><span className="text-xs text-muted-foreground">{fDataHora(e.em)}</span> · {e.text}</li>)}</ol>
      {o.info_request && (
        <div className="flex flex-col gap-2 rounded-2xl bg-coral-soft p-3">
          <p className="text-sm"><b>A administração pediu:</b> {o.info_request}</p>
          <textarea className={textareaCls} value={txt} onChange={(e) => setTxt(e.target.value)} maxLength={2000} aria-label="Sua resposta" />
          <Btn onClick={async () => { try { await rpc("sos_responder_informacoes", { _incidente: o.id, _texto: txt }); toast.success("Informação enviada."); setTxt(""); onAtualizar(); } catch (e) { toast.error((e as Error).message); } }}>Enviar informação</Btn>
        </div>
      )}
    </Card>
  );
}

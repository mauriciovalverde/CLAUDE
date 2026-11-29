import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Crosshair, MapPin, Smartphone, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/AppShell";
import { Aviso, Btn, Campo, Card, Chip, PageHeader, inputCls } from "@/components/app/kit";
import { MapaRaio } from "@/components/sos/MapaRaio";
import { db, useQuery } from "@/lib/dados";
import { fDataHora } from "@/lib/br";
import { cn } from "@/lib/utils";
import { chamarPush, posicaoAtual, rpc } from "@/lib/sos";
import { atualizarPermissaoNoServidor, ehNativo, enviarLocalizacao, estadoPermissao, pedirPermissaoERegistrar, plataforma } from "@/lib/push-nativo";

export const Route = createFileRoute("/alertas-config")({
  head: () => ({ meta: [{ title: "Alertas de segurança · AMPARO" }] }),
  component: () => <AppShell><AlertasConfig /></AppShell>,
});

function AlertasConfig() {
  const apt = useQuery<any>(() => rpc("sos_minha_aptidao"), []);
  const regioes = useQuery<any[]>(async () => (await db.from("user_alert_regions").select("*").order("created_at")).data ?? [], []);
  const [perm, setPerm] = useState<string>("…");
  const [testando, setTestando] = useState(false);
  useEffect(() => { atualizarPermissaoNoServidor().then(setPerm); }, []);
  const prefs = apt.data?.prefs ?? { push_enabled: true, sound_enabled: true, vibration_enabled: true, receive_by_location: true };
  const salvar = async (p: Partial<typeof prefs>) => {
    const n = { ...prefs, ...p };
    try { await rpc("sos_salvar_preferencias", { _push: n.push_enabled, _som: n.sound_enabled, _vibracao: n.vibration_enabled, _por_local: n.receive_by_location }); apt.recarregar(); }
    catch (e) { toast.error((e as Error).message); }
  };
  const loc = apt.data?.localizacao;
  const aparelhoOk = (apt.data?.aparelhos ?? []).some((d: any) => d.ativo && d.tem_token && d.permissao === "granted");
  const itens: [boolean, string, string][] = [
    [ehNativo(), "App instalado no celular", ehNativo() ? `App ${plataforma() === "ios" ? "iPhone" : "Android"}` : "Pelo navegador o alerta não chega com o app fechado. Instale o app AMPARO."],
    [perm === "granted", "Notificações autorizadas", perm === "granted" ? "Autorizadas neste aparelho" : perm === "indisponivel" ? "Indisponível neste aparelho/versão" : "Toque em Autorizar notificações"],
    [aparelhoOk, "Aparelho registrado no servidor", aparelhoOk ? "Pronto para receber push" : "Ainda sem registro de push"],
    [!!prefs.push_enabled, "Alertas ligados", prefs.push_enabled ? "Você recebe alertas de segurança" : "Você desligou os alertas"],
    [!!(loc?.recente || (apt.data?.regioes ?? 0) > 0), "Localização recente ou região escolhida",
      loc?.recente ? `Atualizada em ${fDataHora(loc.em)}` : (apt.data?.regioes ?? 0) > 0 ? `${apt.data.regioes} região(ões) de interesse` : "Abra o app com a localização ligada ou escolha uma região"],
  ];
  const apto = itens.every(([ok]) => ok);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Alertas de" highlight="segurança" subtitle="Avisos de ocorrências confirmadas pela administração perto de você." back={{ to: "/sos-terra", label: "SOS" }} />
      <Card className={cn("flex flex-col gap-3", apto ? "border-success" : "border-warning")}>
        <p className="flex items-center gap-2 font-display text-lg font-bold text-navy">
          {apto ? <CheckCircle2 className="h-6 w-6 text-success" /> : <XCircle className="h-6 w-6 text-warning" />} {apto ? "Este aparelho está apto a receber alertas" : "Este aparelho ainda não está apto"}</p>
        <ul className="flex flex-col gap-2">{itens.map(([ok, t, d]) => (
          <li key={t} className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}<span><b>{t}.</b> {d}</span></li>
        ))}</ul>
        {apt.data?.modo === "teste" && <Aviso tom="amber">O sistema está em <b>modo de teste</b>: alertas regionais são de demonstração e não disparam push real.</Aviso>}
        <p className="text-xs text-muted-foreground">O som com o celular no silencioso depende do sistema: no Android segue as configurações do canal "Alertas de segurança" e do "Não perturbe"; no iPhone só toca no silencioso se a Apple autorizar Alertas Críticos para o app. Sem isso, o iPhone respeita o modo silencioso.</p>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-bold">Notificações</h2>
        <div className="flex flex-wrap gap-2">
          {perm !== "granted" && <Btn onClick={async () => { const s = await pedirPermissaoERegistrar(); setPerm(s); apt.recarregar();
            if (s === "denied") toast.error("Permissão negada. Libere em Configurações do celular → Apps → AMPARO → Notificações.");
            if (s === "indisponivel") toast.error(ehNativo() ? "Push ainda não configurado nesta versão do app." : "Instale o app no celular para receber alertas com o app fechado."); }}>
            <BellRing className="h-4 w-4" /> Autorizar notificações</Btn>}
          <Btn v="outline" disabled={testando} onClick={async () => {
            setTestando(true);
            try { const r = await chamarPush({ acao: "teste_usuario" }); r.ok ? toast.success("Notificação de teste enviada. Ela deve aparecer na bandeja com som.") : toast.error(r.erro ?? ((r.resultados ?? []).map((x: any) => x.erro).join(" · ") || "Não foi possível enviar.")); }
            catch (e) { toast.error((e as Error).message); } finally { setTestando(false); apt.recarregar(); }
          }}><Smartphone className="h-4 w-4" /> {testando ? "Enviando…" : "Testar uma notificação"}</Btn>
        </div>
        <Alternar rotulo="Receber alertas de segurança" desc="Desligado, você não recebe push de alertas regionais (para bloquear de vez, use as configurações do celular)." v={prefs.push_enabled} on={(x) => salvar({ push_enabled: x })} />
        <Alternar rotulo="Som" desc="Toca o som de alerta do AMPARO." v={prefs.sound_enabled} on={(x) => salvar({ sound_enabled: x })} />
        <Alternar rotulo="Vibração" v={prefs.vibration_enabled} on={(x) => salvar({ vibration_enabled: x })} />
        <Alternar rotulo="Usar minha localização" desc="O servidor compara sua última localização com o raio do alerta. Ela nunca é mostrada a outros usuários." v={prefs.receive_by_location} on={(x) => salvar({ receive_by_location: x })} />
        <Btn v="soft" onClick={async () => { const s = await enviarLocalizacao(true); s === "granted" ? toast.success("Localização atualizada.") : toast.error("Localização não autorizada neste aparelho."); apt.recarregar(); }}><Crosshair className="h-4 w-4" /> Atualizar minha localização agora</Btn>
      </Card>

      <Regioes lista={regioes.data ?? []} onMudou={() => { regioes.recarregar(); apt.recarregar(); }} />
    </div>
  );
}

function Alternar({ rotulo, desc, v, on }: { rotulo: string; desc?: string; v: boolean; on: (x: boolean) => void }) {
  return (
    <label className="flex items-center gap-3 rounded-2xl bg-muted p-3">
      <span className="flex-1"><b className="block text-navy">{rotulo}</b>{desc && <span className="text-xs text-muted-foreground">{desc}</span>}</span>
      <input type="checkbox" role="switch" className="h-6 w-6 accent-[#0868D0]" checked={!!v} onChange={(e) => on(e.target.checked)} />
    </label>
  );
}

function Regioes({ lista, onMudou }: { lista: any[]; onMudou: () => void }) {
  const [nova, setNova] = useState<{ label: string; lat: number; lng: number; raio: number } | null>(null);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold"><MapPin className="h-5 w-5 text-primary" /> Regiões de interesse</h2>
      <p className="text-sm text-muted-foreground">Receba alertas de até 5 lugares (casa de familiares, escola, trabalho), mesmo sem estar lá. Guardamos só a região aproximada.</p>
      <ul className="flex flex-col gap-2">{lista.map((r) => (
        <li key={r.id} className="flex items-center gap-2 rounded-2xl bg-muted p-3"><b className="flex-1 text-navy">{r.label}</b><Chip>{(r.radius_m / 1000).toFixed(1)} km</Chip>
          <button aria-label={`Remover ${r.label}`} className="tap grid min-w-11 place-items-center rounded-full" onClick={async () => { await db.from("user_alert_regions").delete().eq("id", r.id); onMudou(); }}><Trash2 className="h-4 w-4" /></button></li>
      ))}</ul>
      {nova ? (
        <div className="flex flex-col gap-3">
          <Campo id="rl" label="Nome da região" obrigatorio><input id="rl" className={inputCls} maxLength={80} value={nova.label} onChange={(e) => setNova({ ...nova, label: e.target.value })} placeholder="Ex.: Casa da minha mãe" /></Campo>
          <MapaRaio centro={{ lat: nova.lat, lng: nova.lng }} raioM={nova.raio} onCentro={(c) => setNova({ ...nova, ...c })} altura="h-64" />
          <div className="flex flex-wrap gap-2">{[1000, 3000, 5000, 10000].map((m) => <button key={m} onClick={() => setNova({ ...nova, raio: m })} className={cn("tap rounded-full border px-4 text-sm font-semibold", nova.raio === m ? "border-primary bg-primary-soft text-primary" : "border-border bg-card")}>{m / 1000} km</button>)}</div>
          <div className="flex gap-2">
            <Btn disabled={nova.label.trim().length < 2} onClick={async () => {
              const { error } = await db.from("user_alert_regions").insert({ label: nova.label.trim(), latitude: nova.lat, longitude: nova.lng, radius_m: nova.raio });
              if (error) return toast.error(error.message); setNova(null); onMudou(); toast.success("Região salva.");
            }}>Salvar região</Btn>
            <Btn v="ghost" onClick={() => setNova(null)}>Cancelar</Btn>
          </div>
        </div>
      ) : lista.length < 5 && (
        <Btn v="outline" onClick={async () => { const p = await posicaoAtual(8000); setNova({ label: "", lat: p?.lat ?? -12.9714, lng: p?.lng ?? -38.5014, raio: 3000 }); }}>Adicionar região</Btn>
      )}
    </Card>
  );
}

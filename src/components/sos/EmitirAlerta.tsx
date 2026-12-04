import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Radio, Send, ShieldAlert, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Chip, Modal, inputCls, textareaCls } from "@/components/app/kit";
import { MapaRaio } from "@/components/sos/MapaRaio";
import { cn } from "@/lib/utils";
import { CELL_BROADCAST_NAO_CONFIGURADO, INSTRUCOES_SEGURANCA, RAIOS_KM, TITULO_ALERTA, chamarPush, corpoNotificacao, mensagemAlerta, novaChave, rpc } from "@/lib/sos";

type Inc = { id: string; codigo: string; latitude: number | null; longitude: number | null; region_label: string | null; priority: string };

/** Emissão do alerta regional: mapa, raio, estimativa, prévia, canal e confirmação em duas etapas. */
export function EmitirAlerta({ inc, canais, modo, onFechar, onEmitido }: { inc: Inc; canais: Record<string, any>; modo: string; onFechar: () => void; onEmitido: () => void }) {
  const [centro, setCentro] = useState({ lat: inc.latitude ?? -12.9714, lng: inc.longitude ?? -38.5014 });
  const [raioKm, setRaioKm] = useState<number>(5);
  const [personalizado, setPersonalizado] = useState("");
  const [regiao, setRegiao] = useState(inc.region_label ?? "");
  const [msg, setMsg] = useState(mensagemAlerta(inc.region_label ?? ""));
  const [msgEditada, setMsgEditada] = useState(false);
  const [sev, setSev] = useState<"critical" | "high" | "moderate">(inc.priority === "critica" ? "critical" : "high");
  const [canalSel, setCanalSel] = useState<string[]>(["app"]);
  const [est, setEst] = useState<any>(null);
  const [preparo, setPreparo] = useState<{ id: string; codigo: string; expira_em: string; canais_notas: Record<string, string> } | null>(null);
  const [cod, setCod] = useState(""); const [revisei, setRevisei] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<any>(null);
  const chave = useRef(novaChave());
  const raioM = Math.round((personalizado ? Number(personalizado.replace(",", ".")) : raioKm) * 1000);
  const raioOk = raioM >= 200 && raioM <= 100000;

  useEffect(() => { if (!msgEditada) setMsg(mensagemAlerta(regiao)); }, [regiao, msgEditada]);
  useEffect(() => {
    if (!raioOk) return; setEst(null);
    const t = setTimeout(() => rpc("sos_estimar_alcance", { _lat: centro.lat, _lng: centro.lng, _raio: raioM }).then(setEst).catch((e) => toast.error(e.message)), 350);
    return () => clearTimeout(t);
  }, [centro.lat, centro.lng, raioM, raioOk]);
  const instrucoes = useMemo(() => INSTRUCOES_SEGURANCA, []);
  const travado = !!preparo;

  async function preparar() {
    if (regiao.trim().length < 2) return toast.error("Informe a região aproximada (município ou comunidade).");
    setOcupado(true);
    try {
      const r = await rpc("sos_preparar_alerta", { _incidente: inc.id, _raio: raioM, _regiao: regiao.trim(), _titulo: TITULO_ALERTA, _mensagem: msg.trim(),
        _instrucoes: instrucoes, _severidade: sev, _canais: canalSel, _chave: chave.current, _lat: centro.lat, _lng: centro.lng });
      setPreparo(r);
    } catch (e) { toast.error((e as Error).message); chave.current = novaChave(); } finally { setOcupado(false); }
  }
  async function confirmar() {
    if (!preparo || ocupado) return;
    setOcupado(true);
    try {
      const r = await rpc("sos_confirmar_alerta", { _alerta: preparo.id, _codigo: cod.trim() });
      let envio: any = null;
      try { envio = await chamarPush({ acao: "enviar_alerta", alert_id: preparo.id }); }
      catch (e) { toast.error(`Alerta registrado, mas o servidor de push respondeu: ${(e as Error).message}. Use "Reenviar pendentes" em Alertas emitidos.`); }
      setResultado({ ...r, envio }); onEmitido();
    } catch (e) { toast.error((e as Error).message); } finally { setOcupado(false); }
  }

  if (resultado) return (
    <Modal titulo={<span className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-success" /> Alerta emitido</span>} onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        {resultado.modo === "teste" && <Aviso tom="amber"><b>Modo de teste:</b> nenhum push real foi enviado. As entregas ficaram como “teste simulado”.</Aviso>}
        <ul className="grid grid-cols-2 gap-2 text-center">
          <Num n={resultado.destinatarios} l="usuários no raio" /><Num n={resultado.entregas_push} l="aparelhos com push" />
          <Num n={resultado.envio?.enviados ?? 0} l="aceitos pelo FCM/APNs" /><Num n={resultado.envio?.falhas ?? 0} l="falharam" />
          <Num n={resultado.sem_push} l="sem push (só no sino)" /><Num n={resultado.envio?.tokens_invalidos ?? 0} l="tokens inválidos removidos" />
        </ul>
        {resultado.envio && !resultado.envio.provedores?.fcm && resultado.modo === "real" && <Aviso tom="red">Credenciais do Firebase (FCM) não configuradas no servidor: aparelhos Android ficaram como falha.</Aviso>}
        {resultado.envio && !resultado.envio.provedores?.apns && resultado.modo === "real" && <Aviso tom="amber">Credenciais APNs não configuradas: iPhones ficaram como falha.</Aviso>}
        <p className="text-xs text-muted-foreground">“Aceito” significa que o Google/Apple recebeu a mensagem. “Entregue” e “aberto” só aparecem quando o aparelho confirma. Acompanhe em Alertas emitidos.</p>
        <Btn onClick={onFechar}>Concluir</Btn>
      </div>
    </Modal>
  );

  return (
    <Modal titulo={<span className="flex items-center gap-2"><Radio className="h-5 w-5 text-emergency" /> Emitir alerta regional · {inc.codigo}</span>} onFechar={onFechar} largura="max-w-4xl">
      <div className="flex flex-col gap-4">
        {modo === "teste" ? <Aviso tom="amber"><b>Modo de teste (demonstração):</b> o fluxo é completo, mas nenhum push real sai para o FCM/APNs.</Aviso>
          : <Aviso tom="red"><b>Modo REAL:</b> os usuários dentro do raio vão receber a notificação no celular.</Aviso>}
        <MapaRaio centro={centro} raioM={raioOk ? raioM : null} onCentro={travado ? undefined : setCentro} />
        <p className="text-xs text-muted-foreground">Toque no mapa ou arraste o ponto para ajustar o centro. A seleção dos destinatários é feita no servidor.</p>
        <div className="flex flex-wrap items-end gap-2">
          {RAIOS_KM.map((k) => <button key={k} disabled={travado} onClick={() => { setRaioKm(k); setPersonalizado(""); }}
            className={cn("tap rounded-full border px-4 font-semibold", !personalizado && raioKm === k ? "border-emergency bg-emergency-soft text-emergency" : "border-border bg-card text-navy")}>{k} km</button>)}
          <label className="flex items-center gap-2 text-sm font-semibold">Personalizado
            <input disabled={travado} inputMode="decimal" className={cn(inputCls, "w-28")} placeholder="km" value={personalizado} onChange={(e) => setPersonalizado(e.target.value.replace(/[^\d.,]/g, ""))} aria-label="Raio personalizado em km" /></label>
          {!raioOk && <span className="text-sm font-semibold text-emergency">Raio entre 0,2 e 100 km</span>}
        </div>
        <div className="rounded-2xl bg-muted p-4" aria-live="polite">
          <p className="font-display text-lg font-bold text-navy">{est ? `${est.usuarios} usuário(s) receberão` : "Calculando estimativa…"}</p>
          {est && <p className="text-sm">{est.com_push} com push no celular ({est.aparelhos} aparelho(s)) · {est.sem_push} só no sino do app · {est.por_regiao_interesse} por região de interesse · {est.localizacao_antiga_no_raio} com localização antiga não contam</p>}
          <p className="mt-1 text-xs text-muted-foreground">Alcança apenas usuários do aplicativo — não todos os celulares da região.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="reg" label="Região mostrada no alerta (município/comunidade)" obrigatorio dica="Nunca o endereço exato nem dados do denunciante.">
            <input id="reg" disabled={travado} className={inputCls} maxLength={120} value={regiao} onChange={(e) => setRegiao(e.target.value)} /></Campo>
          <Campo id="sev" label="Gravidade" obrigatorio>
            <select id="sev" disabled={travado} className={inputCls} value={sev} onChange={(e) => setSev(e.target.value as any)}>
              <option value="critical">Crítica (som de alerta; Alerta Crítico no iPhone se autorizado)</option><option value="high">Alta</option><option value="moderate">Moderada</option></select></Campo>
        </div>
        <Campo id="msg" label="Mensagem" obrigatorio><textarea id="msg" disabled={travado} className={cn(textareaCls, "min-h-40")} maxLength={1200} value={msg} onChange={(e) => { setMsg(e.target.value); setMsgEditada(true); }} /></Campo>
        <fieldset className="flex flex-col gap-2"><legend className="mb-1 text-sm font-semibold text-navy">Canal de envio</legend>
          <label className="flex items-center gap-2"><input type="checkbox" checked disabled className="h-5 w-5" /> Notificação no aplicativo (push Android/iPhone + sino)</label>
          {([["sms", "SMS para usuários cadastrados"], ["whatsapp", "WhatsApp (integração oficial)"]] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-muted-foreground"><input type="checkbox" disabled={travado || !canais?.[k]?.habilitado} className="h-5 w-5" checked={canalSel.includes(k)}
              onChange={(e) => setCanalSel(e.target.checked ? [...canalSel, k] : canalSel.filter((x) => x !== k))} /> {l} {!canais?.[k]?.habilitado && <Chip>não configurado</Chip>}</label>))}
          <label className="flex items-center gap-2 text-muted-foreground"><input type="checkbox" disabled className="h-5 w-5" /> Cell Broadcast <Chip>desativado</Chip></label>
          <p className="text-xs text-muted-foreground">{CELL_BROADCAST_NAO_CONFIGURADO}</p>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border p-3"><p className="mb-2 flex items-center gap-1 text-xs font-bold uppercase text-muted-foreground"><Smartphone className="h-4 w-4" /> Prévia na bandeja</p>
            <div className="rounded-xl bg-[#1f2937] p-3 text-white"><b className="block text-sm">{modo === "teste" ? "[TESTE] " : ""}{TITULO_ALERTA}</b><span className="text-sm opacity-90">{corpoNotificacao(regiao)}</span></div></div>
          <div className="rounded-2xl border border-border p-3"><p className="mb-2 flex items-center gap-1 text-xs font-bold uppercase text-muted-foreground"><ShieldAlert className="h-4 w-4" /> Prévia da tela</p>
            <div className="rounded-xl bg-[#C81E26] p-3 text-sm text-white"><b className="block text-base">{TITULO_ALERTA}</b><span className="whitespace-pre-line">{msg}</span></div></div>
        </div>

        {!preparo ? (
          <Btn v="danger" disabled={ocupado || !raioOk || !est} onClick={preparar} className="min-h-14 text-lg"><AlertTriangle className="h-5 w-5" /> Etapa 1 de 2 · Revisar e preparar o disparo</Btn>
        ) : (
          <div className="flex flex-col gap-3 rounded-2xl border-2 border-emergency p-4">
            <p className="font-display text-lg font-bold text-navy">Etapa 2 de 2 · Confirmação</p>
            <p>Digite o código <b className="font-mono text-2xl tracking-[0.3em] text-emergency">{preparo.codigo}</b> para confirmar o envio a <b>{est?.usuarios ?? "?"}</b> usuário(s) num raio de <b>{(raioM / 1000).toLocaleString("pt-BR")} km</b> de “{regiao}”. Válido por 10 minutos.</p>
            {Object.values(preparo.canais_notas ?? {}).map((n) => <Aviso key={n} tom="amber">{n}</Aviso>)}
            <input className={cn(inputCls, "font-mono text-xl tracking-[0.3em]")} inputMode="numeric" maxLength={6} value={cod} onChange={(e) => setCod(e.target.value.replace(/\D/g, ""))} aria-label="Código de confirmação" />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={revisei} onChange={(e) => setRevisei(e.target.checked)} /> Revisei o raio, a região e a mensagem. A mensagem não expõe o denunciante e não incentiva deslocamento, confronto ou formação de grupos.</label>
            <Btn v="danger" disabled={ocupado || cod.length !== 6 || !revisei} onClick={confirmar} className="min-h-14 text-lg"><Send className="h-5 w-5" /> {ocupado ? "Enviando…" : "Confirmar e enviar alerta"}</Btn>
          </div>
        )}
      </div>
    </Modal>
  );
}
const Num = ({ n, l }: { n: number; l: string }) => <li className="rounded-2xl bg-muted p-3"><b className="block font-display text-2xl text-navy">{n ?? 0}</b><span className="text-xs">{l}</span></li>;

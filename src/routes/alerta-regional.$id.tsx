import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Phone, ShieldAlert, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { fDataHora } from "@/lib/br";
import { cn } from "@/lib/utils";
import { INSTRUCOES_SEGURANCA, rpc } from "@/lib/sos";

export const Route = createFileRoute("/alerta-regional/$id")({
  validateSearch: (s: Record<string, unknown>) => ({ som: s.som === "1" ? "1" : undefined }) as { som?: "1" },
  head: () => ({ meta: [{ title: "Alerta de segurança · AMPARO" }] }),
  component: RegionalAlertScreen,
});

/** RegionalAlertScreen: tela do alerta que o usuário recebe (aberta pelo toque na notificação ou, com o app aberto, automaticamente). */
export function RegionalAlertScreen() {
  const { id } = Route.useParams();
  const { som } = Route.useSearch();
  const { ready, user } = useAuth();
  const nav = useNavigate();
  const [a, setA] = useState<any | null | undefined>(undefined);
  const [detalhes, setDetalhes] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!ready || !user) return;
    rpc("sos_alerta_publico", { _alerta: id }).then((r) => setA(r ?? null)).catch(() => setA(null));
    rpc("sos_marcar_entrega", { _alerta: id, _evento: "aberto" }).catch(() => {});
  }, [ready, user, id]);

  // Com o app em primeiro plano o próprio app reforça com som e vibração (com o app fechado quem toca é o sistema).
  useEffect(() => {
    if (!a || a.status === "CANCELADO") return;
    try { navigator.vibrate?.([600, 200, 600, 200, 600]); } catch { /* sem vibração */ }
    if (som === "1") tocar();
    return () => { audio.current?.pause(); };
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function tocar() {
    try {
      audio.current ??= new Audio(`${import.meta.env.BASE_URL}sos_alert.wav`);
      audio.current.loop = false; audio.current.currentTime = 0;
      audio.current.play().catch(() => { /* navegador exige um toque antes de tocar som */ });
    } catch { /* sem áudio */ }
  }
  const fechar = () => { audio.current?.pause(); nav({ to: "/inicio" }); };

  if (ready && !user) return (
    <Tela tom="laranja"><p className="text-lg font-bold">Entre na sua conta para ver o alerta.</p>
      <Link to="/entrar" search={{ volta: `/alerta-regional/${id}` } as any} className="tap mt-4 inline-flex items-center rounded-full bg-white px-6 font-bold text-emergency">Entrar</Link></Tela>
  );
  if (a === undefined) return <Tela tom="laranja"><p className="animate-pulse text-lg font-bold">Carregando alerta…</p></Tela>;
  if (a === null) return (
    <Tela tom="laranja"><p className="text-lg font-bold">Alerta não encontrado para a sua conta.</p>
      <button onClick={fechar} className="tap mt-4 rounded-full bg-white px-6 font-bold text-emergency">Fechar</button></Tela>
  );
  const cancelado = a.status === "CANCELADO";
  const instr: string[] = a.safety_instructions?.length ? a.safety_instructions : INSTRUCOES_SEGURANCA;

  return (
    <Tela tom={cancelado ? "cinza" : a.severity === "critical" ? "vermelho" : "laranja"}>
      <div className="flex w-full items-start justify-between gap-3">
        <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold uppercase tracking-wider">{a.mode === "teste" ? "Teste · demonstração" : "Alerta regional"}</span>
        <button onClick={fechar} aria-label="Fechar alerta" className="tap grid min-w-12 place-items-center rounded-full bg-white/20"><X className="h-6 w-6" /></button>
      </div>
      <ShieldAlert className="mt-2 h-16 w-16" aria-hidden="true" />
      <h1 className="font-display text-4xl font-extrabold leading-tight text-white sm:text-5xl">{cancelado ? "Alerta cancelado" : a.title}</h1>
      <p className="text-sm font-semibold opacity-90">{a.sent_at ? fDataHora(a.sent_at) : ""} · Região aproximada: <b>{a.region_label}</b></p>
      {cancelado
        ? <p className="rounded-2xl bg-white/15 p-4 text-lg">A administração cancelou este alerta.{a.cancellation_reason ? ` Motivo: ${a.cancellation_reason}` : ""}</p>
        : <ul className="flex w-full flex-col gap-2 rounded-2xl bg-white/15 p-4 text-left text-lg font-semibold">{instr.map((t) => <li key={t}>• {t}</li>)}</ul>}

      {detalhes && <p className="whitespace-pre-line rounded-2xl bg-white p-4 text-left text-base text-navy">{a.message}</p>}

      <div className="grid w-full gap-2 sm:grid-cols-2">
        <a href="tel:190" className="tap inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-white text-lg font-extrabold text-emergency"><Phone className="h-6 w-6" /> Ligar para o 190</a>
        <button disabled={a.seguro} onClick={async () => { try { await rpc("sos_marcar_entrega", { _alerta: id, _evento: "seguro" }); setA({ ...a, seguro: true }); toast.success("Registramos que você está seguro."); } catch (e) { toast.error((e as Error).message); } }}
          className={cn("tap inline-flex min-h-14 items-center justify-center gap-2 rounded-full border-2 border-white text-lg font-bold", a.seguro && "bg-white/25")}>
          <CheckCircle2 className="h-6 w-6" /> {a.seguro ? "Você informou que está seguro" : "Estou seguro"}</button>
        <button onClick={() => setDetalhes(!detalhes)} className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white/20 font-bold"><ChevronDown className={cn("h-5 w-5 transition", detalhes && "rotate-180")} /> {detalhes ? "Ocultar detalhes" : "Ver detalhes"}</button>
        <button onClick={fechar} className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white/20 font-bold"><X className="h-5 w-5" /> Fechar alerta</button>
      </div>
      {!cancelado && <button onClick={tocar} className="inline-flex items-center gap-1 text-sm underline opacity-90"><Volume2 className="h-4 w-4" /> Tocar o som do alerta</button>}
      <p className="text-xs opacity-80">Não se aproxime, não confronte, não persiga e não forme grupos. Siga apenas as orientações oficiais.</p>
    </Tela>
  );
}

function Tela({ tom, children }: { tom: "vermelho" | "laranja" | "cinza"; children: React.ReactNode }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-label="Alerta de segurança"
      className={cn("fixed inset-0 z-[60] overflow-y-auto text-white", tom === "vermelho" ? "bg-[#C81E26]" : tom === "laranja" ? "bg-[#C2530A]" : "bg-[#3B4A63]")}
      style={{ paddingTop: "max(1rem, env(safe-area-inset-top))", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
      <div className="mx-auto flex min-h-full max-w-xl flex-col items-center gap-4 px-5 py-4 text-center">{children}</div>
    </div>
  );
}

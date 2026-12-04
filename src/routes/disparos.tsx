import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3, CalendarClock, ClipboardList, FileText, FolderKanban, History, LayoutDashboard, Megaphone, PlugZap, Send, Users,
} from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { Aviso, Carregando, PageHeader, Vazio } from "@/components/app/kit";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { db, nivelLabel, waApi } from "@/lib/disparos";
import { Central, type CtxCentral } from "@/components/disparos/ui";
import { Dashboard } from "@/components/disparos/Dashboard";
import { Contatos } from "@/components/disparos/Contatos";
import { Grupos } from "@/components/disparos/Grupos";
import { NovaCampanha } from "@/components/disparos/NovaCampanha";
import { Agendadas } from "@/components/disparos/Agendadas";
import { Modelos } from "@/components/disparos/Modelos";
import { Historico } from "@/components/disparos/Historico";
import { Relatorios } from "@/components/disparos/Relatorios";
import { Configuracoes } from "@/components/disparos/Configuracoes";

const SECOES = [
  { k: "painel", l: "Dashboard", I: LayoutDashboard, min: 1 },
  { k: "contatos", l: "Contatos", I: Users, min: 1 },
  { k: "grupos", l: "Grupos de Disparo", I: FolderKanban, min: 1 },
  { k: "nova", l: "Nova Campanha", I: Send, min: 2 },
  { k: "agendadas", l: "Campanhas Agendadas", I: CalendarClock, min: 1 },
  { k: "modelos", l: "Modelos de Mensagens", I: FileText, min: 1 },
  { k: "historico", l: "Histórico", I: History, min: 1 },
  { k: "relatorios", l: "Relatórios", I: BarChart3, min: 1 },
  { k: "config", l: "Configurações do WhatsApp", I: PlugZap, min: 1 },
] as const;

type Busca = { secao?: string; campanha?: string; grupo?: string };
const texto = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/disparos")({
  validateSearch: (s: Record<string, unknown>): Busca => ({ secao: texto(s.secao), campanha: texto(s.campanha), grupo: texto(s.grupo) }),
  component: () => <AppShell largo><CentralDisparos /></AppShell>,
});

function CentralDisparos() {
  const { ready, user, isStaff } = useAuth();
  const busca = Route.useSearch();
  const nav = useNavigate();
  const [nivel, setNivel] = useState<number | null>(null);
  const [semBanco, setSemBanco] = useState(false);
  const [cfg, setCfg] = useState<any>(null);
  const [cron, setCron] = useState(false);
  const [fila, setFila] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!isStaff) { db.rpc("registrar_tentativa_negada", { _recurso: "central_disparos" }).then(() => {}); nav({ to: "/inicio" }); return; }
    db.rpc("wa_nivel", { _uid: user!.id }).then(({ data, error }: any) => {
      if (error) { setSemBanco(true); setNivel(0); return; }
      setNivel(Number(data ?? 0));
    });
  }, [ready, isStaff, user, nav]);

  const recarregarStatus = useCallback(() => {
    db.from("wa_config").select("*").eq("id", 1).maybeSingle().then(({ data }: any) => setCfg(data ?? {}));
    db.from("wa_campanhas").select("id", { count: "exact", head: true }).in("status", ["na_fila", "enviando"]).then(({ count }: any) => setFila(count ?? 0));
    waApi<{ credenciais?: { cron?: boolean } }>("status").then((r) => setCron(!!r.credenciais?.cron));
  }, []);
  useEffect(() => { if (nivel && nivel > 0) recarregarStatus(); }, [nivel, recarregarStatus]);

  const conectado = !!cfg?.conectado_em;

  // Sem agendador no servidor, o painel aberto por quem tem nível de disparo processa a fila.
  useEffect(() => {
    if (!conectado || cron || (nivel ?? 0) < 3) return;
    const t = setInterval(async () => {
      const { count } = await db.from("wa_campanhas").select("id", { count: "exact", head: true })
        .or(`status.in.(na_fila,enviando),and(status.eq.agendada,agendada_para.lte.${new Date().toISOString()})`);
      setFila(count ?? 0);
      if (count) waApi("processar");
    }, 30000);
    return () => clearInterval(t);
  }, [conectado, cron, nivel]);

  const ir = useCallback((secao: string, extra: Record<string, string> = {}) => {
    nav({ to: "/disparos", search: { secao, ...extra } });
    window.scrollTo({ top: 0 });
  }, [nav]);

  const ctx: CtxCentral | null = useMemo(() => cfg && nivel ? {
    nivel, conectado, fuso: cfg.fuso ?? "America/Bahia", moeda: cfg.moeda ?? "USD",
    precos: { MARKETING: Number(cfg.custo_marketing ?? 0), UTILITY: Number(cfg.custo_utilidade ?? 0), AUTHENTICATION: Number(cfg.custo_autenticacao ?? 0) },
    ir, recarregarStatus,
  } : null, [cfg, nivel, conectado, ir, recarregarStatus]);

  if (!ready || nivel === null) return <Carregando />;
  if (!isStaff) return <Vazio icon={Megaphone} titulo="Acesso restrito" texto="A Central de Disparos é só para a equipe autorizada." />;
  if (semBanco) return (
    <Vazio icon={ClipboardList} titulo="Banco de dados ainda não preparado" texto="Peça a um administrador para executar o script docs/sql/disparos-whatsapp.sql no Supabase. O passo a passo está em docs/DISPAROS-WHATSAPP.md." />
  );
  if (nivel < 1) return <Vazio icon={Megaphone} titulo="Sem permissão" texto="Seu usuário não tem acesso à Central de Disparos. Fale com um administrador." />;
  if (!ctx) return <Carregando />;

  const secoes = SECOES.filter((s) => nivel >= s.min);
  const atual = secoes.find((s) => s.k === busca.secao)?.k ?? "painel";

  return (
    <Central.Provider value={ctx}>
      <div className="flex flex-col gap-4">
        <PageHeader title="CENTRAL DE" highlight="DISPAROS" subtitle={`WhatsApp oficial (Cloud API) · seu nível: ${nivelLabel(nivel)}`} back={{ to: "/admin", label: "Painel" }} />
        {!conectado && (
          <Aviso tom="amber">
            <b>O envio depende da conexão oficial com o WhatsApp Business.</b> Enquanto ela não estiver ativa, você pode cadastrar contatos, organizar grupos, criar modelos e preparar campanhas; nada é enviado.{" "}
            <Link to="/disparos" search={{ secao: "config" }} className="font-semibold underline">Ver configurações</Link>
          </Aviso>
        )}
        {conectado && !cron && fila > 0 && nivel >= 3 && (
          <p className="text-xs text-muted-foreground">Envios em andamento são processados enquanto este painel estiver aberto (o agendador automático do servidor não está configurado).</p>
        )}
        <div className="lg:grid lg:grid-cols-[230px_1fr] lg:gap-5">
          <nav aria-label="Seções da Central de Disparos" className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 lg:sticky lg:top-24 lg:mx-0 lg:mb-0 lg:flex-col lg:self-start lg:overflow-visible lg:px-0">
            {secoes.map(({ k, l, I }) => (
              <Link key={k} to="/disparos" search={{ secao: k }} aria-current={atual === k ? "page" : undefined}
                className={cn("tap inline-flex shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold lg:rounded-xl lg:border-0 lg:px-3",
                  atual === k ? "border-primary bg-primary text-white" : "border-border bg-card text-navy lg:bg-transparent lg:hover:bg-muted",
                  k === "nova" && atual !== k && "border-coral text-coral")}>
                <I className="h-4 w-4 shrink-0" /> {l}
              </Link>
            ))}
          </nav>
          <section className="min-w-0" aria-live="polite">
            {atual === "painel" && <Dashboard />}
            {atual === "contatos" && <Contatos key={busca.grupo ?? "todos"} filtroInicial={busca.grupo ? { grupos: [busca.grupo] } as any : undefined} />}
            {atual === "grupos" && <Grupos />}
            {atual === "nova" && <NovaCampanha key={busca.campanha ?? "nova"} campanhaId={busca.campanha} />}
            {atual === "agendadas" && <Agendadas />}
            {atual === "modelos" && <Modelos />}
            {atual === "historico" && <Historico key={busca.campanha ?? "lista"} campanhaId={busca.campanha} />}
            {atual === "relatorios" && <Relatorios />}
            {atual === "config" && <Configuracoes />}
          </section>
        </div>
      </div>
    </Central.Provider>
  );
}

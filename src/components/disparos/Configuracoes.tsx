import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, Copy, PlugZap, Save, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Carregando, Chip, inputCls, textareaCls } from "@/components/app/kit";
import { fDataHora } from "@/lib/br";
import { FUSOS, db, waApi } from "@/lib/disparos";
import { useCentral } from "./ui";

type Status = { credenciais?: Record<string, boolean>; conectado_em?: string | null; webhook?: string; erro?: string; naoInstalada?: boolean };

export function Configuracoes() {
  const { nivel, dono, recarregarStatus } = useCentral();
  const [cfg, setCfg] = useState<any | null>(null);
  const [st, setSt] = useState<Status | null>(null);
  const [testando, setTestando] = useState(false);
  const carregar = () => {
    db.from("wa_config").select("*").eq("id", 1).single().then(({ data }: any) => setCfg(data ? { ...data, palavras_saida: (data.palavras_saida ?? []).join(", ") } : null));
    waApi<Status>("status").then(setSt);
  };
  useEffect(() => { carregar(); }, []);

  async function salvar() {
    const dados = {
      phone_number_id: cfg.phone_number_id?.trim() || null, waba_id: cfg.waba_id?.trim() || null, api_versao: cfg.api_versao, fuso: cfg.fuso,
      lote_por_execucao: Number(cfg.lote_por_execucao), max_tentativas: Number(cfg.max_tentativas), custo_marketing: Number(cfg.custo_marketing),
      custo_utilidade: Number(cfg.custo_utilidade), custo_autenticacao: Number(cfg.custo_autenticacao), moeda: cfg.moeda,
      palavras_saida: String(cfg.palavras_saida).split(",").map((x) => x.trim()).filter(Boolean), mensagem_saida: cfg.mensagem_saida,
    };
    const { error } = await db.from("wa_config").update(dados).eq("id", 1);
    if (error) return toast.error(error.message);
    toast.success("Configurações salvas."); carregar(); recarregarStatus();
  }
  async function testar() {
    setTestando(true);
    const r = await waApi("testar");
    setTestando(false);
    if (r.erro) toast.error(r.erro);
    else if (r.ok) toast.success(`Conectado: ${r.info?.verified_name ?? ""} ${r.info?.display_phone_number ?? ""}`);
    else toast.error(r.info?.erro?.titulo ?? "A Meta recusou a conexão.");
    carregar(); recarregarStatus();
  }
  if (!cfg) return <Carregando />;
  const cred = st?.credenciais ?? {};
  const item = (ok: boolean | undefined, l: string, dica?: string) => (
    <li className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" /> : <CircleDashed className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />}<span><b>{l}</b>{dica && <span className="block text-xs text-muted-foreground">{dica}</span>}</span></li>
  );
  const teste = cfg.ultimo_teste;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold"><PlugZap className="h-5 w-5 text-primary" /> Conexão oficial</h2>
          {cfg.conectado_em ? <Chip tom="green">Conectado desde {fDataHora(cfg.conectado_em)}</Chip> : <Chip tom="amber">Não conectado</Chip>}
        </div>
        {st?.naoInstalada && <Aviso tom="amber">{st.erro}</Aviso>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {item(cred.token, "Token de acesso (WHATSAPP_TOKEN)", "Segredo do servidor — nunca digite o token aqui")}
          {item(cred.app_secret, "Chave secreta do app (WHATSAPP_APP_SECRET)", "Valida que os webhooks vieram da Meta")}
          {item(cred.verify_token, "Token de verificação do webhook (WHATSAPP_VERIFY_TOKEN)")}
          {item(!!cfg.phone_number_id, "Phone Number ID", "WhatsApp Manager → Configuração da API")}
          {item(!!cfg.waba_id, "ID da conta WhatsApp Business (WABA)", "Necessário para modelos")}
          {item(cred.cron, "Agendador automático (WA_CRON_SECRET + pg_cron)", "Opcional: envia agendadas mesmo com o painel fechado")}
        </ul>
        {teste && (
          <div className="rounded-2xl bg-muted/50 p-3 text-sm">
            <b>Último teste ({fDataHora(teste.em)}): </b>
            {teste.ok ? <>{teste.verified_name} · {teste.display_phone_number} · qualidade {teste.quality_rating ?? "—"} · limite {teste.messaging_limit_tier ?? "—"}</> : <span className="text-emergency"><XCircle className="inline h-4 w-4" /> {teste.erro?.titulo}</span>}
          </div>
        )}
        {st?.webhook && (
          <div className="flex flex-col gap-1 text-sm">
            <b>URL do webhook (cadastre na Meta, campo “messages”)</b>
            <div className="flex gap-2"><code className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-muted px-3 py-2">{st.webhook}</code><Btn v="outline" className="min-h-10" onClick={() => { navigator.clipboard.writeText(st.webhook!); toast.success("Copiado."); }} aria-label="Copiar URL"><Copy className="h-4 w-4" /></Btn></div>
          </div>
        )}
        {nivel >= 3 && <Btn className="self-start" onClick={testar} disabled={testando || !cfg.phone_number_id}><PlugZap className="h-4 w-4" /> {testando ? "Testando…" : "Testar conexão com a Meta"}</Btn>}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Parâmetros</h2>
        {!dono && <Aviso>Somente o dono da Central altera estes dados.</Aviso>}
        <fieldset disabled={!dono} className="grid gap-3 sm:grid-cols-2">
          <Campo id="w-p" label="Phone Number ID"><input id="w-p" className={inputCls} inputMode="numeric" value={cfg.phone_number_id ?? ""} onChange={(e) => setCfg({ ...cfg, phone_number_id: e.target.value.replace(/\D/g, "") })} /></Campo>
          <Campo id="w-w" label="WABA ID"><input id="w-w" className={inputCls} inputMode="numeric" value={cfg.waba_id ?? ""} onChange={(e) => setCfg({ ...cfg, waba_id: e.target.value.replace(/\D/g, "") })} /></Campo>
          <Campo id="w-v" label="Versão da Graph API" dica="Ex.: v21.0"><input id="w-v" className={inputCls} value={cfg.api_versao} onChange={(e) => setCfg({ ...cfg, api_versao: e.target.value })} /></Campo>
          <Campo id="w-f" label="Fuso horário padrão"><select id="w-f" className={inputCls} value={cfg.fuso} onChange={(e) => setCfg({ ...cfg, fuso: e.target.value })}>{FUSOS.map((f) => <option key={f}>{f}</option>)}</select></Campo>
          <Campo id="w-l" label="Mensagens por lote" dica="1 a 200 por rodada da fila"><input id="w-l" type="number" min={1} max={200} className={inputCls} value={cfg.lote_por_execucao} onChange={(e) => setCfg({ ...cfg, lote_por_execucao: e.target.value })} /></Campo>
          <Campo id="w-t" label="Tentativas em falha temporária" dica="1 a 5"><input id="w-t" type="number" min={1} max={5} className={inputCls} value={cfg.max_tentativas} onChange={(e) => setCfg({ ...cfg, max_tentativas: e.target.value })} /></Campo>
          <Campo id="w-cm" label="Preço por mensagem — Marketing" dica="Tabela da Meta para o Brasil; confira e atualize"><input id="w-cm" type="number" step="0.0001" className={inputCls} value={cfg.custo_marketing} onChange={(e) => setCfg({ ...cfg, custo_marketing: e.target.value })} /></Campo>
          <Campo id="w-cu" label="Preço — Utilidade"><input id="w-cu" type="number" step="0.0001" className={inputCls} value={cfg.custo_utilidade} onChange={(e) => setCfg({ ...cfg, custo_utilidade: e.target.value })} /></Campo>
          <Campo id="w-ca" label="Preço — Autenticação"><input id="w-ca" type="number" step="0.0001" className={inputCls} value={cfg.custo_autenticacao} onChange={(e) => setCfg({ ...cfg, custo_autenticacao: e.target.value })} /></Campo>
          <Campo id="w-m" label="Moeda"><select id="w-m" className={inputCls} value={cfg.moeda} onChange={(e) => setCfg({ ...cfg, moeda: e.target.value })}><option>USD</option><option>BRL</option></select></Campo>
          <Campo id="w-s" label="Palavras de descadastro" dica="Separadas por vírgula; sem diferença de acento ou maiúsculas"><input id="w-s" className={inputCls} value={cfg.palavras_saida} onChange={(e) => setCfg({ ...cfg, palavras_saida: e.target.value })} /></Campo>
          <Campo id="w-sm" label="Resposta automática ao descadastro"><textarea id="w-sm" className={textareaCls} value={cfg.mensagem_saida} onChange={(e) => setCfg({ ...cfg, mensagem_saida: e.target.value })} /></Campo>
        </fieldset>
        {dono && <Btn className="self-start" onClick={salvar}><Save className="h-4 w-4" /> Salvar</Btn>}
        <p className="text-xs text-muted-foreground">Trocar o Phone Number ID, o WABA ou a versão da API exige um novo teste de conexão antes de enviar.</p>
      </Card>

      {dono && <Operadores />}
      <Guia />
    </div>
  );
}

function Operadores() {
  const [lista, setLista] = useState<{ id: string; nome: string; email: string; nivel: string | null }[] | null>(null);
  const carregar = async () => {
    const [r, p, o] = await Promise.all([db.from("user_roles").select("user_id,role").in("role", ["admin", "equipe"]), db.from("perfis").select("id,nome_chamada,email"), db.from("wa_operadores").select("*")]);
    const ids = [...new Set([...(r.data ?? []).map((x: any) => x.user_id), ...(o.data ?? []).map((x: any) => x.user_id)])] as string[];
    setLista(ids.map((id) => {
      const pf = (p.data ?? []).find((x: any) => x.id === id);
      return { id, nome: pf?.nome_chamada ?? "—", email: pf?.email ?? "", nivel: (o.data ?? []).find((x: any) => x.user_id === id)?.nivel ?? null };
    }).sort((a, b) => Number(b.nivel === "dono") - Number(a.nivel === "dono") || Number(!!b.nivel) - Number(!!a.nivel)));
  };
  useEffect(() => { carregar(); }, []);
  async function mudar(id: string, nivel: string) {
    const { data: u } = await db.auth.getUser();
    const { error } = nivel === "nenhum"
      ? await db.from("wa_operadores").delete().eq("user_id", id)
      : await db.from("wa_operadores").upsert({ user_id: id, nivel, atualizado_por: u.user?.id, atualizado_em: new Date().toISOString() });
    error ? toast.error(error.message) : (toast.success(nivel === "nenhum" ? "Acesso retirado." : "Acesso atualizado."), carregar());
  }
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-display text-xl font-bold">Quem pode ver a Central</h2>
      <p className="text-sm text-muted-foreground">A Central é privada: só você (dono) e quem você liberar aqui têm acesso — nem outros administradores a veem. Leitura: só consulta. Editor: contatos, grupos, modelos e rascunhos. Disparo: também confirma, cancela, reagenda e reenvia campanhas. Toda mudança fica na auditoria.</p>
      {!lista ? <Carregando /> : lista.map((u) => (
        <div key={u.id} className="flex flex-wrap items-center gap-2 border-t border-border pt-2 text-sm">
          <span className="min-w-0 flex-1"><b>{u.nome}</b> <span className="text-muted-foreground">{u.email}</span></span>
          {u.nivel === "dono" ? <Chip tom="blue">Dono · acesso total</Chip> : (
            <select className={`${inputCls} min-h-10 w-auto`} value={u.nivel ?? "nenhum"} onChange={(e) => mudar(u.id, e.target.value)} aria-label={`Acesso de ${u.nome}`}>
              <option value="nenhum">Sem acesso</option><option value="leitura">Leitura</option><option value="editor">Editor</option><option value="disparo">Disparo</option>
            </select>
          )}
        </div>
      ))}
    </Card>
  );
}

function Guia() {
  return (
    <details className="card-soft p-5 text-sm">
      <summary className="cursor-pointer font-display text-lg font-bold">Como conectar o WhatsApp oficial (passo a passo)</summary>
      <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5">
        <li>No <b>Meta Business Suite</b>, verifique a empresa e crie (ou use) uma conta do <b>WhatsApp Business Platform</b> com um número que não esteja em uso no aplicativo WhatsApp comum.</li>
        <li>Em <b>developers.facebook.com</b>, crie um app do tipo Empresa e adicione o produto WhatsApp. Anote o <b>Phone Number ID</b> e o <b>WABA ID</b> e preencha acima.</li>
        <li>Em Configurações do Negócio → Usuários do sistema, crie um usuário do sistema, dê acesso ao app e à conta do WhatsApp e gere um <b>token permanente</b> com as permissões <code>whatsapp_business_messaging</code> e <code>whatsapp_business_management</code>.</li>
        <li>No Supabase (Lovable Cloud) → Edge Functions → Secrets, cadastre <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_APP_SECRET</code> (Configurações do app → Básico → Chave secreta) e <code>WHATSAPP_VERIFY_TOKEN</code> (um texto que você inventa).</li>
        <li>No app da Meta → WhatsApp → Configuração → Webhook, cole a URL acima, o mesmo <code>WHATSAPP_VERIFY_TOKEN</code> e assine o campo <b>messages</b>.</li>
        <li>Clique em <b>Testar conexão</b>. Depois crie seus modelos e envie para aprovação (ou sincronize os que já existem).</li>
        <li>Opcional: configure o agendador (pg_cron) do guia <code>docs/DISPAROS-WHATSAPP.md</code> para que as campanhas agendadas saiam mesmo com o painel fechado.</li>
      </ol>
      <Aviso tom="amber">Este módulo usa somente a API oficial. Não há automação do WhatsApp Web, simulação de cliques nem importação de participantes de grupos do WhatsApp. Os limites diários de conversas são definidos pela Meta conforme a qualidade do número.</Aviso>
    </details>
  );
}

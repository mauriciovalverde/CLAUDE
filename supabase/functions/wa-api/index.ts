// wa-api: ponte entre a Central de Disparos e a WhatsApp Cloud API. O token da Meta só existe aqui (segredo do servidor).
//   { acao: 'status' }                         → segredos configurados? última verificação         (equipe)
//   { acao: 'testar' }                         → consulta o número na Meta e marca a conexão       (admin / nível disparo)
//   { acao: 'processar' }                      → envia o próximo lote da fila                       (nível disparo ou agendador com x-cron-secret)
//   { acao: 'sincronizar_modelos' }            → traz da Meta a situação dos modelos               (editor)
//   { acao: 'enviar_modelo', id }              → envia um modelo para aprovação da Meta             (editor)
//   { acao: 'teste_envio', modelo_id, contato_id } → envia um modelo aprovado para 1 contato autorizado (nível disparo)
import { cors, graph, json, lerConfig, segredo, servico, type Config } from "../_shared/wa-server.ts";
import { contarVariaveis, erroRetentavel, extrairErro, montarPayload, valorVariavel, CAMPOS_VARIAVEIS, type ItemFila } from "../_shared/wa-core.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const LIMITE_TEMPO_MS = 45_000;     // cada execução trabalha no máximo ~45 s (limite das Edge Functions)
const CONCORRENCIA = 8;             // chamadas simultâneas à Meta (bem abaixo do limite de 80 msg/s por número)

async function nivelDe(req: Request): Promise<{ nivel: number; cron: boolean }> {
  const cronSecret = segredo("WA_CRON_SECRET");
  const cab = req.headers.get("x-cron-secret");
  if (cronSecret && cab && cab === cronSecret) return { nivel: 0, cron: true };
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return { nivel: 0, cron: false };
  const cli = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await cli.auth.getUser();
  if (!u?.user) return { nivel: 0, cron: false };
  const { data } = await servico().rpc("wa_nivel", { _uid: u.user.id });
  return { nivel: Number(data ?? 0), cron: false };
}

const credenciais = (cfg: Config) => ({
  token: !!segredo("WHATSAPP_TOKEN"), app_secret: !!segredo("WHATSAPP_APP_SECRET"), verify_token: !!segredo("WHATSAPP_VERIFY_TOKEN"),
  cron: !!segredo("WA_CRON_SECRET"), phone_number_id: !!cfg.phone_number_id, waba_id: !!cfg.waba_id,
});

async function processar(): Promise<Record<string, unknown>> {
  const db = servico();
  const cfg = await lerConfig(db);
  if (!segredo("WHATSAPP_TOKEN") || !cfg.phone_number_id || !cfg.conectado_em) {
    return { processado: false, motivo: "API do WhatsApp não configurada ou conexão não testada. Nada foi retirado da fila." };
  }
  const inicio = Date.now();
  let enviados = 0, falhas = 0, reagendados = 0, lotes = 0;
  while (Date.now() - inicio < LIMITE_TEMPO_MS) {
    const { data: lote, error } = await db.rpc("wa_proximo_lote", { _limite: cfg.lote_por_execucao });
    if (error) throw new Error(error.message);
    const itens = (lote ?? []) as (ItemFila & { tentativa: number })[];
    if (!itens.length) break;
    lotes++;
    for (let i = 0; i < itens.length; i += CONCORRENCIA) {
      await Promise.all(itens.slice(i, i + CONCORRENCIA).map(async (item) => {
        let payload: Record<string, unknown>;
        try { payload = montarPayload(item); } catch (e) {
          await db.rpc("wa_registrar_envio", { _dest: item.id, _ok: false, _wamid: null, _http: 0, _req: null, _resp: null, _erro_codigo: 100, _erro_titulo: (e as Error).message });
          falhas++; return;
        }
        const r = await graph(cfg, `${cfg.phone_number_id}/messages`, { method: "POST", body: JSON.stringify(payload) });
        const wamid = r.ok ? r.corpo?.messages?.[0]?.id ?? null : null;
        const err = r.ok ? null : extrairErro(r.corpo, r.status);
        // registro sem o telefone completo (LGPD): só os 4 últimos dígitos
        const reqLog = { ...payload, to: `***${String(payload.to).slice(-4)}` };
        await db.rpc("wa_registrar_envio", {
          _dest: item.id, _ok: !!wamid, _wamid: wamid, _http: r.status, _req: reqLog, _resp: r.corpo,
          _erro_codigo: wamid ? null : err?.codigo ?? 0, _erro_titulo: wamid ? null : err?.titulo ?? "Resposta sem identificador da mensagem",
        });
        if (wamid) enviados++; else if (err && erroRetentavel(err.codigo)) reagendados++; else falhas++;
      }));
    }
  }
  const { data: concluidas } = await db.rpc("wa_finalizar_campanhas");
  return { processado: true, lotes, enviados, falhas, reagendados, campanhas_concluidas: concluidas ?? 0, segundos: Math.round((Date.now() - inicio) / 1000) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  try {
    const { nivel, cron } = await nivelDe(req);
    const b = await req.json().catch(() => ({}));
    const acao = String(b.acao ?? "");
    const db = servico();

    if (cron) {
      if (acao !== "processar") return json({ erro: "Ação não permitida para o agendador." }, 403);
      return json(await processar());
    }
    if (nivel < 1) return json({ erro: "Acesso restrito à equipe." }, 403);

    if (acao === "status") {
      const cfg = await lerConfig(db);
      return json({ credenciais: credenciais(cfg), conectado_em: cfg.conectado_em, webhook: `${Deno.env.get("SUPABASE_URL")}/functions/v1/wa-webhook` });
    }

    if (acao === "testar") {
      if (nivel < 3) return json({ erro: "Só administradores ou quem tem nível de disparo podem testar a conexão." }, 403);
      const cfg = await lerConfig(db);
      if (!cfg.phone_number_id) return json({ ok: false, erro: "Informe o Phone Number ID nas configurações." });
      const r = await graph(cfg, `${cfg.phone_number_id}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier,name_status,code_verification_status`);
      let waba: unknown = null;
      if (r.ok && cfg.waba_id) {
        const w = await graph(cfg, `${cfg.waba_id}?fields=name,currency,timezone_id`);
        waba = w.ok ? w.corpo : extrairErro(w.corpo, w.status);
      }
      const info = r.ok ? { ...r.corpo, waba } : { erro: extrairErro(r.corpo, r.status) };
      await db.rpc("wa_marcar_conexao", { _ok: r.ok, _info: info });
      return json({ ok: r.ok, info, credenciais: credenciais(cfg) });
    }

    if (acao === "processar") {
      if (nivel < 3) return json({ erro: "Sem permissão para disparar." }, 403);
      return json(await processar());
    }

    if (acao === "sincronizar_modelos") {
      if (nivel < 2) return json({ erro: "Sem permissão." }, 403);
      const cfg = await lerConfig(db);
      if (!cfg.waba_id) return json({ ok: false, erro: "Informe o ID da conta WhatsApp Business (WABA) nas configurações." });
      const todos: unknown[] = [];
      let caminho: string | null = `${cfg.waba_id}/message_templates?fields=name,language,status,category,id,rejected_reason,components&limit=100`;
      for (let p = 0; caminho && p < 20; p++) {
        const r = await graph(cfg, caminho);
        if (!r.ok) return json({ ok: false, erro: extrairErro(r.corpo, r.status).titulo });
        todos.push(...(r.corpo?.data ?? []));
        const prox: string | undefined = r.corpo?.paging?.next;
        caminho = prox ? prox.replace(/^https:\/\/graph\.facebook\.com\/v[0-9.]+\//, "") : null;
      }
      const { data: n, error } = await db.rpc("wa_sincronizar_modelos", { _lista: todos });
      if (error) throw new Error(error.message);
      return json({ ok: true, modelos_na_meta: todos.length, atualizados: n });
    }

    if (acao === "enviar_modelo") {
      if (nivel < 2) return json({ erro: "Sem permissão." }, 403);
      const cfg = await lerConfig(db);
      if (!cfg.waba_id) return json({ ok: false, erro: "Informe o ID da conta WhatsApp Business (WABA) nas configurações." });
      const { data: m } = await db.from("wa_modelos").select("*").eq("id", b.id).single();
      if (!m) return json({ ok: false, erro: "Modelo não encontrado." });
      if (!m.nome_meta) return json({ ok: false, erro: "Defina o nome técnico do modelo (letras minúsculas, números e _)." });
      if (["imagem", "video", "documento"].includes(m.cabecalho_tipo)) {
        return json({ ok: false, erro: "Modelos com imagem, vídeo ou documento no cabeçalho exigem um arquivo de exemplo enviado à Meta. Crie esse modelo no Gerenciador do WhatsApp e use “Sincronizar com a Meta”." });
      }
      const n = contarVariaveis(m.corpo);
      const vars: string[] = m.variaveis ?? [];
      const exemplos = Array.from({ length: n }, (_v, i) => (m.exemplos?.[i] || CAMPOS_VARIAVEIS.find((c) => c.v === vars[i])?.exemplo || valorVariavel(vars[i] ?? "primeiro_nome", { nome: "Maria Souza", cidade: "Jequié", bairro: "Centro", categoria: "Liderança" })));
      const components: Record<string, unknown>[] = [];
      if (m.cabecalho_tipo === "texto" && m.cabecalho_texto) components.push({ type: "HEADER", format: "TEXT", text: m.cabecalho_texto });
      components.push({ type: "BODY", text: m.corpo, ...(n ? { example: { body_text: [exemplos] } } : {}) });
      if (m.rodape) components.push({ type: "FOOTER", text: m.rodape });
      const botoes = (m.botoes ?? []) as { tipo: string; texto: string; url?: string }[];
      if (botoes.length) components.push({ type: "BUTTONS", buttons: botoes.map((x) => x.tipo === "url" ? { type: "URL", text: x.texto, url: x.url } : { type: "QUICK_REPLY", text: x.texto }) });
      const r = await graph(cfg, `${cfg.waba_id}/message_templates`, { method: "POST", body: JSON.stringify({ name: m.nome_meta, language: m.idioma, category: m.categoria, components }) });
      if (!r.ok) return json({ ok: false, erro: extrairErro(r.corpo, r.status).titulo });
      await db.rpc("wa_modelo_enviado", { _id: m.id, _meta_id: r.corpo?.id ?? null, _status: r.corpo?.status ?? "PENDING" });
      return json({ ok: true, status: r.corpo?.status, categoria: r.corpo?.category });
    }

    if (acao === "teste_envio") {
      if (nivel < 3) return json({ erro: "Sem permissão para disparar." }, 403);
      const cfg = await lerConfig(db);
      if (!cfg.phone_number_id || !cfg.conectado_em) return json({ ok: false, erro: "Teste a conexão primeiro." });
      const [{ data: m }, { data: c }] = await Promise.all([
        db.from("wa_modelos").select("*").eq("id", b.modelo_id).single(),
        db.from("wa_contatos").select("*").eq("id", b.contato_id).single(),
      ]);
      if (!m || m.status_meta !== "aprovado") return json({ ok: false, erro: "Escolha um modelo aprovado pela Meta." });
      if (!c || c.consentimento !== "autorizado") return json({ ok: false, erro: "O teste só pode ir para um contato com consentimento autorizado." });
      const payload = montarPayload({
        id: "teste", telefone: c.telefone, contato: c,
        campanha: { tipo: "modelo", texto: null, variaveis: m.variaveis, midia_tipo: b.midia_tipo ?? "nenhuma", midia_url: b.midia_url ?? null, midia_nome: b.midia_nome ?? null },
        modelo: m,
      });
      const r = await graph(cfg, `${cfg.phone_number_id}/messages`, { method: "POST", body: JSON.stringify(payload) });
      const wamid = r.corpo?.messages?.[0]?.id ?? null;
      if (wamid) await db.rpc("wa_registrar_saida", { _telefone: c.telefone, _wamid: wamid, _texto: `[teste do modelo ${m.nome_meta}]` });
      return json(r.ok ? { ok: true, wamid } : { ok: false, erro: extrairErro(r.corpo, r.status).titulo });
    }

    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: (e as Error).message }, 500);
  }
});

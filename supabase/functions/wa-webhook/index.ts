// wa-webhook: recebe da Meta os status das mensagens (enviada, entregue, lida, falhou) e as respostas dos contatos.
// URL para cadastrar no painel da Meta (WhatsApp → Configuração → Webhook): https://<projeto>.supabase.co/functions/v1/wa-webhook
// Campo a assinar: "messages". Precisa ser publicada SEM verificação de JWT (a autenticação é a assinatura da Meta).
import { assinaturaValida, graph, lerConfig, precoCategoria, segredo, servico } from "../_shared/wa-server.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // 1) Verificação do cadastro do webhook (GET com hub.challenge)
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && !!segredo("WHATSAPP_VERIFY_TOKEN")
      && url.searchParams.get("hub.verify_token") === segredo("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  // 2) Notificações: só aceita o que vier assinado pela Meta
  const bruto = await req.text();
  if (!(await assinaturaValida(bruto, req.headers.get("x-hub-signature-256")))) {
    console.warn("wa-webhook: assinatura inválida ou WHATSAPP_APP_SECRET ausente");
    return new Response("Invalid signature", { status: 401 });
  }
  let corpo: any;
  try { corpo = JSON.parse(bruto); } catch { return new Response("Bad request", { status: 400 }); }

  const db = servico();
  const { data: ev } = await db.from("wa_webhook_eventos").insert({ payload: corpo }).select("id").single();
  const erros: string[] = [];
  try {
    const cfg = await lerConfig(db);
    for (const entry of corpo?.entry ?? []) {
      for (const ch of entry?.changes ?? []) {
        const v = ch?.value ?? {};
        // ignora eventos de outro número da mesma conta
        if (cfg.phone_number_id && v?.metadata?.phone_number_id && v.metadata.phone_number_id !== cfg.phone_number_id) continue;

        for (const s of v.statuses ?? []) {
          const e = s.errors?.[0];
          const cobravel = s.pricing?.billable !== false && !!s.pricing?.category;
          const { error } = await db.rpc("wa_webhook_status", {
            _wamid: s.id, _status: s.status, _ts: new Date(Number(s.timestamp) * 1000).toISOString(),
            _erro_codigo: e?.code ?? null, _erro_titulo: e ? `${e.title ?? e.message ?? "Erro"}${e.error_data?.details ? ` — ${e.error_data.details}` : ""}` : null,
            _custo: s.pricing ? (cobravel ? precoCategoria(cfg, s.pricing.category) : 0) : null, _categoria: s.pricing?.category ?? null,
          });
          if (error) erros.push(error.message);
        }

        const nomes = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name ?? ""]));
        for (const m of v.messages ?? []) {
          const texto = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
            ?? m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? `[${m.type}]`;
          const { data: r, error } = await db.rpc("wa_webhook_mensagem", {
            _telefone: m.from, _wamid: m.id, _tipo: m.type, _texto: texto, _contexto: m.context?.id ?? null, _nome_perfil: nomes.get(m.from) ?? null,
          });
          if (error) { erros.push(error.message); continue; }
          // confirmação do descadastro: a pessoa acabou de escrever, então a janela de 24 h está aberta (texto livre permitido)
          if (r?.descadastro && r?.mensagem_saida && cfg.phone_number_id && cfg.conectado_em) {
            const env = await graph(cfg, `${cfg.phone_number_id}/messages`, {
              method: "POST",
              body: JSON.stringify({ messaging_product: "whatsapp", to: m.from, type: "text", text: { body: r.mensagem_saida }, context: { message_id: m.id } }),
            });
            const wamid = env.corpo?.messages?.[0]?.id;
            if (wamid) await db.rpc("wa_registrar_saida", { _telefone: m.from, _wamid: wamid, _texto: r.mensagem_saida });
          }
        }
      }
    }
  } catch (e) {
    erros.push((e as Error).message);
  }
  if (ev?.id) await db.from("wa_webhook_eventos").update({ processado: erros.length === 0, erro: erros.join(" | ").slice(0, 1000) || null }).eq("id", ev.id);
  // Sempre 200 depois de validado: a Meta reenvia em caso de erro e o registro bruto fica guardado para análise.
  return new Response("OK", { status: 200 });
});

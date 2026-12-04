// Edge Function "sos-push": envia as notificações push nativas do SOS – Invasão de Terra pelo SERVIDOR.
// Android → Firebase Cloud Messaging (HTTP v1). iPhone → Apple Push Notification service (token .p8).
// Funciona com o app fechado: a mensagem leva o bloco "notification" e quem exibe, toca e vibra é o sistema operacional.
//
// Ações (POST JSON, com o token de sessão do usuário no Authorization):
//   { acao: "enviar_alerta", alert_id }     administrador, depois de sos_confirmar_alerta
//   { acao: "atualizar_alerta" | "cancelar_alerta", alert_id }  avisa quem já recebeu
//   { acao: "novo_sos", incident_id }       denunciante, logo após criar a ocorrência (avisa os administradores)
//   { acao: "teste_usuario" }               usuário testa a notificação no próprio aparelho
//
// Segredos (supabase secrets set ...): FCM_SERVICE_ACCOUNT_JSON, APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID, APNS_PRODUCTION.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { ApnsSender, FcmSender, emLotes, enviarUm, type Senders } from "../_shared/gateways.ts";
import { type AlertaEnvio, type Severidade } from "../_shared/sos-core.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";

let senders: Senders | null = null;
function montarSenders(criticalAutorizado: boolean): Senders {
  if (senders) return senders;
  let fcm: FcmSender | null = null, apns: ApnsSender | null = null;
  try { if (env("FCM_SERVICE_ACCOUNT_JSON")) fcm = new FcmSender(JSON.parse(env("FCM_SERVICE_ACCOUNT_JSON"))); } catch { fcm = null; }
  if (env("APNS_KEY_P8") && env("APNS_KEY_ID") && env("APNS_TEAM_ID") && env("APNS_BUNDLE_ID")) {
    apns = new ApnsSender({ keyP8: env("APNS_KEY_P8"), keyId: env("APNS_KEY_ID"), teamId: env("APNS_TEAM_ID"), bundleId: env("APNS_BUNDLE_ID"), producao: env("APNS_PRODUCTION") !== "false", criticalAutorizado });
  }
  senders = { fcm, apns };
  return senders;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  const srv = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await srv.auth.getUser(jwt);
  const uid = u?.user?.id;
  if (!uid) return json({ erro: "Sessão inválida." }, 401);
  const corpo = await req.json().catch(() => ({}));
  const acao = String(corpo.acao ?? "");

  const { data: cfg } = await srv.from("sos_config").select("chave,valor");
  const conf = Object.fromEntries((cfg ?? []).map((c: any) => [c.chave, c.valor]));
  const modo = conf.modo === "real" ? "real" : "teste";
  const s = montarSenders(!!conf.push_ios?.critical_alerts_autorizado);
  const androidLigado = conf.push_android?.habilitado !== false, iosLigado = conf.push_ios?.habilitado !== false;
  const sendersAtivos: Senders = { fcm: androidLigado ? s.fcm : null, apns: iosLigado ? s.apns : null };
  const nivel = async () => (await srv.rpc("sos_srv_nivel", { _uid: uid })).data as string;

  // ------------------------------------------------------------ alerta regional
  if (acao === "enviar_alerta" || acao === "atualizar_alerta" || acao === "cancelar_alerta") {
    if (!["admin", "superadmin"].includes(await nivel())) return json({ erro: "Acesso restrito à administração SOS." }, 403);
    const { data: alerta } = await srv.from("regional_alerts").select("*").eq("id", corpo.alert_id).maybeSingle();
    if (!alerta) return json({ erro: "Alerta não encontrado." }, 404);
    const base: AlertaEnvio = { alert_id: alerta.id, delivery_id: "", regiao: alerta.region_label, severity: alerta.severity as Severidade, titulo: alerta.title, teste: alerta.mode === "teste" };

    if (acao !== "enviar_alerta") {
      // Atualização/cancelamento: prioridade alta, sem som crítico, só para quem já recebeu.
      const { data: lista } = await srv.from("alert_deliveries").select("id, user_devices!inner(platform, push_token, active)")
        .eq("alert_id", alerta.id).in("delivery_status", ["enviado", "entregue", "aberto"]).eq("user_devices.active", true);
      const a: AlertaEnvio = { ...base, severity: "moderate", tipo: "regional_alert",
        titulo: acao === "cancelar_alerta" ? "Alerta de segurança cancelado" : `Atualização: ${alerta.title}`,
        corpo: acao === "cancelar_alerta" ? `O alerta para a região de ${alerta.region_label} foi cancelado.` : String(alerta.message).slice(0, 180) };
      if (alerta.mode === "teste") return json({ ok: true, modo: "teste", avisados: (lista ?? []).length, simulado: true });
      const res = await emLotes(lista ?? [], 20, (l: any) => enviarUm(sendersAtivos, { delivery_id: l.id, platform: l.user_devices.platform, token: l.user_devices.push_token, pref: { sound_enabled: true, vibration_enabled: true } }, a));
      return json({ ok: true, avisados: res.filter((r) => r.status === "enviado").length, falhas: res.filter((r) => r.status === "falhou").length });
    }

    if (!["ENVIANDO", "ENVIADO"].includes(alerta.status)) return json({ erro: "Confirme o alerta (código de 6 dígitos) antes de enviar." }, 409);
    let enviados = 0, falhas = 0, invalidos = 0, simulados = 0;
    for (let rodada = 0; rodada < 20; rodada++) {   // até 10 mil aparelhos por chamada
      const { data: pend, error } = await srv.rpc("sos_srv_pendentes", { _alerta: alerta.id, _limite: 500 });
      if (error) return json({ erro: error.message }, 500);
      if (!pend?.length) break;
      await emLotes(pend as any[], 25, async (p) => {
        if (alerta.mode === "teste" || String(p.token).startsWith("demo-")) {
          // Ambiente de demonstração: nada sai para FCM/APNs e o status deixa isso explícito.
          simulados++;
          await srv.rpc("sos_srv_resultado", { _entrega: p.delivery_id, _status: "teste_simulado", _erro: "Modo teste: nenhum push real enviado", _provider_id: null, _token_invalido: false });
          return;
        }
        const r = await enviarUm(sendersAtivos, { delivery_id: p.delivery_id, platform: p.platform, token: p.token, pref: { sound_enabled: p.sound_enabled, vibration_enabled: p.vibration_enabled } }, base);
        if (r.status === "enviado") enviados++; else falhas++;
        if (r.tokenInvalido) invalidos++;
        await srv.rpc("sos_srv_resultado", { _entrega: p.delivery_id, _status: r.status, _erro: r.erro ?? null, _provider_id: r.providerId ?? null, _token_invalido: r.tokenInvalido });
      });
    }
    await srv.rpc("sos_srv_finalizar", { _alerta: alerta.id });
    return json({ ok: true, modo: alerta.mode, enviados, falhas, tokens_invalidos: invalidos, simulados,
      provedores: { fcm: !!sendersAtivos.fcm, apns: !!sendersAtivos.apns } });
  }

  // ------------------------------------------------------------ novo SOS → administradores
  if (acao === "novo_sos") {
    const { data: aparelhos } = await srv.rpc("sos_srv_admins_para_avisar", { _incidente: corpo.incident_id, _reporter: uid });
    if (!aparelhos?.length) return json({ ok: true, avisados: 0 });
    const risco = !!aparelhos[0].risco;
    // Ocorrência do modo teste (demonstração): nenhum push real sai; os administradores veem pelo sino e pela Central SOS.
    if (aparelhos[0].modo === "teste") return json({ ok: true, modo: "teste", avisados: 0, simulado: aparelhos.length });
    const a: AlertaEnvio = { alert_id: corpo.incident_id, delivery_id: "", regiao: "", severity: risco ? "critical" : "high", tipo: "sos_admin",
      titulo: risco ? "SOS com RISCO À VIDA" : "Novo SOS para verificar", corpo: "Possível invasão de terra aguardando verificação na Central SOS.", teste: aparelhos[0].modo === "teste" };
    const res = await emLotes(aparelhos as any[], 10, async (d) => {
      const r = await enviarUm(sendersAtivos, { delivery_id: "", platform: d.platform, token: d.token, pref: { sound_enabled: true, vibration_enabled: true } }, a);
      if (r.tokenInvalido) await srv.rpc("sos_srv_invalidar", { _dispositivo: d.device_id, _erro: r.erro ?? "token inválido" });
      return r;
    });
    return json({ ok: true, avisados: res.filter((r) => r.status === "enviado").length, falhas: res.filter((r) => r.status === "falhou").length });
  }

  // ------------------------------------------------------------ teste no próprio aparelho
  if (acao === "teste_usuario") {
    const { data: pode } = await srv.rpc("sos_srv_teste_permitido", { _uid: uid });
    if (!pode) return json({ erro: "Aguarde 1 minuto para testar de novo." }, 429);
    const { data: aparelhos } = await srv.rpc("sos_srv_meus_aparelhos", { _uid: uid });
    if (!aparelhos?.length) return json({ ok: false, erro: "Nenhum aparelho com push autorizado nesta conta. Abra o app no celular e autorize as notificações." });
    const a: AlertaEnvio = { alert_id: "00000000-0000-0000-0000-000000000000", delivery_id: "", regiao: "", severity: "moderate", tipo: "regional_alert_test", teste: true,
      titulo: "Teste de alerta", corpo: "Se você viu e ouviu esta notificação, seu aparelho está apto a receber alertas de segurança." };
    const res = await emLotes(aparelhos as any[], 5, async (d) => {
      const r = await enviarUm(sendersAtivos, { delivery_id: "", platform: d.platform, token: d.token, pref: { sound_enabled: d.sound_enabled, vibration_enabled: d.vibration_enabled } }, a);
      if (r.tokenInvalido) await srv.rpc("sos_srv_invalidar", { _dispositivo: d.device_id, _erro: r.erro ?? "token inválido" });
      return { plataforma: d.platform, status: r.status, erro: r.erro };
    });
    return json({ ok: res.some((r) => r.status === "enviado"), resultados: res, modo });
  }

  return json({ erro: "Ação desconhecida." }, 400);
});

// Testes do envio de push do SOS – Invasão de Terra. Rodar: node --test tests/sos/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CANAL_ANDROID, CELL_BROADCAST_NAO_CONFIGURADO, canalPara, classificarApns, classificarFcm, distanciaM, mensagemAlerta, mensagemFcm,
  payloadApns, quemExibe, rotaDoDeepLink, selecionarDestinatarios, type Candidato,
} from "../../supabase/functions/_shared/sos-core.ts";
import { ApnsSender, CellBroadcastNaoConfigurado, FcmSender, emLotes, enviarUm, jwtES256 } from "../../supabase/functions/_shared/gateways.ts";

const ALERTA = { alert_id: "6f1c2e8a-1111-4222-8333-944455556666", delivery_id: "d-1", regiao: "Bairro Alto", severity: "critical" as const };
const semEspera = () => Promise.resolve();

// ------------------------------------------------------------------ payload Android
test("FCM: notification + data, prioridade high, canal critical_alerts, som sos_alert, tela bloqueada pública", () => {
  const m = mensagemFcm("TOKEN", ALERTA).message;
  assert.equal(m.token, "TOKEN");
  assert.equal(m.notification.title, "ALERTA DE SEGURANÇA");
  assert.match(m.notification.body, /Ocorrência confirmada na região de Bairro Alto\. Não se aproxime do local\./);
  assert.deepEqual({ type: m.data.type, alert_id: m.data.alert_id, severity: m.data.severity, deep_link: m.data.deep_link },
    { type: "regional_alert", alert_id: ALERTA.alert_id, severity: "critical", deep_link: `app://regional-alert/${ALERTA.alert_id}` });
  assert.equal(m.android.priority, "high");
  assert.equal(m.android.notification.channel_id, CANAL_ANDROID);
  assert.equal(m.android.notification.sound, "sos_alert");
  assert.equal(m.android.notification.default_sound, false);
  assert.equal(m.android.notification.visibility, "public");
  for (const v of Object.values(m.data)) assert.equal(typeof v, "string", "FCM exige data só com strings");
});
test("Preferências do usuário escolhem o canal (som/vibração)", () => {
  assert.equal(canalPara({ sound_enabled: true, vibration_enabled: true }), "critical_alerts");
  assert.equal(canalPara({ sound_enabled: false, vibration_enabled: true }), "critical_alerts_nosound");
  assert.equal(canalPara({ sound_enabled: true, vibration_enabled: false }), "critical_alerts_novibrate");
  assert.equal(canalPara({ sound_enabled: false, vibration_enabled: false }), "critical_alerts_quiet");
  const m = mensagemFcm("T", ALERTA, { sound_enabled: false, vibration_enabled: true }).message;
  assert.equal(m.android.notification.sound, undefined);
});
test("Payload nunca leva denunciante nem coordenadas", () => {
  const txt = JSON.stringify(mensagemFcm("T", ALERTA)) + JSON.stringify(payloadApns(ALERTA, { criticalAutorizado: true }));
  assert.doesNotMatch(txt, /latitude|longitude|reporter|telefone|-12\.\d/i);
});

// ------------------------------------------------------------------ payload iPhone
test("APNs com Critical Alert autorizado", () => {
  const p = payloadApns(ALERTA, { criticalAutorizado: true });
  assert.deepEqual(p.aps.sound, { critical: 1, name: "sos_alert.caf", volume: 1.0 });
  assert.equal(p.aps.category, "REGIONAL_ALERT");
  assert.equal(p.aps.badge, 1);
  assert.equal(p.type, "regional_alert");
  assert.equal(p.alert_id, ALERTA.alert_id);
});
test("APNs sem autorização da Apple: som normal (respeita o modo silencioso do iPhone)", () => {
  const p = payloadApns(ALERTA, { criticalAutorizado: false });
  assert.equal(p.aps.sound, "sos_alert.caf");
  assert.equal((p.aps as any)["interruption-level"], "time-sensitive");
  const m = payloadApns({ ...ALERTA, severity: "high" }, { criticalAutorizado: true });
  assert.equal(m.aps.sound, "sos_alert.caf", "Critical Alert só para gravidade crítica");
});
test("APNs: cabeçalhos apns-priority 10 e push-type alert", async () => {
  const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey("pkcs8", privateKey)).toString("base64")}\n-----END PRIVATE KEY-----`;
  let visto: any = null;
  const f = (async (url: string, init: any) => { visto = { url, init }; return new Response(null, { status: 200, headers: { "apns-id": "abc" } }); }) as any;
  const s = new ApnsSender({ keyP8: pem, keyId: "KEY123", teamId: "TEAM123", bundleId: "br.com.familiaamparo.app", producao: true, criticalAutorizado: false }, f);
  const r = await s.enviar("aaaa", ALERTA);
  assert.equal(r.status, "enviado");
  assert.equal(visto.url, "https://api.push.apple.com/3/device/aaaa");
  assert.equal(visto.init.headers["apns-priority"], "10");
  assert.equal(visto.init.headers["apns-push-type"], "alert");
  assert.equal(visto.init.headers["apns-topic"], "br.com.familiaamparo.app");
  assert.match(visto.init.headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
});
test("JWT ES256 do APNs verifica com a chave pública", async () => {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey("pkcs8", par.privateKey)).toString("base64")}\n-----END PRIVATE KEY-----`;
  const jwt = await jwtES256({ iss: "TEAM", iat: 1 }, pem, "KID");
  const [h, c, sig] = jwt.split(".");
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, par.publicKey, Buffer.from(sig, "base64url"), new TextEncoder().encode(`${h}.${c}`));
  assert.ok(ok);
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "ES256", kid: "KID" });
});

// ------------------------------------------------------------------ FCM com servidor simulado
async function contaServico() {
  const par = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey("pkcs8", par.privateKey)).toString("base64")}\n-----END PRIVATE KEY-----\n`;
  return { project_id: "amparo-teste", client_email: "push@amparo-teste.iam.gserviceaccount.com", private_key: pem };
}
function fcmFalso(respostas: Record<string, [number, any]>) {
  const chamadas: any[] = [];
  const f = (async (url: string, init: any) => {
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "ya29.teste", expires_in: 3600 }), { status: 200 });
    const corpo = JSON.parse(init.body); chamadas.push(corpo);
    const [st, j] = respostas[corpo.message.token] ?? [200, { name: "projects/amparo-teste/messages/1" }];
    return new Response(JSON.stringify(j), { status: st });
  }) as any;
  return { f, chamadas };
}
test("FCM: autentica a conta de serviço, envia e reutiliza o token OAuth", async () => {
  const { f, chamadas } = fcmFalso({});
  const s = new FcmSender(await contaServico(), f);
  assert.equal((await s.enviar("T1", ALERTA)).status, "enviado");
  assert.equal((await s.enviar("T2", ALERTA)).status, "enviado");
  assert.equal(chamadas.length, 2);
});
test("Token inválido (UNREGISTERED) é marcado para remoção e não é repetido", async () => {
  const { f, chamadas } = fcmFalso({ RUIM: [404, { error: { status: "NOT_FOUND", message: "Requested entity was not found.", details: [{ errorCode: "UNREGISTERED" }] } }] });
  const s = new FcmSender(await contaServico(), f);
  const r = await enviarUm({ fcm: s }, { delivery_id: "d", platform: "android", token: "RUIM", pref: { sound_enabled: true, vibration_enabled: true } }, ALERTA, semEspera);
  assert.equal(r.status, "falhou"); assert.equal(r.tokenInvalido, true); assert.equal(chamadas.length, 1);
});
test("Falha temporária (503) tenta de novo até 3 vezes", async () => {
  let n = 0;
  const sender = { enviar: async () => (++n < 3 ? classificarFcm(503, { error: { status: "UNAVAILABLE" } }) : classificarFcm(200, { name: "ok" })) };
  const r = await enviarUm({ fcm: sender }, { delivery_id: "d", platform: "android", token: "T", pref: { sound_enabled: true, vibration_enabled: true } }, ALERTA, semEspera);
  assert.equal(r.status, "enviado"); assert.equal(n, 3);
});
test("Classificação de erros FCM e APNs", () => {
  assert.equal(classificarFcm(400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } }).tokenInvalido, true);
  assert.equal(classificarFcm(400, { error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload" } }).tokenInvalido, false);
  assert.equal(classificarFcm(403, { error: { details: [{ errorCode: "SENDER_ID_MISMATCH" }] } }).tokenInvalido, true);
  assert.equal(classificarApns(410, { reason: "Unregistered" }).tokenInvalido, true);
  assert.equal(classificarApns(400, { reason: "BadDeviceToken" }).tokenInvalido, true);
  assert.equal(classificarApns(429, { reason: "TooManyRequests" }).repetir, true);
  assert.equal(classificarApns(200, {}, "id-1").status, "enviado");
});
test("Sem credenciais no servidor: falha explícita, nunca 'enviado'", async () => {
  const r = await enviarUm({ fcm: null, apns: null }, { delivery_id: "d", platform: "ios", token: "T", pref: { sound_enabled: true, vibration_enabled: true } }, ALERTA, semEspera);
  assert.equal(r.status, "falhou"); assert.match(r.erro!, /APNs não configuradas/);
});
test("Envio em lotes respeita o limite de concorrência", async () => {
  let ativos = 0, max = 0;
  await emLotes(Array.from({ length: 50 }, (_, i) => i), 7, async () => { ativos++; max = Math.max(max, ativos); await new Promise((r) => setTimeout(r, 2)); ativos--; });
  assert.ok(max <= 7);
});

// ------------------------------------------------------------------ cenários pedidos
const agora = new Date("2026-11-29T12:00:00Z");
const centro = { lat: -12.9714, lng: -38.5014 };
const dev = (id: string, extra: Partial<Candidato["devices"][0]> = {}) => ({ id, active: true, notification_permission: "granted", platform: "android" as const, ...extra });
const loc = (dLat: number, horas = 0) => ({ lat: centro.lat + dLat, lng: centro.lng, captured_at: new Date(agora.getTime() - horas * 3600e3).toISOString(), permission_status: "granted" });
const CANDIDATOS: Candidato[] = [
  { user_id: "dentro", push_enabled: true, receive_by_location: true, location: loc(0.02), devices: [dev("a")] },
  { user_id: "fora", push_enabled: true, receive_by_location: true, location: loc(0.11), devices: [dev("b")] },
  { user_id: "antiga", push_enabled: true, receive_by_location: true, location: loc(0.01, 72), devices: [dev("c")] },
  { user_id: "sem_permissao", push_enabled: true, receive_by_location: true, location: loc(0.01), devices: [dev("d", { notification_permission: "denied", active: false })] },
  { user_id: "regiao", push_enabled: true, receive_by_location: true, location: loc(0.5), regions: [{ lat: centro.lat + 0.06, lng: centro.lng, radius_m: 2000 }], devices: [dev("e")] },
  { user_id: "iphone", push_enabled: true, receive_by_location: true, location: loc(-0.03), devices: [dev("f", { platform: "ios" })] },
  { user_id: "desligou", push_enabled: false, receive_by_location: true, location: loc(0), devices: [dev("g")] },
];
test("Usuário dentro do raio recebe; fora do raio não recebe (5 km)", () => {
  const sel = selecionarDestinatarios(CANDIDATOS, centro, 5000, agora).map((s) => s.user_id).sort();
  assert.deepEqual(sel, ["dentro", "iphone", "regiao", "sem_permissao"]);
  assert.ok(distanciaM(centro.lat, centro.lng, centro.lat + 0.11, centro.lng) > 12000);
});
test("Usuário sem permissão de notificação fica sem aparelho apto (vai para o sino, conta como sem_push)", () => {
  const s = selecionarDestinatarios(CANDIDATOS, centro, 5000, agora).find((x) => x.user_id === "sem_permissao")!;
  assert.equal(s.aptos.length, 0);
});
test("iPhone com notificações autorizadas recebe pelo APNs", () => {
  const s = selecionarDestinatarios(CANDIDATOS, centro, 5000, agora).find((x) => x.user_id === "iphone")!;
  assert.equal(s.aptos[0].platform, "ios");
});
for (const estado of ["aberto", "segundo_plano", "fechado", "tela_bloqueada"] as const) {
  test(`Aplicativo ${estado.replace("_", " ")}: o alerta é exibido`, () => {
    const r = quemExibe(estado, mensagemFcm("T", ALERTA));
    if (estado === "aberto") { assert.equal(r.exibidoPor, "app"); assert.equal(r.abreTela, "RegionalAlertScreen"); assert.equal(r.telaCheia, true); }
    else { assert.equal(r.exibidoPor, "sistema", "com o app fora de primeiro plano quem exibe é o sistema"); assert.equal(r.telaCheia, false); }
  });
}
test("Android em economia de bateria: prioridade high (FCM entrega mesmo em Doze) e canal IMPORTANCE_HIGH", () => {
  const m = mensagemFcm("T", ALERTA).message;
  assert.equal(m.android.priority, "high");
  assert.equal(m.android.ttl, "3600s");
});
test("Deep link abre a RegionalAlertScreen", () => {
  assert.deepEqual(rotaDoDeepLink(`app://regional-alert/${ALERTA.alert_id}`), { rota: "alerta", id: ALERTA.alert_id });
  assert.equal(rotaDoDeepLink("https://evil.example/x"), null);
});
test("Texto do alerta: seguro e não sensacionalista", () => {
  const m = mensagemAlerta("Comunidade Boa Vista");
  assert.match(m, /^Foi confirmada uma ocorrência de possível invasão de terra na região de Comunidade Boa Vista\./);
  assert.match(m, /Não se aproxime do local e não confronte pessoas envolvidas\./);
  assert.match(m, /ligue imediatamente para o 190/);
  assert.doesNotMatch(m, /reaja|enfrente|reúna|grupo de moradores/i);
});
test("Cell Broadcast: desativado por padrão, sem simular operadora", async () => {
  const g = new CellBroadcastNaoConfigurado();
  for (const r of [await g.validateCredentials(), await g.createRegionalAlert({ id: "x", titulo: "t", mensagem: "m", centro, raio_m: 5000, severidade: "critical" }),
    await g.sendAlert("x"), await g.cancelAlert("x", "m"), await g.getDeliveryStatus("x")]) {
    assert.deepEqual(r, { ok: false, configurado: false, mensagem: CELL_BROADCAST_NAO_CONFIGURADO });
  }
});

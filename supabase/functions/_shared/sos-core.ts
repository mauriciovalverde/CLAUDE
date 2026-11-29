// SOS – Invasão de Terra: regras puras compartilhadas entre o app (Vite), a Edge Function (Deno) e os testes (Node).
// Sem dependências externas e sem APIs específicas de plataforma.

export type Plataforma = "android" | "ios" | "web";
export type Severidade = "critical" | "high" | "moderate";
export type Preferencias = { sound_enabled: boolean; vibration_enabled: boolean };

export const RAIOS_KM = [1, 3, 5, 10, 25] as const;
export const RAIO_MIN_M = 200;
export const RAIO_MAX_M = 100_000;
export const CANAL_ANDROID = "critical_alerts";
export const SOM = "sos_alert";
export const SOM_IOS = "sos_alert.caf";

/** Canais Android criados no aparelho. O som e a vibração de um canal não mudam depois de criado (regra do Android 8+),
 *  por isso a preferência do usuário escolhe o canal. O canal principal é o critical_alerts. */
export const CANAIS_ANDROID = [
  { id: "critical_alerts", nome: "Alertas de segurança", som: true, vibra: true },
  { id: "critical_alerts_nosound", nome: "Alertas de segurança (sem som)", som: false, vibra: true },
  { id: "critical_alerts_novibrate", nome: "Alertas de segurança (sem vibração)", som: true, vibra: false },
  { id: "critical_alerts_quiet", nome: "Alertas de segurança (silencioso)", som: false, vibra: false },
  { id: "sos_admin", nome: "Central SOS (administração)", som: true, vibra: true },
] as const;

export function canalPara(p: Preferencias): string {
  if (p.sound_enabled && p.vibration_enabled) return "critical_alerts";
  if (!p.sound_enabled && p.vibration_enabled) return "critical_alerts_nosound";
  if (p.sound_enabled && !p.vibration_enabled) return "critical_alerts_novibrate";
  return "critical_alerts_quiet";
}

// ------------------------------------------------------------------ geografia (o cálculo oficial roda no banco; este espelha para prévia e testes)
const R_TERRA = 6_371_008.8;
const rad = (g: number) => (g * Math.PI) / 180;
export function distanciaM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_TERRA * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function raioValido(m: number) { return Number.isFinite(m) && m >= RAIO_MIN_M && m <= RAIO_MAX_M; }

export type Candidato = {
  user_id: string;
  push_enabled: boolean;
  receive_by_location: boolean;
  location?: { lat: number; lng: number; captured_at: string; permission_status: string } | null;
  regions?: { lat: number; lng: number; radius_m: number }[];
  devices: { id: string; active: boolean; notification_permission: string; platform: Plataforma }[];
};
/** Espelho da regra do servidor (função _sos_destinatarios): quem recebe o alerta. */
export function selecionarDestinatarios(cands: Candidato[], centro: { lat: number; lng: number }, raioM: number, agora: Date, maxHoras = 24) {
  const limite = agora.getTime() - maxHoras * 3600_000;
  return cands.filter((c) => {
    if (!c.push_enabled) return false;
    const pelaLocal = !!(c.receive_by_location && c.location && c.location.permission_status === "granted"
      && Date.parse(c.location.captured_at) >= limite && distanciaM(c.location.lat, c.location.lng, centro.lat, centro.lng) <= raioM);
    const pelaRegiao = (c.regions ?? []).some((r) => distanciaM(r.lat, r.lng, centro.lat, centro.lng) <= r.radius_m + raioM);
    return pelaLocal || pelaRegiao;
  }).map((c) => ({ ...c, aptos: c.devices.filter((d) => d.active && d.notification_permission === "granted" && d.platform !== "web") }));
}

// ------------------------------------------------------------------ textos
export const TITULO_ALERTA = "ALERTA DE SEGURANÇA";
export const ROTULO_PENDENTE = "Possível invasão de terra";
export const ROTULO_CONFIRMADA = "Ocorrência confirmada pela administração do sistema";
export const MSG_RECEBIDO = "Seu pedido de ajuda foi recebido e encaminhado para análise. Se houver risco imediato à vida, ligue também para o 190.";
export const CELL_BROADCAST_NAO_CONFIGURADO = "Cell Broadcast não configurado. O alerta será enviado somente aos usuários cadastrados no aplicativo.";

export function mensagemAlerta(regiao: string) {
  const r = regiao.trim() || "sua região";
  return `Foi confirmada uma ocorrência de possível invasão de terra na região de ${r}.\n\nNão se aproxime do local e não confronte pessoas envolvidas.\n\nEm caso de ameaça, violência ou risco à vida, ligue imediatamente para o 190.\n\nAcompanhe apenas as orientações oficiais.`;
}
export const INSTRUCOES_SEGURANCA = [
  "Não se aproxime do local.",
  "Não confronte, não persiga e não forme grupos.",
  "Mantenha portas fechadas e crianças por perto.",
  "Em caso de ameaça, violência ou risco à vida, ligue 190.",
  "Acompanhe apenas as orientações oficiais.",
];
/** Corpo curto da notificação (bandeja do sistema). Nunca leva dados do denunciante nem coordenadas. */
export function corpoNotificacao(regiao: string) {
  return `Ocorrência confirmada na região de ${regiao.trim() || "sua região"}. Não se aproxime do local.`;
}

// ------------------------------------------------------------------ payloads
export type AlertaEnvio = { alert_id: string; delivery_id: string; regiao: string; severity: Severidade; titulo?: string; corpo?: string; teste?: boolean; tipo?: string };

/** Mensagem FCM HTTP v1: notification + data, prioridade alta, canal critical_alerts, som sos_alert, visível na tela bloqueada. */
export function mensagemFcm(token: string, a: AlertaEnvio, pref: Preferencias = { sound_enabled: true, vibration_enabled: true }) {
  const tipo = a.tipo ?? "regional_alert";
  const canal = tipo === "sos_admin" ? "sos_admin" : canalPara(pref);
  const comSom = tipo === "sos_admin" || pref.sound_enabled;
  const titulo = (a.teste ? "[TESTE] " : "") + (a.titulo ?? TITULO_ALERTA);
  return {
    message: {
      token,
      notification: { title: titulo, body: a.corpo ?? corpoNotificacao(a.regiao) },
      data: {
        type: tipo, alert_id: a.alert_id, delivery_id: a.delivery_id, severity: a.severity,
        deep_link: tipo === "sos_admin" ? `app://central-sos/${a.alert_id}` : `app://regional-alert/${a.alert_id}`,
        test: a.teste ? "1" : "0",
      },
      android: {
        priority: "high",
        ttl: "3600s",
        notification: {
          channel_id: canal,
          ...(comSom ? { sound: SOM } : {}),
          default_sound: false,
          default_vibrate_timings: pref.vibration_enabled || tipo === "sos_admin",
          visibility: "public",
          notification_priority: "PRIORITY_MAX",
          tag: `alert-${a.alert_id}`,
        },
      },
    },
  };
}

/** Payload APNs. Critical Alert só quando a Apple autorizou o app (entitlement) e a severidade é crítica. */
export function payloadApns(a: AlertaEnvio, opts: { criticalAutorizado: boolean; pref?: Preferencias }) {
  const pref = opts.pref ?? { sound_enabled: true, vibration_enabled: true };
  const tipo = a.tipo ?? "regional_alert";
  const critico = opts.criticalAutorizado && a.severity === "critical" && tipo === "regional_alert";
  const som = critico ? { critical: 1, name: SOM_IOS, volume: 1.0 } : pref.sound_enabled || tipo === "sos_admin" ? SOM_IOS : undefined;
  const titulo = (a.teste ? "[TESTE] " : "") + (a.titulo ?? TITULO_ALERTA);
  return {
    aps: {
      alert: { title: titulo, body: a.corpo ?? corpoNotificacao(a.regiao) },
      ...(som !== undefined ? { sound: som } : {}),
      badge: 1,
      category: tipo === "sos_admin" ? "SOS_ADMIN" : "REGIONAL_ALERT",
      ...(critico ? {} : { "interruption-level": "time-sensitive" }),
    },
    type: tipo,
    alert_id: a.alert_id,
    delivery_id: a.delivery_id,
    severity: a.severity,
  };
}
export const cabecalhosApns = (topic: string) => ({ "apns-push-type": "alert", "apns-priority": "10", "apns-topic": topic, "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600) });

// ------------------------------------------------------------------ respostas dos provedores
export type Resultado = { status: "enviado" | "falhou"; tokenInvalido: boolean; repetir: boolean; erro?: string; providerId?: string };

export function classificarFcm(http: number, corpo: any): Resultado {
  if (http >= 200 && http < 300) return { status: "enviado", tokenInvalido: false, repetir: false, providerId: corpo?.name };
  const e = corpo?.error ?? {};
  const codigo: string = (e.details ?? []).map((d: any) => d?.errorCode).find(Boolean) ?? e.status ?? "";
  const msg = `${http} ${codigo} ${e.message ?? ""}`.trim();
  const invalido = codigo === "UNREGISTERED" || http === 404 || codigo === "SENDER_ID_MISMATCH"
    || (codigo === "INVALID_ARGUMENT" && /registration token|not a valid FCM/i.test(e.message ?? ""));
  const repetir = !invalido && (http === 429 || http >= 500 || codigo === "UNAVAILABLE" || codigo === "INTERNAL" || codigo === "QUOTA_EXCEEDED");
  return { status: "falhou", tokenInvalido: invalido, repetir, erro: msg.slice(0, 300) };
}

export function classificarApns(http: number, corpo: any, apnsId?: string | null): Resultado {
  if (http === 200) return { status: "enviado", tokenInvalido: false, repetir: false, providerId: apnsId ?? undefined };
  const motivo: string = corpo?.reason ?? "";
  const invalido = http === 410 || ["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic", "ExpiredToken"].includes(motivo);
  const repetir = !invalido && (http === 429 || http >= 500 || motivo === "TooManyRequests" || motivo === "ServiceUnavailable" || motivo === "InternalServerError");
  return { status: "falhou", tokenInvalido: invalido, repetir, erro: `${http} ${motivo}`.trim().slice(0, 300) };
}

// ------------------------------------------------------------------ comportamento no aparelho
export type EstadoApp = "aberto" | "segundo_plano" | "fechado" | "tela_bloqueada";
/** Quem mostra o alerta em cada estado. Com o app fora de primeiro plano quem exibe, toca e vibra é o sistema operacional
 *  (a mensagem leva o bloco "notification"); com o app aberto, o app abre a tela de alerta em destaque. */
export function quemExibe(estado: EstadoApp, payload: ReturnType<typeof mensagemFcm>) {
  const temNotificacao = !!payload.message.notification?.title;
  if (estado === "aberto") return { exibidoPor: "app", abreTela: "RegionalAlertScreen" as const, telaCheia: payload.message.data.severity === "critical" };
  return { exibidoPor: temNotificacao ? "sistema" : "nada", abreTela: temNotificacao ? "ao tocar" : null, telaCheia: false };
}
/** Converte o deep link da notificação em rota do app. */
export function rotaDoDeepLink(link?: string | null): { rota: "alerta" | "central"; id: string } | null {
  const m = (link ?? "").match(/^app:\/\/(regional-alert|central-sos)\/([0-9a-f-]{36})$/i);
  return m ? { rota: m[1] === "central-sos" ? "central" : "alerta", id: m[2] } : null;
}

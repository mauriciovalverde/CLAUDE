// Push nativo (FCM no Android, APNs no iPhone) pelo plugin @capacitor/push-notifications.
// O app NÃO toca o alerta sozinho: quem exibe a notificação com o app fechado, em segundo plano ou com a tela bloqueada
// é o sistema operacional, porque o servidor envia a mensagem com o bloco "notification".
// Este arquivo só: pede permissão, cria os canais Android, registra o token no servidor, informa entrega/abertura e abre a tela.
import { Capacitor } from "@capacitor/core";
import { CANAIS_ANDROID, SOM, rotaDoDeepLink } from "../../supabase/functions/_shared/sos-core.ts";
import { db } from "@/lib/dados";

export const ehNativo = () => Capacitor.isNativePlatform();
export const plataforma = () => Capacitor.getPlatform() as "android" | "ios" | "web";
/** No Android o push só funciona quando o APK foi gerado com o google-services.json (segredo do CI). */
const pushAndroidConfigurado = () => import.meta.env.VITE_PUSH_ANDROID === "1";

export type Navegar = (destino: { rota: "alerta" | "central"; id: string; emPrimeiroPlano: boolean; critico: boolean }) => void;
let iniciado = false;
let dispositivoId: string | null = null;

async function plugin() { return (await import("@capacitor/push-notifications")).PushNotifications; }

export async function estadoPermissao(): Promise<"granted" | "denied" | "prompt" | "indisponivel"> {
  if (!ehNativo()) return "indisponivel";
  if (plataforma() === "android" && !pushAndroidConfigurado()) return "indisponivel";
  const P = await plugin();
  const s = await P.checkPermissions();
  return s.receive === "granted" ? "granted" : s.receive === "denied" ? "denied" : "prompt";
}

async function criarCanais() {
  if (plataforma() !== "android") return;
  const P = await plugin();
  for (const c of CANAIS_ANDROID) {
    // importance 4 = NotificationManager.IMPORTANCE_HIGH · visibility 1 = VISIBILITY_PUBLIC (conteúdo na tela bloqueada)
    await P.createChannel({ id: c.id, name: c.nome, description: "Alertas de segurança confirmados pela administração do AMPARO.",
      importance: 4, visibility: 1, vibration: c.vibra, lights: true, lightColor: "#E92E35", ...(c.som ? { sound: `${SOM}.wav` } : {}) });
  }
}

async function marcar(alerta: string, evento: "entregue" | "aberto", entrega?: string) {
  if (!/^[0-9a-f-]{36}$/i.test(alerta) || alerta.startsWith("00000000")) return;
  try { await db.rpc("sos_marcar_entrega", { _alerta: alerta, _evento: evento, _entrega: entrega && /^[0-9a-f-]{36}$/i.test(entrega) ? entrega : null }); } catch { /* sem conexão */ }
}

/** Notificações que estão na bandeja: o sistema já entregou — registra "entregue" ao abrir o app. */
async function sincronizarBandeja() {
  try {
    const P = await plugin();
    const { notifications } = await P.getDeliveredNotifications();
    for (const n of notifications) {
      const d: any = n.data ?? {};
      if (d.type === "regional_alert" && d.alert_id) await marcar(d.alert_id, "entregue", d.delivery_id);
    }
  } catch { /* plataforma sem suporte */ }
}

/** Pede a permissão (Android 13+: POST_NOTIFICATIONS; iPhone: alerta/som/badge) e registra o aparelho. */
export async function pedirPermissaoERegistrar(): Promise<"granted" | "denied" | "prompt" | "indisponivel"> {
  if (!ehNativo() || (plataforma() === "android" && !pushAndroidConfigurado())) return "indisponivel";
  const P = await plugin();
  let s = await P.checkPermissions();
  if (s.receive === "prompt" || s.receive === "prompt-with-rationale") s = await P.requestPermissions();
  if (s.receive !== "granted") {
    try { const { data } = await db.rpc("sos_registrar_dispositivo", { _plataforma: plataforma(), _token: null, _permissao: "denied" }); dispositivoId = data; } catch { /* offline */ }
    return "denied";
  }
  await criarCanais();
  await P.register();   // o token chega no evento "registration"
  return "granted";
}

export async function iniciarPushNativo(navegar: Navegar) {
  if (iniciado || !ehNativo() || (plataforma() === "android" && !pushAndroidConfigurado())) return;
  iniciado = true;
  const P = await plugin();
  await P.addListener("registration", async ({ value }) => {
    try {
      const { data } = await db.rpc("sos_registrar_dispositivo", { _plataforma: plataforma(), _token: value, _permissao: "granted",
        _app_versao: String(import.meta.env.VITE_APP_VERSION ?? "web"), _os_versao: navigator.userAgent.match(/(Android|OS) [\d._]+/)?.[0] ?? null, _critical: false });
      dispositivoId = data;
    } catch { /* tenta de novo na próxima abertura */ }
  });
  await P.addListener("registrationError", (e) => console.warn("Push: falha no registro", e?.error));
  // App ABERTO: o sistema não mostra a bandeja por padrão → o app abre a tela de alerta em destaque.
  await P.addListener("pushNotificationReceived", async (n) => {
    const d: any = n.data ?? {};
    if (d.type === "regional_alert") await marcar(d.alert_id, "entregue", d.delivery_id);
    const r = rotaDoDeepLink(d.deep_link);
    if (r) navegar({ ...r, emPrimeiroPlano: true, critico: d.severity === "critical" });
  });
  // Toque na notificação (app em segundo plano, fechado ou tela bloqueada): abre direto a tela correspondente.
  await P.addListener("pushNotificationActionPerformed", async ({ notification }) => {
    const d: any = notification.data ?? {};
    if (d.type === "regional_alert") await marcar(d.alert_id, "aberto", d.delivery_id);
    const r = rotaDoDeepLink(d.deep_link);
    if (r) navegar({ ...r, emPrimeiroPlano: false, critico: d.severity === "critical" });
  });
  const s = await P.checkPermissions();
  if (s.receive === "granted") { await criarCanais(); await P.register(); }
  await sincronizarBandeja();
}

export async function atualizarPermissaoNoServidor() {
  const s = await estadoPermissao();
  if (dispositivoId && s !== "indisponivel") { try { await db.rpc("sos_atualizar_permissao", { _dispositivo: dispositivoId, _permissao: s }); } catch { /* offline */ } }
  return s;
}

/** Localização recente (só quando a pessoa permitiu): usada no servidor para saber quem está dentro do raio.
 *  Não roda em segundo plano — a localização vale a partir da última vez que o app foi aberto. */
export async function enviarLocalizacao(forcar = false): Promise<"granted" | "denied" | "indisponivel"> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return "indisponivel";
  try {
    const perm = await (navigator as any).permissions?.query?.({ name: "geolocation" });
    if (perm && perm.state === "denied") { await db.rpc("sos_atualizar_localizacao", { _lat: null, _lng: null, _precisao: null, _permissao: "denied" }); return "denied"; }
    if (!forcar && perm && perm.state !== "granted") return "indisponivel";
  } catch { /* navegador sem Permissions API */ }
  return new Promise((ok) => navigator.geolocation.getCurrentPosition(async (p) => {
    try { await db.rpc("sos_atualizar_localizacao", { _lat: p.coords.latitude, _lng: p.coords.longitude, _precisao: p.coords.accuracy, _permissao: "granted" }); } catch { /* offline */ }
    ok("granted");
  }, () => ok("denied"), { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60000 }));
}

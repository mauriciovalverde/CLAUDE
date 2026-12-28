export const dispositivo = (ua: string) => /ipad|tablet|mobile|android|iphone/i.test(ua) ? "celular" : "computador";
export const ehRobo = (ua: string) => !ua || /bot|crawl|spider|slurp|preview|lighthouse|headless|curl|wget|python|monitor/i.test(ua);
export function origem(ref: string, utm: string | null, casa: string): string {
  const u = (utm ?? "").toLowerCase(); if (/newsletter|email/.test(u)) return "newsletter"; if (u) return "campanha";
  let h = ""; try { h = new URL(ref).hostname; } catch { return "direto"; }
  if (h === casa) return "interno"; if (/^news\.google/.test(h)) return "google news"; if (/(^|\.)(google|bing|duckduckgo|yahoo|ecosia)\./.test(h)) return "busca";
  if (/facebook|instagram|twitter|^t\.co$|(^|\.)x\.com|whatsapp|telegram|^t\.me$|linkedin|youtube|threads|tiktok|reddit/.test(h)) return "redes"; return "outros sites";
}

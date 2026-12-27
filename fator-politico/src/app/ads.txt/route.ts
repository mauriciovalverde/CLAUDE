import { adsTxt } from "@/lib/feeds";
export const dynamic = "force-dynamic";
export async function GET() { const t = await adsTxt(); return new Response(t || "Não configurado", { status: t ? 200 : 404, headers: { "content-type": "text/plain; charset=utf-8" } }); }

import { rss } from "@/lib/feeds";
import { categoriasPublicas } from "@/lib/publico";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ categoria: string }> }) { const { categoria } = await params, c = (await categoriasPublicas()).find((x) => x.slug === categoria); return c ? rss(c) : new Response("Não encontrado", { status: 404 }); }

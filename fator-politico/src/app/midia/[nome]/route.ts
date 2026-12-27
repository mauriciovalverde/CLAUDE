import { lerMidia } from "@/lib/imagens";
export async function GET(_: Request, { params }: { params: Promise<{ nome: string }> }) {
  const m = await lerMidia((await params).nome); if (!m) return new Response("Não encontrado", { status: 404 });
  return new Response(new Uint8Array(m.b), { headers: { "content-type": m.tipo, "cache-control": "public, max-age=31536000, immutable" } });
}

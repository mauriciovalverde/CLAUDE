import { mapaMaterias, xml } from "@/lib/feeds";
export const dynamic = "force-dynamic";
export async function GET(r: Request) { return xml(await mapaMaterias(Math.max(1, Math.min(9999, Math.trunc(Number(new URL(r.url).searchParams.get("p"))) || 1)))); }

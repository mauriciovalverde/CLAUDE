import { mapaImagens, xml } from "@/lib/feeds";
export const dynamic = "force-dynamic";
export const GET = async () => xml(await mapaImagens());

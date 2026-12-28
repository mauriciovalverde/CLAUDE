import { indice, xml } from "@/lib/feeds";
export const dynamic = "force-dynamic";
export const GET = async () => xml(await indice());

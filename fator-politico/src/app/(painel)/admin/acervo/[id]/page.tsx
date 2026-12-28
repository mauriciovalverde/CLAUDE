import { notFound } from "next/navigation";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Caixa, Titulo } from "@/componentes/painel";
import { FormE } from "../form";
export default async function P({ params }: { params: Promise<{ id: string }> }) { await exigir("acervo"); const [e] = await sql`select * from entidades where id=${Number((await params).id) || 0}`; if (!e) notFound(); const ims = await sql`select id, titulo from imagens where autorizada order by id desc limit 80`; return <><Titulo t={e.nome} /><Caixa><FormE e={e} ims={ims} /></Caixa></>; }

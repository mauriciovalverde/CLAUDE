import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
export const metadata: Metadata = { title: "Newsletter", robots: { index: false } };
export default async function N({ params, searchParams }: { params: Promise<{ acao: string }>; searchParams: Promise<{ t?: string; ok?: string }> }) {
  const { acao } = await params, { t = "", ok } = await searchParams; if (!["confirmar", "cancelar"].includes(acao)) notFound();
  // Leitores automáticos de e-mail abrem links: a mudança só acontece no clique do botão.
  async function agir() { "use server"; const { redirect } = await import("next/navigation"); const r = acao === "confirmar" ? await sql`update assinantes set status='ativo', confirmado_em=now() where token=${t} and status='pendente' returning id` : await sql`update assinantes set status='cancelado' where token=${t} returning id`; redirect(`/newsletter/${acao}/?ok=${r.length ? 1 : 0}`); }
  return <div className="cx"><header className="tit-pag"><h1>{ok === "1" ? (acao === "confirmar" ? "Inscrição confirmada" : "Inscrição cancelada") : ok === "0" ? "Link inválido ou já usado" : acao === "confirmar" ? "Confirmar inscrição" : "Cancelar inscrição"}</h1></header>{ok === undefined && <form action={agir}><button className="bt">{acao === "confirmar" ? "Confirmar" : "Cancelar inscrição"}</button></form>}</div>;
}
